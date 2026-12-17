import { wholeSecondNow } from '@/domain/auth/session';
import { companyEmailsOf } from '@/server/corp-mail/directory';
import { and, eq, inArray, isNull, or, sql as raw } from 'drizzle-orm';
import { db } from '@/db/client';
import { auditLog, tagRelations, userOffices, userPermissions, userRoles, users } from '@/db/schema';
import { canManageSection, canViewSection, type Actor, type Role } from '@/domain/access/permissions';
import { checkPasswordPolicy, hashPassword } from '@/domain/auth/password';
import { revokeAllAccess } from '@/server/auth/revoke';
import { isValidUsername, normalizeIdentifier } from '@/domain/auth/login';
import {
  hiddenTabsFrom, hideRowsFor, isStorablePermission, levelsOf, permissionsFor, REPORT_TABS,
} from '@/domain/access/staff-levels';
import { assertCanManage, assertCanView, canSeeScope, ForbiddenError } from '@/domain/access/guard';
import { canEditPerson } from '@/domain/access/people-edit';
import { managedOfficesFor } from '@/domain/access/office-scope';
import {
  normalizeState, planRemovePerson, removeMessage,
  type MemberState, type RemoveOutcome,
} from '@/domain/people/offboarding';
import { redactSnapshot } from '@/domain/activity/details';
import { notifyRevocationNeeded, openGrantCounts } from '@/server/access/service';
import * as repo from './repository';

/**
 * سرویسِ افراد — اعضا و کارفرمایان.
 * ⚠️ همهٔ گاردها اینجا هستند، نه در صفحه (R-ARCH-01).
 */

export class PersonNotFoundError extends Error {
  constructor() {
    super('person_not_found');
    this.name = 'PersonNotFoundError';
  }
}

/**
 * ⚠️ «ویرایش» و «حذفِ» فرد کلِ ردیفِ کاربر را به‌عنوانِ حالتِ قبل می‌فرستند؛
 * هشِ رمز، رازِ دومرحله‌ای، توکن‌ها و اطلاعاتِ بانکی پیش از نوشتن حذف
 * می‌شوند. لاگ را مدیرِ مالی هم می‌بیند و در پشتیبان هم می‌رود.
 */
async function audit(actor: Actor, action: string, objectId: number, before?: unknown, after?: unknown) {
  await db.insert(auditLog).values({
    actorType: 'user',
    actorId: actor.id,
    action,
    objectType: 'user',
    objectId,
    before: redactSnapshot(before ?? null),
    after: redactSnapshot(after ?? null),
  });
}

/** دفاتری که این کاربر مدیرشان است (`user_offices.manages`). */
async function managedOffices(userId: number): Promise<number[]> {
  const rows = await db.select({ id: userOffices.officeId }).from(userOffices)
    .where(and(eq(userOffices.userId, userId), eq(userOffices.manages, true)));
  return rows.map((r) => r.id);
}

/**
 * «کارفرمایانِ دفترِ من» (۲.۴۴.۰) — مدیرِ دفتر بی دسترسیِ «اعضا» کارفرما می‌سازد.
 *
 * - `null` = دسترسیِ کاملِ «اعضا و کارفرمایان» (`members.manage`)؛ هیچ محدودیتی.
 * - آرایه = دفاترِ تحتِ مدیریت: فقط کارفرماهای همین دفاتر، فقط نقشِ «کارفرما».
 *
 * ⚠️ چرا: در آژانس، مدیرِ تیم معمولاً کارفرمای پروژه‌هایش را خودش وارد می‌کند؛
 * تا امروز برای این کار باید دسترسیِ «اعضا» می‌گرفت که ویرایشِ همهٔ اعضا را هم
 * می‌داد. این دامنه به هیچ عضوی، رمزِ هیچ عضوی و حذفِ هیچ‌کس نمی‌رسد.
 */
async function clientScope(actor: Actor, role: Role): Promise<number[] | null> {
  if (canManageSection(actor, 'members')) return null;
  const offices = role === 'client' ? await managedOffices(actor.id) : [];
  if (offices.length === 0) assertCanManage(actor, 'members'); // همان خطای قبلی
  return offices;
}

/** آیا هدف فقط کارفرماست و دست‌کم در یکی از این دفاتر؟ */
async function assertScopedClient(userId: number, offices: number[]): Promise<void> {
  const [roles, rel] = await Promise.all([repo.rolesOf(userId), relationsOf(userId)]);
  if (roles.length !== 1 || roles[0] !== 'client') throw new ForbiddenError('members.manage');
  if (!rel.officeIds.some((id) => offices.includes(id))) throw new ForbiddenError('office.out_of_scope');
}

/** آیا `userId` کارفرمای یکی از دفاترِ تحتِ مدیریتِ این کاربر است؟ (تصویرِ پروفایل) */
export async function isOfficeClientOf(actor: Actor, userId: number): Promise<boolean> {
  const offices = await managedOffices(actor.id);
  if (offices.length === 0) return false;
  return assertScopedClient(userId, offices).then(() => true, () => false);
}

/** آیا کاربر «کارفرمایانِ دفترِ من» را دارد؟ برای منو. */
export async function canManageOfficeClients(actor: Actor): Promise<boolean> {
  return !canManageSection(actor, 'members') && (await managedOffices(actor.id)).length > 0;
}

/** فهرستِ افراد + گزینه‌های فیلتر و فرم. */
export async function listPeople(actor: Actor, role: Role) {
  /**
   * ⚠️ مدیرِ دفتر در «کارفرمایان» فقط کارفرماهای دفاترِ خودش را می‌بیند
   * (۲.۴۴.۰)؛ کسی که «اعضا» را می‌بیند همان فهرستِ کامل را دارد.
   */
  const scoped = role === 'client' && !canManageSection(actor, 'members')
    ? await managedOffices(actor.id) : [];
  const limited = scoped.length > 0;
  if (!limited) assertCanView(actor, 'members');

  const canManage = limited || canManageSection(actor, 'members');

  const [allRows, allOffices, roleTags, candidates] = await Promise.all([
    repo.listByRole(role),
    repo.officeOptions(),
    repo.roleTagOptions(),
    // ⚠️ فهرستِ کاندیداها فقط برای مدیر خوانده می‌شود؛ کسی که دکمهٔ افزودن
    // را نمی‌بیند، نباید فهرستِ کاربرانِ سامانه را هم بگیرد. مدیرِ دفتر هم نه:
    // افزودنِ نقشِ کارفرما به کاربرِ موجود (شاید یک عضو) مالِ مدیرِ اعضاست.
    canManage && !limited ? editableCandidates(actor, role) : Promise.resolve([]),
  ]);
  const peopleRows = limited && !canViewSection(actor, 'members')
    ? allRows.filter((p) => p.offices.some((o) => scoped.includes(o.id)))
    : allRows;
  const officeList = limited ? allOffices.filter((o) => scoped.includes(o.id)) : allOffices;

  /**
   * دسترسی‌های بیرونیِ بازِ هر نفر — بجِ کارت. بدونِ این، مدیری که همین حالا
   * کسی را off-board کرده هیچ نشانه‌ای نمی‌دید که کاری مانده.
   */
  const [openGrants, companyEmails] = await Promise.all([
    openGrantCounts(actor, peopleRows.map((p) => p.id)),
    // ۳.۱.۰ — نشانیِ صندوقِ شرکتی خودکار از دفترِ دسترسی؛ دستی ثبت نمی‌شود.
    companyEmailsOf(peopleRows.map((p) => p.id)),
  ]);
  const people = peopleRows.map((p) => ({
    ...p, openGrants: openGrants.get(p.id) ?? 0, companyEmail: companyEmails.get(p.id) ?? null,
  }));

  return {
    people,
    offices: officeList,
    roleTags,
    candidates,
    canManage,
    canSeeFinance: canViewSection(actor, 'finance'),
    // ⚠️ R-RBAC-05 — پیوندِ نام به پروفایلِ گزارش‌ها فقط برای کسی ساخته
    // می‌شود که گزارش‌ها را می‌بیند. نسخهٔ قبلی همیشه پیوند می‌داد چون صفحهٔ
    // «افراد» خودش ادمین‌محور بود؛ اینجا این دو مجوز جدا هستند و پیوندی که
    // به صفحهٔ «دسترسی ندارید» برسد بدتر از نبودنِ پیوند است.
    canViewReports: canViewSection(actor, 'reports'),
    // ⚠️ فقط مالک دکمهٔ «دسترسی‌ها» را می‌بیند (R-RBAC-10).
    isOwner: actor.roles.includes('owner'),
    /** «کارفرمایانِ دفترِ من» — حذف نیست و دفترها همان دفاترِ تحتِ مدیریت‌اند. */
    officeScoped: limited,
  };
}

export interface PersonInput {
  name: string;
  email: string;
  phone: string;
  /** نامِ کاربری برای ورود؛ خالی یعنی فقط با ایمیل وارد می‌شود. */
  username?: string;
  /** رمزِ اولیه؛ خالی یعنی کاربر هنوز نمی‌تواند وارد شود. */
  password?: string;
  /** گرنتِ دیدنِ پروژه‌های خصوصی. */
  privateAccess?: boolean;
  tagIds: number[];
  officeIds: number[];
  /**
   * `null` یعنی «فرم این فیلد را نداشت» — همان دفاترِ تحتِ مدیریتِ قبلی نگه
   * داشته می‌شوند (ویرایش). ⚠️ پیش از این نبودنِ فیلد با «هیچ دفتری» یکی بود و
   * هر ذخیرهٔ فرمی که فیلد را نشان نداده بود، مدیرِ تیم را از مدیریت می‌انداخت.
   */
  managedOfficeIds: number[] | null;
}

/**
 * گرنتِ دیدِ خصوصی — فقط کسی که خودش دارد می‌تواند بدهد.
 *
 * ⚠️ بدونِ این گارد، همکارِ ادمینی که فقط `members.manage` دارد می‌توانست
 * برای دیگران (و با ویرایشِ خودش، برای خودش) دیدِ خصوصی بسازد — یعنی
 * ترفیعِ دسترسی از راهِ فرمِ اعضا.
 *
 * ⚠️ مقدارِ نامشخص یعنی «دست نزن»، نه «خاموش کن»: فرمی که این فیلد را
 * اصلاً ندارد نباید گرنتِ موجود را پاک کند.
 */
function resolvePrivateAccess(
  actor: Actor,
  requested: boolean | undefined,
  current: boolean,
): boolean {
  if (requested === undefined) return current;
  if (!canSeeScope(actor, 'private')) return current;
  return requested;
}

/** ساختِ فرد — نقشِ بخش را هم می‌گیرد. */
export async function createPerson(actor: Actor, role: Role, input: PersonInput): Promise<number> {
  const scope = await clientScope(actor, role);
  if (scope) {
    /**
     * ⚠️ مدیرِ دفتر: کارفرما همیشه در دستِ‌کم یکی از دفاترِ خودش ساخته می‌شود
     * (وگرنه از فهرستش ناپدید می‌شد)، بی نقش‌تگ و بی مدیریتِ دفتر.
     */
    const picked = input.officeIds.filter((id) => scope.includes(id));
    input = { ...input, tagIds: [], managedOfficeIds: [], privateAccess: false, officeIds: picked.length > 0 ? picked : scope };
  }

  const email = normalizeIdentifier(input.email);
  const username = normalizeIdentifier(input.username ?? '');

  /**
   * ⚠️ مقایسه روی حروفِ کوچک، چون شاخصِ یکتاییِ دیتابیس هم همان است.
   * با مقایسهٔ حساس‌به‌حروف، «A@x.com» از این گارد رد می‌شد و بعد به خطای
   * خامِ Postgres می‌خورد — یعنی پیامِ نامفهوم به‌جای «این ایمیل ثبت شده».
   */
  const clash = await db.select({ id: users.id }).from(users).where(
    username === ''
      ? raw`lower(${users.email}) = ${email}`
      : or(raw`lower(${users.email}) = ${email}`, raw`lower(${users.username}) = ${username}`),
  );
  if (clash.length > 0) throw new ForbiddenError('email.taken');
  if (username !== '' && !isValidUsername(username)) throw new ForbiddenError('username.invalid');

  /**
   * ⚠️ همان سیاستی که تغییرِ رمز اعمال می‌کند. پیش‌تر ساختِ کاربر هر رشته‌ای
   * را می‌پذیرفت، پس رمزی که از راهِ «تغییرِ رمز» رد می‌شد از راهِ «ساخت»
   * قابلِ کاشتن بود.
   */
  if (input.password) {
    const policy = checkPasswordPolicy(input.password);
    if (!policy.ok) throw new ForbiddenError(`password.${policy.reason}`);
  }

  const managedOffices = await gateManagedOffices(input.tagIds, input.managedOfficeIds ?? []);

  const id = await db.transaction(async (tx) => {
    const rows = await tx.insert(users).values({
      name: input.name,
      email,
      username: username || null,
      phone: input.phone,
      // ⚠️ بدونِ رمز، ردیف ساخته می‌شود ولی ورود ممکن نیست — مدیر بعداً
      // از همان صفحه رمز می‌گذارد. هرگز رمزِ پیش‌فرضِ حدس‌زدنی نمی‌سازیم.
      passwordHash: input.password ? await hashPassword(input.password) : null,
      privateAccess: resolvePrivateAccess(actor, input.privateAccess, false),
    }).returning({ id: users.id });
    const userId = rows[0]!.id;

    await tx.insert(userRoles).values({ userId, role });
    await writeTags(tx, userId, input.tagIds);
    await writeOffices(tx, userId, input.officeIds, managedOffices);
    return userId;
  });

  /**
   * ⚠️ رمز از ردِ ممیزی بیرون کشیده می‌شود. پیش‌تر کلِ ورودی اسپرد می‌شد،
   * یعنی رمزِ خام برای همیشه در جدولِ ممیزی می‌ماند — جایی که خیلی‌ها
   * دسترسیِ خواندن دارند و هیچ‌کس انتظارِ راز ندارد.
   */
  const { password: _omit, ...safe } = input;
  await audit(actor, 'person.create', id, null, { role, ...safe, hasPassword: Boolean(input.password) });
  return id;
}

/**
 * افزودنِ کاربرِ **موجود** به این بخش — معادلِ انتخابگرِ زندهٔ نسخهٔ قبلی.
 * ⚠️ کاربر دوباره ساخته نمی‌شود؛ فقط نقشِ این بخش به او اضافه می‌شود، تا
 * تاریخچه و ورودش دست‌نخورده بماند.
 */
export async function attachRole(
  actor: Actor,
  userId: number,
  role: Role,
  input?: Partial<PersonInput>,
) {
  assertCanManage(actor, 'members');
  const person = await repo.getPerson(userId);
  if (!person) throw new PersonNotFoundError();
  /**
   * ⚠️ همان قاعدهٔ ویرایش: «افزودن» هم نقش، تگ و دفترِ فرد را می‌نویسد. بدونِ
   * این چک، کسی که «اعضا → مدیریت» داشت مالک را به‌عنوانِ «کاربرِ موجود» انتخاب
   * می‌کرد و نقش‌ها و دفاترش را عوض می‌کرد — قفلی که ویرایش داشت، اینجا نبود.
   */
  await assertEditableTarget(actor, userId);

  const roles = await repo.rolesOf(userId);
  const alreadyHad = roles.includes(role);
  const managedOffices = await gateManagedOffices(input?.tagIds ?? [], input?.managedOfficeIds ?? []);

  await db.transaction(async (tx) => {
    if (!alreadyHad) await tx.insert(userRoles).values({ userId, role });

    /**
     * ⚠️ نام و ایمیل **دست نمی‌خورند**. کاربر از قبل وجود دارد و با همان
     * ایمیل وارد می‌شود؛ بازنویسیِ آن با محتوای فرم یعنی یک اشتباهِ تایپی
     * می‌تواند دسترسیِ کسی را قطع کند. فقط چیزهای مربوط به **این بخش**
     * نوشته می‌شوند.
     */
    if (input?.phone) {
      await tx.update(users).set({ phone: input.phone, updatedAt: new Date() })
        .where(eq(users.id, userId));
    }
    if (input?.tagIds?.length) await writeTags(tx, userId, input.tagIds);
    if (input?.officeIds || input?.managedOfficeIds) {
      await writeOffices(tx, userId, input.officeIds ?? [], managedOffices);
    }
  });

  await audit(actor, 'person.attach', userId, null, { role, alreadyHad });
  return { added: !alreadyHad };
}

/**
 * کاربرانی که این نقش را **ندارند** — فهرستِ انتخابگرِ زنده.
 * ⚠️ کسی که همین نقش را دارد در فهرست نیست؛ وگرنه کاربر عملی را انتخاب
 * می‌کند که هیچ اثری ندارد.
 */
export async function attachCandidates(actor: Actor, role: Role) {
  assertCanManage(actor, 'members');
  return editableCandidates(actor, role);
}

/**
 * چه کسی از این صفحه ویرایش می‌شود — قاعده در `domain/access/people-edit`.
 *
 * ⚠️ بدونِ این، همکارِ ادمینی که «اعضا → مدیریت» دارد می‌توانست شناسهٔ مالک
 * را بفرستد و نام/ایمیل/نامِ کاربری/رمزِ او را عوض کند. مسیرِ حذف این چک را
 * داشت؛ ویرایش، وضعیت و رمز نداشتند.
 */
async function assertEditableTarget(actor: Actor, userId: number): Promise<void> {
  const verdict = canEditPerson({ actorRoles: actor.roles, targetRoles: await repo.rolesOf(userId) });
  if (verdict === 'owner_protected') throw new ForbiddenError('people.owner_protected');
  if (verdict === 'owner_only') throw new ForbiddenError('rbac.owner_only');
}

/**
 * کاندیداهای «کاربرِ موجود» — بدونِ کسانی که این صفحه اجازهٔ تغییرشان را ندارد.
 * همان قاعدهٔ `canEditPerson`: مالک هرگز (حتی برای خودش)، همکارِ ادمین فقط برای مالک.
 */
function editableCandidates(actor: Actor, role: Role) {
  return repo.usersWithoutRole(role, actor.roles.includes('owner') ? ['owner'] : ['owner', 'admin']);
}

/** ویرایشِ فرد. */
export async function updatePerson(actor: Actor, userId: number, input: PersonInput) {
  const scope = await clientScope(actor, 'client');
  const before = await repo.getPerson(userId);
  if (!before) throw new PersonNotFoundError();
  await assertEditableTarget(actor, userId);
  const relationsBefore = await relationsOf(userId);
  if (scope) {
    await assertScopedClient(userId, scope);
    /**
     * ⚠️ دفترهای بیرون از دامنه دست‌نخورده می‌مانند — مدیرِ دفترِ آلمان نباید
     * کارفرما را از دفترِ دیگری بیرون بیندازد. دفترِ داخلِ دامنه هم دست‌کم
     * یکی می‌ماند. نقش‌تگ و مدیریتِ دفتر همان قبلی.
     */
    const inside = input.officeIds.filter((id) => scope.includes(id));
    const outside = relationsBefore.officeIds.filter((id) => !scope.includes(id));
    const keep = inside.length > 0 ? inside : relationsBefore.officeIds.filter((id) => scope.includes(id));
    input = {
      ...input,
      tagIds: relationsBefore.tagIds,
      managedOfficeIds: relationsBefore.managedOfficeIds,
      privateAccess: before.privateAccess,
      officeIds: [...new Set([...keep, ...outside])],
    };
  }

  /**
   * ⚠️ ایمیل و نامِ کاربری با هم و بی‌اعتنا به حروف بررسی می‌شوند — همان
   * قاعدهٔ `createPerson`. مقایسهٔ حساس‌به‌حروفِ قبلی «Ali@x.com» را تکراریِ
   * «ali@x.com» نمی‌دید، و نامِ کاربری اصلاً بررسی نمی‌شد چون این مسیر
   * هرگز نمی‌نوشتش — یعنی نامِ کاربری پس از ساخت غیرقابلِ تغییر بود.
   */
  const email = normalizeIdentifier(input.email);
  const username = normalizeIdentifier(input.username ?? '');
  if (username !== '' && !isValidUsername(username)) throw new ForbiddenError('username.invalid');

  const clash = await db.select({ id: users.id }).from(users).where(
    username === ''
      ? raw`lower(${users.email}) = ${email}`
      : or(raw`lower(${users.email}) = ${email}`, raw`lower(${users.username}) = ${username}`),
  );
  if (clash.some((c) => c.id !== userId)) throw new ForbiddenError('email.taken');

  const managedOffices = await gateManagedOffices(
    input.tagIds,
    input.managedOfficeIds ?? relationsBefore.managedOfficeIds,
  );

  await db.transaction(async (tx) => {
    await tx.update(users).set({
      name: input.name,
      email: input.email,
      phone: input.phone,
      // خالی یعنی «نامِ کاربری ندارد» — `null`، نه رشتهٔ خالی (شاخصِ یکتا).
      username: username || null,
      privateAccess: resolvePrivateAccess(actor, input.privateAccess, before.privateAccess),
      updatedAt: new Date(),
    }).where(eq(users.id, userId));

    await writeTags(tx, userId, input.tagIds);
    await writeOffices(tx, userId, input.officeIds, managedOffices);
  });

  await audit(actor, 'person.update', userId, { ...before, ...relationsBefore }, input);
  // دفتر یا دسترسیِ خصوصی ممکن است دیدنِ پروژه‌ای را برداشته باشد.
  syncTelegramGroups(userId);
}

/**
 * وضعِ فعلیِ فرد به شکلِ `PersonInput` — برای ویرایشِ جزئی از دستیار (۳.۲۷.۰): فیلدی که
 * نیامده همین مقدار را نگه می‌دارد. ⚠️ گارد ندارد؛ فقط پیش از `updatePerson` (که خودش
 * می‌سنجد) و بی برگرداندن به کاربر صدا زده شود.
 */
export async function currentPersonInput(userId: number): Promise<PersonInput | null> {
  const person = await repo.getPerson(userId);
  if (!person) return null;
  const rel = await relationsOf(userId);
  return {
    name: person.name, email: person.email, phone: person.phone ?? '', username: person.username ?? '',
    tagIds: rel.tagIds, officeIds: rel.officeIds, managedOfficeIds: rel.managedOfficeIds, privateAccess: person.privateAccess,
  };
}

/**
 * نقش‌ها و دفترهای فعلیِ فرد — همان شکلِ فیلدهای فرم.
 *
 * ⚠️ این‌ها در جدول‌های جدا (`tag_relations`, `user_offices`) هستند، نه در ردیفِ
 * کاربر؛ بدونِ این عکس، جزئیاتِ رویداد هر ویرایشی را «تغییرِ نقش و دفتر» نشان
 * می‌داد چون فرم همیشه آنها را دوباره می‌فرستد و حالتِ قبل معلوم نبود.
 */
async function relationsOf(userId: number) {
  const [tagRows, officeRows] = await Promise.all([
    db.select({ id: tagRelations.tagId }).from(tagRelations)
      .where(and(eq(tagRelations.objectType, 'user'), eq(tagRelations.objectId, userId))),
    db.select({ id: userOffices.officeId, manages: userOffices.manages }).from(userOffices)
      .where(eq(userOffices.userId, userId)),
  ]);
  return {
    tagIds: tagRows.map((r) => r.id),
    officeIds: officeRows.map((r) => r.id),
    managedOfficeIds: officeRows.filter((r) => r.manages).map((r) => r.id),
  };
}

/**
 * گروه‌های تلگرامِ پروژه (۳.۲۷.۰، ممیزیِ ربات): حسابی که قفل، اخراج یا حذف شد، یا دفتر
 * و دسترسیِ خصوصی‌اش عوض شد، از هر گروهی که دیگر حقش را ندارد بیرون می‌رود. پیش از این
 * فقط تغییرِ تیمِ خودِ پروژه بیرون می‌برد و عضوِ اخراجی گفتگوی تیم را می‌دید.
 * بی‌انتظار و با import ِ پویا — مثلِ `syncTelegramGroup` در سرویسِ پروژه.
 */
function syncTelegramGroups(userId: number) {
  void import('@/server/telegram/group-members')
    .then((m) => m.syncUserGroups(userId))
    .catch(() => {});
}

/** تغییرِ حالتِ off-boarding — فعال / فقط مالی / قطع‌شده (R-PEOPLE-01). */
export async function setMemberState(actor: Actor, userId: number, raw: string) {
  assertCanManage(actor, 'members');
  const person = await repo.getPerson(userId);
  if (!person) throw new PersonNotFoundError();
  await assertEditableTarget(actor, userId);

  const state: MemberState = normalizeState(raw);
  await db.update(users)
    .set({ memberState: state, updatedAt: new Date() })
    .where(eq(users.id, userId));

  await audit(actor, 'person.state', userId, person.memberState, state);

  /**
   * ⚠️ قفل‌کردنِ حساب فقط درِ خودِ KabarzaOS را می‌بندد؛ حسابِ او در
   * سرویس‌های بیرونی باز می‌ماند. مسئولِ هر سرویس همین‌جا خبر می‌گیرد تا
   * کارِ نیمه‌تمام به کسی سپرده شود که می‌تواند تمامش کند.
   *
   * ⚠️ شکستِ اعلان نباید off-boarding را بشکند (R-NOTIF-03).
   */
  if (state !== 'active' && person.memberState === 'active') {
    try {
      await notifyRevocationNeeded(userId);
    } catch { /* اعلان بهترین‌کوشش است */ }
  }
  if (state !== 'active') syncTelegramGroups(userId);

  return state;
}

/**
 * «حذف» — چهار سرانجام دارد و پیامش باید سرانجامِ **واقعی** را بگوید
 * (R-PEOPLE-02).
 */
export async function removePerson(
  actor: Actor,
  userId: number,
  role: Role,
): Promise<{ outcome: RemoveOutcome; message: string }> {
  assertCanManage(actor, 'members');

  const person = await repo.getPerson(userId);
  if (!person) {
    return { outcome: 'noop', message: removeMessage('noop') };
  }

  const roles = await repo.rolesOf(userId);
  const outcome = planRemovePerson({
    exists: true,
    hasOtherRoles: roles.some((r) => r !== role),
    isSystemAdmin: roles.includes('owner') || roles.includes('admin'),
    hasFootprint: await repo.hasFootprint(userId),
  });

  if (outcome === 'detached') {
    await db.delete(userRoles).where(and(eq(userRoles.userId, userId), eq(userRoles.role, role)));
  } else if (outcome === 'deactivated') {
    await db.update(users)
      .set({ memberState: 'locked', updatedAt: new Date() })
      .where(eq(users.id, userId));
  } else if (outcome === 'deleted') {
    // حذفِ نرم — سوابقِ ممیزی به شناسه ارجاع می‌دهند.
    await db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, userId));
  }

  await audit(actor, `person.remove.${outcome}`, userId, person, null);
  if (outcome !== 'noop') syncTelegramGroups(userId);
  return { outcome, message: removeMessage(outcome) };
}

/* ------------------------------------------------------------------ *
 * کمکی‌ها — نوشتنِ تگ‌ها و دفاتر به‌صورتِ «جایگزینیِ کامل».
 * ------------------------------------------------------------------ */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function writeTags(tx: Tx, userId: number, tagIds: number[]) {
  await tx.delete(tagRelations).where(and(
    eq(tagRelations.objectType, 'user'),
    eq(tagRelations.objectId, userId),
  ));
  if (tagIds.length === 0) return;
  await tx.insert(tagRelations).values(
    tagIds.map((tagId) => ({ tagId, objectId: userId, objectType: 'user' as const })),
  );
}


/**
 * دفاترِ تحتِ مدیریت را با نقشِ فرد می‌سنجد — قاعده در `managedOfficesFor`.
 * ⚠️ روی **سرور**، نه فرم: فیلدِ «مدیرِ این دفاتر» وقتی هم دیده می‌شود که
 * نقش برداشته شده باشد (تا بشود پسش گرفت)، پس مقدارِ فرم به‌تنهایی حجت نیست.
 */
async function gateManagedOffices(tagIds: number[], requested: number[]): Promise<number[]> {
  if (requested.length === 0) return [];
  return managedOfficesFor({
    requested,
    tagIds,
    managerTagIds: await repo.officeManagerTagIds(),
  });
}

/**
 * ⚠️ مدیریت جداست از عضویت — می‌شود دفتری را گرداند بی‌آنکه عضوش بود (همان
 * چیزی که فرم قول می‌دهد). نسخهٔ قبلیِ این تابع فقط برای `officeIds` ردیف
 * می‌ساخت، پس دفترِ تحتِ مدیریتی که عضوش نبودی بی‌صدا می‌افتاد: «مدیرِ تیم»
 * بعد از ذخیره ناپدید می‌شد.
 */
async function writeOffices(tx: Tx, userId: number, officeIds: number[], managedIds: number[]) {
  await tx.delete(userOffices).where(eq(userOffices.userId, userId));
  const managed = new Set(managedIds);
  const all = [...new Set([...officeIds, ...managedIds])];
  if (all.length === 0) return;
  await tx.insert(userOffices).values(
    all.map((officeId) => ({ userId, officeId, manages: managed.has(officeId) })),
  );
}

export { inArray };

/* ------------------------------------------------------------------ *
 * مجوزهای per-user — دسترسیِ همکارِ ادمین
 * ------------------------------------------------------------------ */

/**
 * ⚠️ R-RBAC-10 — **فقط مالک** دسترسیِ همکار را تغییر می‌دهد.
 * `members.manage` کافی نیست: وگرنه همکاری که مدیریتِ اعضا دارد می‌تواند به
 * خودش مالی و تنظیمات بدهد و گاردِ RBAC بی‌معنا می‌شود.
 */
function assertOwner(actor: Actor): void {
  if (!actor.roles.includes('owner')) throw new ForbiddenError('rbac.owner_only');
}

/** آیا این فرد اصلاً دسترسیِ قابلِ پیکربندی دارد؟ فقط «همکارِ ادمین». */
async function assertStaff(userId: number) {
  const roles = await repo.rolesOf(userId);
  if (!roles.includes('admin')) throw new ForbiddenError('rbac.not_staff');
}

/**
 * ⚠️ R-RBAC-11 — تلهٔ حیاتی: در نسخهٔ قبلی یک کارِ نگهداشتی این مجوزها را در هر
 * ارتقا پاک می‌کرد. هیچ عملیاتِ خودکاری نباید این جدول را کورکورانه خالی کند؛
 * فقط همین سرویس با تصمیمِ صریحِ مالک آن را می‌نویسد.
 */
export async function getAccessForm(actor: Actor, userId: number) {
  assertOwner(actor);
  await assertStaff(userId);

  const rows = await db.select({ permission: userPermissions.permission })
    .from(userPermissions).where(eq(userPermissions.userId, userId));
  const granted = rows.map((r) => r.permission);

  return {
    levels: levelsOf(granted),
    // تیک = نمایش؛ پس تبِ ناموجود در «پنهان» نمایان است.
    visibleTabs: REPORT_TABS.map((t) => t.key).filter((k) => !hiddenTabsFrom(granted).includes(k)),
  };
}

export async function setUserAccess(
  actor: Actor,
  userId: number,
  input: { levels: Record<string, string>; visibleTabs: string[] },
) {
  assertOwner(actor);
  await assertStaff(userId);

  const person = await repo.getPerson(userId);
  if (!person) throw new PersonNotFoundError();

  // فقط مقادیرِ شناخته‌شده — ورودی هرگز مجوزِ دلخواه نمی‌سازد.
  const rows = [
    ...permissionsFor(input.levels),
    ...hideRowsFor(input.visibleTabs),
  ].filter(isStorablePermission);
  const valid = [...new Set(rows)];

  await db.transaction(async (tx) => {
    await tx.delete(userPermissions).where(eq(userPermissions.userId, userId));
    if (valid.length > 0) {
      await tx.insert(userPermissions).values(valid.map((permission) => ({ userId, permission })));
    }
  });

  await audit(actor, 'person.permissions', userId, null, valid);
  return valid;
}

/** تب‌های گزارشی که این کاربر می‌بیند — مالک همیشه همه را می‌بیند. */
export async function visibleReportTabs(actor: Actor): Promise<string[]> {
  const all = REPORT_TABS.map((t) => t.key);
  if (actor.roles.includes('owner')) return all;

  const rows = await db.select({ permission: userPermissions.permission })
    .from(userPermissions).where(eq(userPermissions.userId, actor.id));
  const hidden = new Set(hiddenTabsFrom(rows.map((r) => r.permission)));
  return all.filter((k) => !hidden.has(k));
}

/**
 * فهرستِ همکارانِ ادمین — خانهٔ صفحهٔ «دسترسی‌ها».
 *
 * ⚠️ در نسخهٔ قبلی این پنل روی صفحهٔ کاربرانِ سامانهٔ قبلی بود؛ اینجا چنین صفحه‌ای
 * وجود ندارد، پس به تنظیمات (که خودش مالک‌محور است) منتقل شده تا این
 * قابلیت بی‌خانه و دست‌نیافتنی نماند.
 */
/**
 * اعطا و پس‌گرفتنِ نقشِ «همکارِ ادمین».
 *
 * ⚠️ چرا لازم شد: این نقش **هیچ راهی از رابط نداشت**. فرمِ افزودنِ فرد نقش
 * را از خودِ بخش می‌گیرد و به `member|client` محدود است، و تبِ «دسترسی
 * همکاران» فقط کسانی را پیکربندی می‌کند که از قبل نقش را دارند — یعنی تا
 * امروز تنها راهِ ساختنِ همکارِ ادمین، اسکریپتِ seed یا SQL ِ دستی بود.
 *
 * ⚠️ فقط مالک. و خودِ نقش هیچ دسترسی‌ای نمی‌دهد (`ROLE_PERMISSIONS.admin`
 * عمداً خالی است) — فقط در را باز می‌کند تا مالک بتواند بخش‌به‌بخش
 * دسترسی بدهد.
 */
export async function grantStaffRole(actor: Actor, userId: number): Promise<void> {
  assertOwner(actor);
  const person = await repo.getPerson(userId);
  if (!person) throw new PersonNotFoundError();

  await db.insert(userRoles).values({ userId, role: 'admin' }).onConflictDoNothing();
  await audit(actor, 'person.staff.grant', userId, null, { userId });
}

export async function revokeStaffRole(actor: Actor, userId: number): Promise<void> {
  assertOwner(actor);

  await db.transaction(async (tx) => {
    await tx.delete(userRoles)
      .where(and(eq(userRoles.userId, userId), eq(userRoles.role, 'admin')));
    /**
     * ⚠️ دسترسی‌های per-user هم می‌روند: ماندنشان یعنی اگر روزی دوباره
     * همکار شود، بی‌خبر همان دسترسی‌های قبلی را پس بگیرد.
     */
    await tx.delete(userPermissions).where(eq(userPermissions.userId, userId));
  });
  await audit(actor, 'person.staff.revoke', userId, null, { userId });
}

/**
 * کسانی که می‌توانند همکارِ ادمین شوند — کاربرِ فعالی که هنوز نیست.
 * ⚠️ مالک خودش در فهرست نمی‌آید؛ او از قبل همه‌چیز را دارد.
 */
export async function listStaffCandidates(actor: Actor) {
  assertOwner(actor);
  const rows = await db
    .selectDistinct({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(and(isNull(users.deletedAt), eq(users.memberState, 'active')))
    .orderBy(users.name);

  const taken = await db
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .where(inArray(userRoles.role, ['owner', 'admin']));
  const skip = new Set(taken.map((r) => r.userId));

  return rows.filter((r) => !skip.has(r.id));
}

export async function listStaff(actor: Actor) {
  assertOwner(actor);

  const rows = await db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .where(and(eq(userRoles.role, 'admin'), isNull(users.deletedAt)))
    .orderBy(users.name);

  const perms = rows.length === 0 ? [] : await db
    .select({ userId: userPermissions.userId, permission: userPermissions.permission })
    .from(userPermissions)
    .where(inArray(userPermissions.userId, rows.map((r) => r.id)));

  const byUser = new Map<number, string[]>();
  for (const p of perms) byUser.set(p.userId, [...(byUser.get(p.userId) ?? []), p.permission]);

  return rows.map((r) => ({ ...r, levels: levelsOf(byUser.get(r.id) ?? []) }));
}

/**
 * تعیینِ رمز برای فردِ دیگر — کارِ مدیرِ اعضا.
 *
 * ⚠️ رمزِ فعلی پرسیده نمی‌شود چون مدیر آن را نمی‌داند؛ به‌جایش خودِ عمل
 * در لاگِ ممیزی می‌نشیند تا معلوم باشد چه کسی رمزِ چه کسی را عوض کرده.
 *
 * ⚠️ مدیر رمزِ **خودش** را از این راه عوض نمی‌کند: آنجا رمزِ فعلی لازم
 * است (`changeMyPassword`)، وگرنه نشستِ دزدیده‌شده می‌توانست حساب را
 * بدزدد.
 */
export async function setPersonPassword(
  actor: Actor,
  userId: number,
  password: string,
): Promise<void> {
  // مدیرِ دفتر رمزِ ورودِ کارفرمای دفترِ خودش را می‌گذارد (۲.۴۴.۰)، نه هیچ عضوی را.
  const scope = await clientScope(actor, 'client');
  if (scope) await assertScopedClient(userId, scope);
  if (userId === actor.id) throw new ForbiddenError('password.use_profile');

  const policy = checkPasswordPolicy(password);
  if (!policy.ok) throw new PasswordPolicyError(policy.reason ?? 'too_short');

  const person = await repo.getPerson(userId);
  if (!person) throw new PersonNotFoundError();
  await assertEditableTarget(actor, userId);

  await db.update(users)
    // ⚠️ رمزی که مدیر عوض می‌کند همهٔ نشست‌های آن عضو را می‌بندد (۲.۵۷.۰).
    .set({ passwordHash: await hashPassword(password), sessionsValidAfter: wholeSecondNow(), updatedAt: new Date() })
    .where(eq(users.id, userId));
  // …و توکن‌های MCP، اتصال‌های وب و پیوندِ تلگرامِ او هم بسته می‌شوند.
  await revokeAllAccess(userId);

  await audit(actor, 'person.password', userId, null, { changed: true });
}

export class PasswordPolicyError extends Error {
  constructor(readonly reason: 'too_short' | 'too_common') {
    super(reason);
    this.name = 'PasswordPolicyError';
  }
}
