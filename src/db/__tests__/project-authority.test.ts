import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, sql } from '../client';
import {
  offices, projectMembers, projects, tags, tasks, userOffices, userRoles, users,
} from '../schema';
import * as service from '@/server/projects/service';
import { canManageProject } from '@/server/projects/authority';
import { ForbiddenError } from '@/domain/access/guard';
import { NotFoundError } from '@/server/projects/service';
import { PM_CAP } from '@/domain/access/project-scope';
import type { Actor, Permission } from '@/domain/access/permissions';

/**
 * اختیارِ پروژه‌محور.
 *
 * ⚠️ حساس‌ترین تستِ این دور: اینجا مرزِ دسترسی **باز** می‌شود. هر شاخه دو
 * تست دارد — یکی که باید بتواند و یکی که نباید. تستِ ایجابیِ تنها، نشتِ
 * دسترسی را نشان نمی‌دهد.
 */

const view = ['projects.view'] as Permission[];
const globalManage = ['projects.view', 'projects.manage'] as Permission[];

const actor = (id: number, perms: Permission[] = view): Actor => ({
  id, roles: [], permissions: perms, privateAccess: false,
});

let owner: number, pm: number, plainMember: number, officeBoss: number, stranger: number;
let tehran: number, shiraz: number;
let pmTag: number, devTag: number;
let projectA: number, projectB: number, orphanProject: number;

beforeAll(async () => {
  await sql`truncate table tasks, project_members, project_clients, projects, offices,
    user_offices, user_roles, tags, audit_log, notifications, users restart identity cascade`;

  const u = await db.insert(users).values([
    { email: 'own@t', name: 'مالک' },
    { email: 'pm@t', name: 'مدیرِ پروژه' },
    { email: 'mem@t', name: 'عضوِ عادی' },
    { email: 'boss@t', name: 'مدیرِ دفتر' },
    { email: 'str@t', name: 'بیگانه' },
  ]).returning({ id: users.id });
  [owner, pm, plainMember, officeBoss, stranger] =
    u.map((r) => r.id) as [number, number, number, number, number];

  await db.insert(userRoles).values(
    u.map((r) => ({ userId: r.id, role: 'member' as const })),
  );

  const o = await db.insert(offices).values([
    { name: 'تهران' }, { name: 'شیراز' },
  ]).returning({ id: offices.id });
  tehran = o[0]!.id; shiraz = o[1]!.id;

  await db.insert(userOffices).values({ userId: officeBoss, officeId: tehran, manages: true });

  const t = await db.insert(tags).values([
    { name: 'مدیرِ پروژه', type: 'member_role', grantsCap: PM_CAP },
    { name: 'دولوپر', type: 'member_role', grantsCap: '' },
  ]).returning({ id: tags.id });
  pmTag = t[0]!.id; devTag = t[1]!.id;

  const p = await db.insert(projects).values([
    { title: 'پروژهٔ الف', scope: 'company', officeId: tehran },
    { title: 'پروژهٔ ب', scope: 'company', officeId: shiraz },
    { title: 'پروژهٔ بی‌دفتر', scope: 'company', officeId: null },
  ]).returning({ id: projects.id });
  projectA = p[0]!.id; projectB = p[1]!.id; orphanProject = p[2]!.id;

  await db.insert(projectMembers).values([
    // مدیرِ پروژه فقط روی «الف» امضا شده.
    { projectId: projectA, userId: pm, roleTagId: pmTag },
    // عضوِ عادی روی هر دو، ولی با نقشِ بی‌دسترسی.
    { projectId: projectA, userId: plainMember, roleTagId: devTag },
    { projectId: projectB, userId: plainMember, roleTagId: devTag },
    // مدیرِ دفتر روی «ب» (دفترِ دیگر) امضا شده.
    { projectId: projectB, userId: officeBoss, roleTagId: devTag },
  ]);
});

describe('canManageProject — سه راهِ نسخهٔ قبلی', () => {
  it('مجوزِ سراسری روی هر پروژه', async () => {
    expect(await canManageProject(actor(owner, globalManage), projectA)).toBe(true);
    expect(await canManageProject(actor(owner, globalManage), projectB)).toBe(true);
  });

  it('مدیرِ پروژه روی پروژهٔ خودش می‌تواند', async () => {
    expect(await canManageProject(actor(pm), projectA)).toBe(true);
  });

  it('⚠️ مدیرِ پروژه روی پروژهٔ دیگر نمی‌تواند', async () => {
    expect(await canManageProject(actor(pm), projectB)).toBe(false);
  });

  it('⚠️ عضوِ عادی هیچ‌جا نمی‌تواند — حتی روی پروژهٔ خودش', async () => {
    expect(await canManageProject(actor(plainMember), projectA)).toBe(false);
    expect(await canManageProject(actor(plainMember), projectB)).toBe(false);
  });

  it('مدیرِ دفتر روی پروژهٔ دفترِ خودش، بدونِ امضا', async () => {
    expect(await canManageProject(actor(officeBoss), projectA)).toBe(true);
  });

  it('مدیرِ دفتر روی پروژهٔ دفترِ دیگر فقط چون امضا شده', async () => {
    expect(await canManageProject(actor(officeBoss), projectB)).toBe(true);
  });

  it('⚠️ مدیرِ دفتر روی پروژهٔ بی‌دفتری که رویش نیست، نمی‌تواند', async () => {
    expect(await canManageProject(actor(officeBoss), orphanProject)).toBe(false);
  });

  it('⚠️ بیگانه هیچ‌جا نمی‌تواند', async () => {
    expect(await canManageProject(actor(stranger), projectA)).toBe(false);
    expect(await canManageProject(actor(stranger), projectB)).toBe(false);
  });
});

describe('گاردِ عمل‌های پروژه‌محور', () => {
  beforeEach(async () => {
    await sql`truncate table tasks restart identity cascade`;
  });

  it('مدیرِ پروژه می‌تواند تسک بسازد', async () => {
    const id = await service.createTask(actor(pm), projectA, {
      title: 'تسکِ مدیرِ پروژه', description: '', statusTagId: null,
      priorityTagId: null, assignedTo: null, dueDate: null, isPrivate: false,
    });
    expect(id).toBeGreaterThan(0);
  });

  it('⚠️ روی پروژهٔ دیگر نمی‌تواند', async () => {
    await expect(service.createTask(actor(pm), projectB, {
      title: 'نباید ساخته شود', description: '', statusTagId: null,
      priorityTagId: null, assignedTo: null, dueDate: null, isPrivate: false,
    })).rejects.toBeInstanceOf(ForbiddenError);
  });

  /**
   * ⚠️ این تست وارونه شد و عمدی است. نسخهٔ قبلی ساختِ تسک را با
   * `user_can_access()` می‌سنجد، نه با مجوزِ مدیریت: هر عضو یا کارفرمای
   * پروژه تسک می‌سازد. چیزی که برای عضو بسته می‌ماند «خصوصی»کردنِ تسک و
   * تخصیص به شخصِ دلخواه است، نه خودِ ساختن.
   */
  it('عضوِ پروژه تسک می‌سازد — همان `user_can_access` ِ نسخهٔ قبلی', async () => {
    const id = await service.createTask(actor(plainMember), projectA, {
      title: 'تسکِ عضو', description: '', statusTagId: null,
      priorityTagId: null, assignedTo: null, dueDate: null, isPrivate: false,
    });
    expect(id).toBeGreaterThan(0);
  });

  /**
   * ⚠️ و این شکافی است که همان بازکردن ساخت: گاردِ ساختِ تسک
   * `assertCanViewProject` بود، که یک شاخهٔ «مجوزِ سراسریِ **دیدن**» دارد.
   * یعنی همکارِ ادمینی که فقط دسترسیِ دیدنِ پروژه‌ها داشت — بی‌آنکه عضو
   * باشد — می‌توانست روی هر پروژه‌ای تسک بسازد و کامنت بگذارد. تفکیکِ
   * «دیدن» از «مدیریت» در RBAC دقیقاً همین‌جا بی‌اثر می‌شد.
   */
  it('⚠️ بینندهٔ فقط‌خواندنی (بدونِ عضویت) تسک نمی‌سازد', async () => {
    await expect(service.createTask(actor(stranger, view), projectA, {
      title: 'نباید', description: '', statusTagId: null,
      priorityTagId: null, assignedTo: null, dueDate: null, isPrivate: false,
    })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('⚠️ بینندهٔ فقط‌خواندنی کامنت هم نمی‌گذارد', async () => {
    await expect(service.addComment(actor(stranger, view), projectA, 'نباید'))
      .rejects.toBeInstanceOf(ForbiddenError);
  });

  it('مدیرِ پروژه وضعیتِ پروژه‌اش را عوض می‌کند', async () => {
    await expect(service.setProjectStatus(actor(pm), projectA, null)).resolves.toBeUndefined();
  });

  it('⚠️ ولی وضعیتِ پروژهٔ دیگر را نه', async () => {
    await expect(service.setProjectStatus(actor(pm), projectB, null))
      .rejects.toBeInstanceOf(ForbiddenError);
  });

  it('مدیرِ پروژه کارفرما اضافه می‌کند', async () => {
    // ⚠️ فقط کسی که نقشِ کارفرما دارد (`clientCandidates`، ممیزیِ ۲۰۲۶-۱۲) — عضوِ عادی رد می‌شود.
    await expect(service.addProjectClient(actor(pm), projectA, stranger))
      .rejects.toBeInstanceOf(ForbiddenError);
    await sql`insert into user_roles (user_id, role) values (${stranger}, 'client') on conflict do nothing`;
    try {
      await expect(service.addProjectClient(actor(pm), projectA, stranger))
        .resolves.toBeUndefined();
    } finally {
      await sql`delete from project_clients where project_id = ${projectA} and user_id = ${stranger}`;
      await sql`delete from user_roles where user_id = ${stranger} and role = 'client'`;
    }
  });

  it('مدیرِ پروژه تسکِ پروژهٔ خودش را ویرایش و حذف می‌کند', async () => {
    const id = await service.createTask(actor(owner, globalManage), projectA, {
      title: 'تسک', description: '', statusTagId: null,
      priorityTagId: null, assignedTo: null, dueDate: null, isPrivate: false,
    });

    await expect(service.updateTask(actor(pm), id, {
      title: 'ویرایش‌شده', description: '', statusTagId: null,
      priorityTagId: null, assignedTo: null, dueDate: null, isPrivate: false,
    })).resolves.toBe(projectA);

    await expect(service.deleteTask(actor(pm), id)).resolves.toBe(projectA);
  });

  it('⚠️ تسکِ پروژهٔ دیگر را نه', async () => {
    const id = await service.createTask(actor(owner, globalManage), projectB, {
      title: 'تسکِ ب', description: '', statusTagId: null,
      priorityTagId: null, assignedTo: null, dueDate: null, isPrivate: false,
    });
    await expect(service.deleteTask(actor(pm), id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('⚠️ عمل‌های ویرانگر پروژه‌محور نمی‌شوند', () => {
  it('حذفِ پروژه فقط با مجوزِ سراسری — نسخهٔ قبلی manage_options می‌خواهد', async () => {
    await expect(service.deleteProject(actor(pm), projectA, {
      mode: 'detach',
    })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('سبک‌سازی فقط با مجوزِ سراسری', async () => {
    await expect(service.lightenProject(actor(pm), projectA))
      .rejects.toBeInstanceOf(ForbiddenError);
  });

  it('ساختِ پروژهٔ تازه فقط با مجوزِ سراسری', async () => {
    await expect(service.createProject(actor(pm), {
      title: 'پروژهٔ مدیرِ پروژه', scope: 'company',
    } as Parameters<typeof service.createProject>[1]))
      .rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('دامنهٔ scope بر اختیار مقدم است', () => {
  it('⚠️ پروژهٔ خصوصیِ بیرون از دید «یافت نشد» است، نه «ممنوع»', async () => {
    const p = await db.insert(projects)
      .values({ title: 'خصوصی', scope: 'private' })
      .returning({ id: projects.id });
    await db.insert(projectMembers).values({
      projectId: p[0]!.id, userId: pm, roleTagId: pmTag,
    });

    await expect(service.setProjectStatus(actor(pm), p[0]!.id, null))
      .rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('تگ بدونِ دسترسی، اختیار نمی‌دهد', () => {
  it('⚠️ تغییرِ تگ به «بدونِ دسترسی» اختیار را پس می‌گیرد', async () => {
    expect(await canManageProject(actor(pm), projectA)).toBe(true);

    await db.update(tags).set({ grantsCap: '' }).where(eq(tags.id, pmTag));
    expect(await canManageProject(actor(pm), projectA)).toBe(false);

    await db.update(tags).set({ grantsCap: PM_CAP }).where(eq(tags.id, pmTag));
  });

  it('⚠️ برداشتنِ امضا هم اختیار را پس می‌گیرد', async () => {
    await db.delete(projectMembers).where(eq(projectMembers.userId, pm));
    expect(await canManageProject(actor(pm), projectA)).toBe(false);

    await db.insert(projectMembers).values({
      projectId: projectA, userId: pm, roleTagId: pmTag,
    });
  });

  it('عضویت با چند نقش: یکی از آنها کافی است', async () => {
    await db.insert(projectMembers).values({
      projectId: projectB, userId: pm, roleTagId: devTag,
    });
    expect(await canManageProject(actor(pm), projectB)).toBe(false);

    await db.insert(projectMembers).values({
      projectId: projectB, userId: pm, roleTagId: pmTag,
    });
    expect(await canManageProject(actor(pm), projectB)).toBe(true);

    await db.delete(projectMembers).where(eq(projectMembers.projectId, projectB));
  });
});

describe('ساختِ پروژه توسطِ مدیرِ دفتر — پورتِ handle_create_project', () => {
  const input = (over: Partial<service.CreateProjectData> = {}): service.CreateProjectData => ({
    title: 'پروژهٔ دفتری', description: '', regDate: null, deadline: null, statusTagId: null,
    price: '5000000', currencyId: null, officeId: tehran, parentId: null,
    isUnitBased: false, isTender: false, scope: 'company', ...over,
  });

  it('در دفترِ خودش می‌سازد و بعد مدیرِ همان پروژه است', async () => {
    const id = await service.createProject(actor(officeBoss), input());
    const row = (await db.select().from(projects).where(eq(projects.id, id)))[0]!;
    expect(row.officeId).toBe(tehran);
    expect(await canManageProject(actor(officeBoss), id)).toBe(true);
    await db.delete(projects).where(eq(projects.id, id));
  });

  it('⚠️ قیمت و مناقصه‌ای که فرستاده، ثبت نمی‌شود', async () => {
    const id = await service.createProject(actor(officeBoss), input({
      isTender: true, tenderRoles: [{ roleTagId: devTag, cap: '100' }],
    }));
    const row = (await db.select().from(projects).where(eq(projects.id, id)))[0]!;
    expect(Number(row.price)).toBe(0);
    expect(row.isTender).toBe(false);
    await db.delete(projects).where(eq(projects.id, id));
  });

  it('⚠️ برای دفترِ دیگر یا بی‌دفتر نمی‌سازد', async () => {
    await expect(service.createProject(actor(officeBoss), input({ officeId: shiraz })))
      .rejects.toBeInstanceOf(service.OfficeRequiredError);
    await expect(service.createProject(actor(officeBoss), input({ officeId: null })))
      .rejects.toBeInstanceOf(service.OfficeRequiredError);
  });

  it('⚠️ زیرِ پروژهٔ دفترِ دیگر نمی‌سازد', async () => {
    await expect(service.createProject(actor(officeBoss), input({ parentId: projectB })))
      .rejects.toBeInstanceOf(NotFoundError);
  });

  it('⚠️ کسی که نه مجوزِ سراسری دارد نه دفتری را اداره می‌کند، رد می‌شود', async () => {
    await expect(service.createProject(actor(pm), input()))
      .rejects.toBeInstanceOf(ForbiddenError);
    await expect(service.getProjectFormOptions(actor(pm)))
      .rejects.toBeInstanceOf(ForbiddenError);
  });

  it('فرمِ ساخت فقط دفاتر و والدهای خودش را نشان می‌دهد', async () => {
    const options = await service.getProjectFormOptions(actor(officeBoss));
    expect(options.offices.map((o) => o.id)).toEqual([tehran]);
    expect(options.parents.map((p) => p.id)).toEqual([projectA]);
    expect(options.officeRequired).toBe(true);
    expect(options.canSetMoney).toBe(false);
  });

  it('مدیرِ سراسری همچنان بی‌دفتر و با قیمت می‌سازد', async () => {
    const id = await service.createProject(actor(owner, globalManage), input({ officeId: null }));
    const row = (await db.select().from(projects).where(eq(projects.id, id)))[0]!;
    expect(Number(row.price)).toBe(5000000);
    await db.delete(projects).where(eq(projects.id, id));
  });

  it('⚠️ ویرایش پروژه را به دفتری که اداره نمی‌کند نمی‌برد', async () => {
    const before = (await db.select().from(projects).where(eq(projects.id, projectA)))[0]!;
    await expect(service.updateProject(actor(officeBoss), projectA, input({
      title: before.title, officeId: shiraz,
    }))).rejects.toBeInstanceOf(service.OfficeRequiredError);
    const after = (await db.select().from(projects).where(eq(projects.id, projectA)))[0]!;
    expect(after.officeId).toBe(tehran);
  });
});

describe('کارکردِ تعدادی — مدیرِ همین پروژه برای عضو ثبت می‌کند (handle_add_unit)', () => {
  it('مدیرِ دفتر (غیرعضو) برای عضوِ پروژهٔ دفترش ثبت و حذف می‌کند', async () => {
    const { addUnitEntry, deleteUnitEntry } = await import('@/server/finance/member-service');
    const { unitEntries } = await import('../schema');
    const { currencies } = await import('../schema');
    const [cur] = await db.select({ id: currencies.id }).from(currencies).limit(1);
    const currencyId = cur?.id ?? (await db.insert(currencies).values({ code: 'EUR', name: 'یورو', symbol: '€', isDefault: true }).returning({ id: currencies.id }))[0]!.id;
    await db.update(projects).set({ isUnitBased: true, currencyId }).where(eq(projects.id, projectA));

    const id = await addUnitEntry(actor(officeBoss), {
      projectId: projectA, userId: plainMember, entryDate: '2026-09-01', quantity: 2, note: '',
    });
    const [row] = await db.select().from(unitEntries).where(eq(unitEntries.id, id));
    expect(row!.userId).toBe(plainMember);
    await deleteUnitEntry(actor(officeBoss), id);
    expect(await db.select().from(unitEntries).where(eq(unitEntries.id, id))).toHaveLength(0);

    // ⚠️ بیگانه نه ثبت می‌کند نه برای کسی.
    await expect(addUnitEntry(actor(stranger), {
      projectId: projectA, userId: plainMember, entryDate: '2026-09-01', quantity: 1, note: '',
    })).rejects.toThrow();
    await db.update(projects).set({ isUnitBased: false }).where(eq(projects.id, projectA));
  });

  it('⚠️ مدیرِ پروژه‌ای که خودش عضو است، بی‌انتخابِ عضو برای خودش ثبت می‌کند (user_id ?: $uid)', async () => {
    const { addUnitEntry, deleteUnitEntry } = await import('@/server/finance/member-service');
    const { unitEntries } = await import('../schema');
    await db.update(projects).set({ isUnitBased: true }).where(eq(projects.id, projectA));

    // فرمِ مدیرِ پروژه/تیم انتخابگرِ عضو ندارد → userId صفر می‌رسد.
    const id = await addUnitEntry(actor(pm), {
      projectId: projectA, userId: 0, entryDate: '2026-09-02', quantity: 4, note: '',
    });
    const [row] = await db.select().from(unitEntries).where(eq(unitEntries.id, id));
    expect(row!.userId).toBe(pm);
    await deleteUnitEntry(actor(pm), id);
    await db.update(projects).set({ isUnitBased: false }).where(eq(projects.id, projectA));
  });
});

describe('خبرِ مالک وقتی مدیرِ پروژه/تیم عضو را برمی‌دارد یا دسترسی‌اش را قطع می‌کند (۲.۱.۰)', () => {
  it('قطعِ دسترسی به دستِ مدیرِ پروژه به مالک خبر می‌دهد؛ کارِ مدیرِ سراسری نه', async () => {
    const { notifications } = await import('../schema');
    const { and: andOp } = await import('drizzle-orm');
    await db.insert(userRoles).values({ userId: owner, role: 'owner' });
    const ownerNotices = () => db.select().from(notifications)
      .where(andOp(eq(notifications.userId, owner), eq(notifications.type, 'project.team_changed')));

    await service.setProjectAccess(actor(pm), projectA, plainMember, true);
    const after = await ownerNotices();
    expect(after).toHaveLength(1);
    expect(after[0]!.body).toContain('عضوِ عادی');
    expect(after[0]!.url).toBe(`/projects/${projectA}`);

    // بازکردنِ دسترسی خبر نمی‌خواهد.
    await service.setProjectAccess(actor(pm), projectA, plainMember, false);
    // کارِ مدیرِ سراسری هم نه.
    await service.setProjectAccess(actor(owner, globalManage), projectA, plainMember, true);
    await service.setProjectAccess(actor(owner, globalManage), projectA, plainMember, false);
    expect(await ownerNotices()).toHaveLength(1);

    await db.delete(notifications).where(eq(notifications.userId, owner));
    await db.delete(userRoles).where(andOp(eq(userRoles.userId, owner), eq(userRoles.role, 'owner')));
  });
});

describe('سنجاقِ منابعِ پروژه (۲.۳.۰)', () => {
  it('مدیرِ پروژه سنجاق می‌کند، بیگانه نه؛ سنجاق‌شده بالای فهرست', async () => {
    const { attachments } = await import('../schema');
    const { setAttachmentPinned } = await import('@/server/files/service');
    const { listAttachments } = await import('@/server/projects/repository');
    const [older, newer] = await db.insert(attachments).values([
      { projectId: projectA, userId: plainMember, kind: 'link', externalUrl: 'https://www.figma.com/design/k/A' },
      { projectId: projectA, userId: plainMember, kind: 'link', externalUrl: 'https://example.com/b' },
    ]).returning({ id: attachments.id });

    expect((await listAttachments(projectA)).map((r) => r.id).slice(0, 2)).toEqual([newer!.id, older!.id]);
    await setAttachmentPinned(actor(pm), older!.id, true);
    const list = await listAttachments(projectA);
    expect(list[0]).toMatchObject({ id: older!.id, pinned: true });

    await expect(setAttachmentPinned(actor(stranger), newer!.id, true)).rejects.toThrow();
    await db.delete(attachments).where(eq(attachments.projectId, projectA));
  });
});
