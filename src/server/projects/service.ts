import { taskStart } from '@/domain/projects/task-dates';
import { assertNotBurst, assertTextLength, BURST_WINDOW_SECONDS } from '@/domain/access/text-limit';
import { tagName } from '@/db/tag-name';
import { alias } from 'drizzle-orm/pg-core';
import { deleteProjectGroupsTx } from '@/server/messaging/groups';
import { currentLocale, getT } from '@/i18n/server';
import { notInArray, and, eq, inArray, isNotNull, isNull, asc, like, or, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import {
  attachments, comments, ledger, notifications, paymentRequests, projectClients, projectMembers,
  projectPayments, projectQa, projects, reviews, tags, tagRelations, tasks, taskRoles, unitEntries,
  tenderBids, timelogs, auditLog, userOffices, users, currencies, meetings, libraryProjects,
} from '@/db/schema';
import { canManageSection, canViewSection, type Actor } from '@/domain/access/permissions';
import { assertCanManage, assertCanView, canSeeScope, filterVisible, ForbiddenError, visibleScopes, assertOwner, filterVisibleFor } from '@/domain/access/guard';
import { visibleTasksForMember } from '@/domain/projects/task-visibility';
import { canSeeSiteLinks } from '@/domain/projects/site-links';
import { maskProject } from '@/domain/projects/project-mask';
import type { RelationKey } from '@/domain/projects/tabs';
import { excerptWords, openThreads } from '@/domain/dashboard/focus';
/** برچسبِ کنارِ نامِ مدیران در فهرستِ «تخصیص به». */
const MANAGER_ROLE_LABEL = 'مدیریت';
import { handoverPlan, tasksToAutoAssign } from '@/domain/projects/role-assignment';
import { isDoneStatus, statusForDependency, tasksToRelease, wouldCycle } from '@/domain/projects/dependency';
import { diffMembers, planAddMember, type MemberInput } from '@/domain/projects/members';
import { storedPayType, unifyPayTypes, type PayType } from '@/domain/projects/pay-type';
import {
  assertCanLighten, canSetParent, impactState, planDelete,
  type LightenSummary, type ProjectImpact, isFrozenProject,
} from '@/domain/projects/lifecycle';
import { commentAuthor, OPEN_STATUS, toggleStatus, type CommentType } from '@/domain/projects/comments';
import { assigneeOptions } from '@/domain/projects/assignees';
import { claimableRoleIds, canClaimTask } from '@/domain/projects/claim';
import { planQaApply, qaToggle, type QaAudience } from '@/domain/projects/qa';
import {
  openRolesForUser, planApproveBid, planTenderRoles, planWithdrawBid, tenderIsOpen,
  validateBid, type BidRejection, type TenderRoleRow,
} from '@/domain/projects/tender';
import { notify } from '@/server/notifications/service';
import { announceComment, announceTask } from '@/server/telegram/group';
import {
  assertCanInteractWithProject, assertCanManageProject, assertCanViewProject, assertNotFrozen,
  canManageProject, canViewProject, membershipProjectIds, moneyAudience, projectRelation, canInteractWithProject, managedOfficeProjectIds, pmProjectIds,
  isProjectFrozen, isClientOnly, canAssignProjectManager,
} from './authority';
import { canSetTaskStatus } from '@/domain/projects/task-status-authority';
import { changesProjectManagers } from '@/domain/projects/project-roles';
import { canEditTeamMoney, canSeeProjectFinance, canSeeProjectPrice } from '@/domain/access/project-money';
import { visiblePayments } from '@/domain/access/project-payments';
import { canCreateProject, canManageProject as decideManage, mayCreateProjects, PM_CAP } from '@/domain/access/project-scope';
import {
  assignableToPeople, ASSISTANT_LABEL, FALLBACK_MEMBER_LABEL, nameForViewer, type ViewerContext, CLIENT_LABEL,
} from '@/domain/access/viewer-names';
import { resolveAssignment } from '@/domain/projects/assignment';
import { normalizeTiming } from '@/domain/projects/reviews';
import {
  assignmentDelta, commentRecipients, ownerIds, reviewRecipients, taskDoerIds,
} from '@/server/notifications/audience';
import * as repo from './repository';
import { defaultProjectStatusId, defaultTaskStatusId } from '@/domain/projects/defaults';
import { discardUploads, removeFiles, storeUploads, type StoredUpload, type UploadBlob } from '@/server/files/service';
import { rowValueIn, teamSummary } from '@/domain/team-money/payments';
import { rateSource } from '@/server/finance/service';
import { matrixForIds, rowCells } from '@/server/availability/service';
import { weekOrder, weekdayIndex, WEEKDAYS } from '@/domain/availability/weekly';
import { getSystemConfig } from '@/server/settings/system-service';

/**
 * سرویسِ پروژه — تنها دروازه‌ای که UI و API از آن رد می‌شوند.
 *
 * ⚠️ R-ARCH-01 — هر گاردی اینجاست، نه در صفحه. درسِ نسخهٔ قبلی: گاردِ لایهٔ صفحه
 * را هر مسیرِ جدید (API، ایجنت، ایمپورت) دور می‌زند.
 */

/** فهرستِ پروژه‌ها — فقط scopeهایی که بازیگر اجازه دارد. */
export async function listProjects(actor: Actor): Promise<VisibleProjectRow[]> {
  if (canViewSection(actor, 'projects')) {
    /**
     * ⚠️ مدیرِ سراسری هم رابطه‌هایش را می‌گیرد (۳.۲۸.۰): بی آن فهرستش همهٔ پروژه‌ها
     * بود و بخشِ «پروژه‌های شما» هرگز نمی‌آمد — همکارِ مدیر پروژه‌هایی را که خودش
     * عضوشان است لای بقیه پیدا نمی‌کرد.
     */
    const [rows, asMember, asClient, managed] = await Promise.all([
      repo.listProjects(visibleScopes(actor)),
      membershipProjectIds(actor.id, ['member', 'tender']),
      membershipProjectIds(actor.id, ['client']),
      managedOfficeProjectIds(actor.id),
    ]);
    const masked = maskLinks(actor, await maskNames(actor, await maskPrices(actor, rows)));
    return withRelations(masked, asMember, asClient, managed);
  }
  /**
   * مسیرِ عضویتی — پورتِ «پروژه‌های من» ِ نسخهٔ قبلی: عضو/کارفرما فقط
   * پروژه‌های خودش را می‌بیند. scope اینجا هر دو است، چون عضویت بر آن
   * مقدم است (کسی که روی پروژهٔ خصوصی امضا شده، می‌بیندش).
   */
  // عضویت‌ها + پروژه‌های دفاترِ تحتِ مدیریت (پورتِ سه بخشِ «همهٔ پروژه‌ها»).
  const [asMember, asClient, managed] = await Promise.all([
    membershipProjectIds(actor.id, ['member', 'tender']),
    membershipProjectIds(actor.id, ['client']),
    managedOfficeProjectIds(actor.id),
  ]);
  const ids = [...new Set([...asMember, ...asClient, ...managed])];
  const rows = maskLinks(actor, await maskNames(actor, await maskPrices(actor, await repo.listProjects(['company', 'private'], ids))));
  /**
   * رابطهٔ من با هر پروژه — شبکه با آن سه بخشِ نسخهٔ قبلی را جدا می‌کند
   * («پروژه‌های شما / به‌عنوان کارفرما / دفاترِ تحتِ مدیریت»). پیش از این
   * همه در یک شبکه بودند و معلوم نبود کدام پروژه با کدام نقش آمده.
   */
  return withRelations(rows, asMember, asClient, managed);
}

/** رابطهٔ من با هر پروژه — مشترکِ مسیرِ مدیر و مسیرِ عضویتی. */
function withRelations<T extends { id: number }>(
  rows: T[], asMember: number[], asClient: number[], managed: number[],
): Array<T & { relations: RelationKey[] }> {
  const m = new Set(asMember), c = new Set(asClient), o = new Set(managed);
  return rows.map((r) => ({
    ...r,
    relations: ([
      m.has(r.id) && 'member',
      c.has(r.id) && 'client',
      o.has(r.id) && 'managed',
    ] as const).filter((k): k is RelationKey => k !== false),
  }));
}

/**
 * لینک‌های سایتِ پروژه روی **فهرست** (۲.۱۹.۰): کارفرمای صرف فقط وقتی می‌بیند که
 * تیم «نمایش به کارفرما» را زده باشد. مدیرِ سراسری و تیم همیشه می‌بینند.
 * ⚠️ خالی‌کردن در سرور است، نه پنهان‌کردن در کارت — وگرنه آدرسِ آزمایشی در
 * payload ِ صفحه می‌ماند و با View Source خوانده می‌شد.
 */
function maskLinks<T extends repo.ProjectListRow>(actor: Actor, rows: T[]): T[] {
  if (canManageSection(actor, 'projects')) return rows;
  return rows.map((r) => {
    const clientOnly = r.clients.some((c) => c.userId === actor.id)
      && !r.members.some((m) => m.userId === actor.id);
    return canSeeSiteLinks({ clientOnly, urlsClientVisible: r.urlsClientVisible })
      ? r
      : { ...r, liveUrl: '', testUrl: '' };
  });
}

/**
 * ماسکِ نام روی **فهرست** — همان قاعدهٔ صفحهٔ پروژه، این‌بار روی چیپ‌های کارت.
 *
 * ⚠️ چرا نسخهٔ قبلی این را ندارد و ما لازمش داریم: آنجا کارتِ پروژه فقط در
 * پنلِ ادمین است و کارفرما هرگز نمی‌بیندش. اینجا یک شبکهٔ پروژه برای همه
 * است، پس بدونِ این ماسک، کارفرما نامِ اعضا را از روی کارت می‌خواند در
 * حالی که صفحهٔ خودِ پروژه آن را به «طراح» تبدیل می‌کند — یعنی نشتی از
 * راهِ فهرست، درست همان چیزی که ماسک برای جلوگیری از آن نوشته شد.
 *
 * ⚠️ دو کوئریِ ثابت برای کلِ فهرست، نه به‌ازای هر پروژه (R-PERF-01): چیپ‌ها
 * خودشان می‌گویند بیننده روی هر پروژه عضو است یا کارفرما، و فقط «مدیرِ
 * این پروژه بودن» است که باید پرسیده شود.
 */
async function maskNames<T extends repo.ProjectListRow>(actor: Actor, rows: T[]): Promise<T[]> {
  // مدیرِ سراسری هر نامی را همان‌طور که هست می‌بیند.
  if (rows.length === 0 || canManageSection(actor, 'projects')) return rows;

  /**
   * ⚠️ فقط پروژه‌هایی که بیننده رویشان امضا دارد ماسک می‌خورند: هر دو قاعدهٔ
   * `nameForViewer` به «بیننده عضو/کارفرمای همین پروژه است» مشروط‌اند، پس
   * برای بقیه کوئری زدن هم بی‌فایده است.
   */
  const involved = rows.some((r) =>
    r.members.some((m) => m.userId === actor.id) || r.clients.some((c) => c.userId === actor.id));
  if (!involved) return rows;

  const [pmRows, managedOffices, assistants] = await Promise.all([
    db.select({ projectId: projectMembers.projectId })
      .from(projectMembers)
      .innerJoin(tags, eq(tags.id, projectMembers.roleTagId))
      .where(and(eq(projectMembers.userId, actor.id), eq(tags.grantsCap, PM_CAP))),
    db.select({ officeId: userOffices.officeId })
      .from(userOffices)
      .where(and(eq(userOffices.userId, actor.id), eq(userOffices.manages, true))),
    repo.assistantUserIds(),
  ]);
  const pmOn = new Set(pmRows.map((r) => r.projectId));
  const managedOfficeIds = managedOffices.map((r) => r.officeId);
  const assistantIds = new Set(assistants);
  /**
   * ⚠️ برچسب‌های ماسک به زبانِ بیننده — همان کاری که صفحهٔ پروژه می‌کند (B7).
   * پیش از این کارتِ پروژه برای عضوِ انگلیسی‌زبان «کارفرما» ِ فارسی می‌نوشت.
   */
  const t = await getT();
  const labels = { member: t(FALLBACK_MEMBER_LABEL), client: t(CLIENT_LABEL), assistant: t(ASSISTANT_LABEL) };

  return rows.map((r) => {
    const viewerIsMember = r.members.some((m) => m.userId === actor.id);
    const viewerIsClient = r.clients.some((c) => c.userId === actor.id);
    if (!viewerIsMember && !viewerIsClient) return r;

    const ctx: ViewerContext = {
      managesProject: decideManage({
        hasGlobalManage: false,
        isPmOnProject: pmOn.has(r.id),
        projectOfficeId: r.officeId,
        managedOfficeIds,
        isMemberOfProject: viewerIsMember,
      }),
      viewerIsClient,
      viewerIsMember,
      roleByUser: new Map(r.members.map((m) => [m.userId, m.roleName ?? labels.member])),
      clientIds: new Set(r.clients.map((c) => c.userId)),
      assistantIds,
      viewerId: actor.id,
      labels,
    };

    return {
      ...r,
      members: r.members.map((m) => ({ ...m, name: nameForViewer(m.userId, m.name, ctx) })),
      clients: r.clients.map((c) => ({ ...c, name: nameForViewer(c.userId, c.name, ctx) })),
    };
  });
}

/**
 * قیمت را از ردیف‌هایی که کاربر حقِ دیدنشان را ندارد **بیرون می‌کشد**.
 *
 * ⚠️ صفر کردنِ عدد، نه پنهان‌کردنش در UI: کارتِ پروژه کامپوننتِ کلاینت است
 * و هر چه به آن پاس شود در payload ِ صفحه می‌نشیند — پنهان‌کردن با شرطِ
 * رندر، قیمت را از View Source پاک نمی‌کند.
 *
 * ⚠️ یک کوئریِ ثابت برای کلِ فهرست، نه یکی به‌ازای هر پروژه: مدیرِ سراسری و
 * مدیرِ مالی اصلاً کوئری نمی‌خورند.
 */
/**
 * ردیفِ پروژه آن‌طور که به فهرست می‌رسد — با پرچمِ حقِ دیدنِ قیمت.
 * کارت باید بداند «قیمت را ندارم» با «قیمت صفر است» فرق دارد.
 */
export type VisibleProjectRow = repo.ProjectListRow & {
  canSeePrice: boolean;
  /** فقط مسیرِ عضویتی — رابطهٔ بیننده با پروژه (`domain/projects/tabs`). */
  relations?: RelationKey[];
};

async function maskPrices<T extends { id: number; price: string; billableExpenses: string }>(
  actor: Actor,
  rows: T[],
): Promise<Array<T & { canSeePrice: boolean }>> {
  if (canManageSection(actor, 'projects') || canManageSection(actor, 'finance')) {
    return rows.map((r) => ({ ...r, canSeePrice: true }));
  }
  if (rows.length === 0) return [];

  const clientOf = await repo.clientProjectIds(actor.id, rows.map((r) => r.id));
  return rows.map((r) => (clientOf.has(r.id)
    /**
     * ⚠️ پرچمِ صریح، نه حدس از روی «قیمت صفر است»: پروژه‌ای می‌تواند
     * واقعاً صفر باشد و آن‌وقت کارت بی‌دلیل مبلغ را پنهان می‌کرد.
     */
    ? { ...r, canSeePrice: true }
    : { ...r, price: '0', billableExpenses: '0', canSeePrice: false }));
}

export class NotFoundError extends Error {
  constructor() {
    super('not found');
    this.name = 'NotFoundError';
  }
}

/**
 * یک پروژه.
 * ⚠️ scope بعد از خواندن چک می‌شود — «یافت نشد» برمی‌گردد نه «ممنوع»،
 * تا وجودِ پروژهٔ خصوصی لو نرود.
 */
export async function getProject(actor: Actor, id: number) {
  const project = await repo.getProject(id);
  if (!project) throw new NotFoundError();

  // بینندهٔ مجوزی: گاردِ scope مثلِ قبل.
  if (canViewSection(actor, 'projects')) {
    if (!canSeeScope(actor, project.scope as 'company' | 'private')) throw new NotFoundError();
    return project;
  }

  /**
   * مسیرِ عضویتی (`user_can_access` نسخهٔ قبلی) — عضو/کارفرمای همین پروژه یا
   * مدیرِ دفترِ مالک. «یافت نشد»، نه «ممنوع»، تا وجودِ پروژه لو نرود.
   */
  if (await canViewProject(actor, id)) return project;
  throw new NotFoundError();
}

/** والدِ انتخاب‌شده قواعدِ سلسله‌مراتب را نقض می‌کند (R-PROJ-20). */
export class InvalidParentError extends Error {
  constructor() {
    super('invalid_parent');
    this.name = 'InvalidParentError';
  }
}

/** ثبتِ رویداد در لاگِ ممیزی — با نوعِ عامل (انسان یا ایجنت). */
async function audit(actor: Actor, action: string, objectId: number, before?: unknown, after?: unknown) {
  await db.insert(auditLog).values({
    actorType: 'user',
    actorId: actor.id,
    action,
    objectType: 'project',
    objectId,
    before: before ?? null,
    after: after ?? null,
  });
}

/**
 * به‌روزرسانیِ اعضا — diff-محور (R-PROJ-08/09/11).
 * فهرستِ `newlyAdded` برمی‌گردد تا لایهٔ بالاتر فقط به آن‌ها اعلان بدهد.
 */
/** نامِ تگ‌ها به زبانِ درخواست — برای بدنهٔ اعلان. */
async function roleNamesOf(ids: number[]): Promise<Map<number, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db.select({ id: tags.id, name: tagName(await currentLocale()) })
    .from(tags).where(inArray(tags.id, ids));
  return new Map(rows.map((r) => [r.id, r.name ?? '']));
}

/**
 * اعلانِ «به پروژه اضافه شدید» — عضو با/بی نقش، یا کارفرما (پورتِ
 * `Notifications::project_signed()`). پیش از این بدنه فقط نامِ پروژه بود و
 * کارفرما اصلاً خبردار نمی‌شد.
 */
function signedNotice(
  projectId: number,
  projectTitle: string,
  who: { client: true } | { client: false; role: string },
) {
  // ⚠️ نامِ پروژه در عنوان هست؛ بدنه فقط نقش را می‌گوید (پیش از این دو بار تکرار می‌شد).
  const body = who.client
    ? 'نقشِ شما: کارفرما'
    : who.role
      ? 'نقشِ شما: {role}'
      : 'نقشِ شما: عضوِ تیم';
  return {
    type: 'project.signed',
    title: 'به پروژه اضافه شدید: {project}',
    body,
    params: { project: projectTitle, role: who.client ? '' : who.role },
    url: `/projects/${projectId}`,
  };
}

/**
 * نقشِ عضو باید واقعاً **نقش** باشد — تگی از نوعِ `member_role`.
 *
 * ⚠️ پیش از این هر شناسهٔ تگی (دفتر، دستهٔ دفترکل، وضعیتِ پروژه…) به‌عنوانِ
 * نقشِ عضو پذیرفته می‌شد: فرم فقط نقش‌ها را نشان می‌داد، ولی درخواستِ دستی
 * هر چیزی را می‌نوشت و بعد نامِ یک وضعیت به‌جای نقش روی کارتِ عضو می‌نشست.
 * همان گاردی که `setProjectStatus` و `assertTaskTags` دارند.
 */
async function assertMemberRoleTags(ids: ReadonlyArray<number | null | undefined>): Promise<void> {
  const wanted = [...new Set(ids.filter((id): id is number => typeof id === 'number' && id > 0))];
  if (wanted.length === 0) return;
  const roles = new Set((await repo.memberRoleTags()).map((r) => r.id));
  if (wanted.some((id) => !roles.has(id))) throw new NotFoundError();
}

/**
 * گروهِ تلگرامِ پروژه (۲.۳۶.۰): تازه‌وارد دعوت و رفته بیرون می‌شود. بی‌انتظار و
 * با import ِ پویا — کارِ اصلی منتظرِ تلگرام نمی‌ماند و وابستگیِ چرخه‌ای ساخته نمی‌شود.
 */
function syncTelegramGroup(projectId: number, change: { invite?: number[]; remove?: number[] }) {
  if (!change.invite?.length && !change.remove?.length) return;
  void import('@/server/telegram/group-members')
    .then((m) => m.syncGroupMembers(projectId, change))
    .catch(() => {});
}

export async function setMembers(actor: Actor, projectId: number, desired: MemberInput[]) {
  const project = await getProject(actor, projectId); // گاردِ scope
  await assertCanManageProject(actor, projectId);
  await assertMemberRoleTags(desired.map((d) => d.roleTagId));

  const [existing, inactive, owed, pmRoles] = await Promise.all([
    repo.listMembers(projectId),
    repo.inactiveUserIds(),
    repo.owedUserIds(projectId),
    repo.pmRoleTagIds(),
  ]);
  // ⚠️ گذاشتن یا برداشتنِ «مدیر پروژه» اختیارِ جدا می‌خواهد (۲.۴۲.۰) — نه خودِ مدیرِ پروژه.
  if (changesProjectManagers(existing, desired.map((d) => ({ userId: d.userId, roleTagId: d.roleTagId ?? null })), pmRoles)
    && !(await canAssignProjectManager(actor, projectId))) {
    throw new ForbiddenError('project.pm_assign');
  }
  /**
   * ⚠️ مدیرِ پروژه/تیم مبلغ را نمی‌بیند، پس فرمش هم مبلغی نمی‌فرستد: مبلغِ
   * ردیف‌های موجود از دیتابیس نگه داشته می‌شود و عضوِ تازه صفر می‌گیرد تا
   * مدیرِ مالی بعداً تعیینش کند. بدونِ این، ذخیرهٔ فرم همهٔ مبالغ را صفر می‌کرد.
   */
  if (!canEditTeamMoney(actor)) {
    desired = desired.map((d) => {
      const row = existing.find((e) => e.userId === d.userId && e.roleTagId === d.roleTagId)
        ?? existing.find((e) => e.userId === d.userId);
      return row
        ? { ...d, agreedAmount: row.agreedAmount, unitRate: row.unitRate, currencyId: row.currencyId, payType: row.payType }
        : { ...d, agreedAmount: '0', unitRate: '0', currencyId: null, payType: null };
    });
  }
  /**
   * نوعِ دستمزد (۲.۵۱.۰): یکی برای هر نفر، و هم‌نوعِ پروژه خالی ذخیره می‌شود
   * تا تغییرِ بعدیِ نوعِ پروژه این عضو را هم با خودش ببرد.
   */
  desired = unifyPayTypes(desired.map((d) => ({ ...d, payType: d.payType ?? null })))
    .map((d) => ({ ...d, payType: storedPayType(d.payType, project.isUnitBased) }));
  // R-PROJ-10 — نقشِ اصلی فقط برای کسانی لازم است که نقش انتخاب نکرده‌اند.
  const needRole = desired.filter((d) => !d.roleTagId).map((d) => d.userId);
  const primaryRoleOf = await repo.primaryRoleOf([...new Set(needRole)]);

  const diff = diffMembers(desired, existing, {
    inactiveUserIds: inactive,
    primaryRoleOf,
    owedUserIds: owed,
  });

  await db.transaction(async (tx) => {
    if (diff.toDelete.length) {
      await tx.delete(projectMembers).where(inArray(projectMembers.id, diff.toDelete));
    }
    for (const { id, input } of diff.toUpdate) {
      await tx.update(projectMembers)
        .set({
          agreedAmount: input.agreedAmount,
          unitRate: input.unitRate ?? '0',
          currencyId: input.currencyId ?? null,
          payType: input.payType ?? null,
          updatedAt: new Date(),
        })
        .where(eq(projectMembers.id, id));
    }
    if (diff.toInsert.length) {
      await tx.insert(projectMembers).values(
        diff.toInsert.map((m) => ({
          projectId,
          userId: m.userId,
          roleTagId: m.roleTagId,
          agreedAmount: m.agreedAmount,
          unitRate: m.unitRate ?? '0',
          currencyId: m.currencyId ?? null,
          payType: m.payType ?? null,
        })),
      );
    }
  });

  await audit(actor, 'members.set', projectId, existing, desired);

  const deleted = new Set(diff.toDelete);
  const removedUsers = [...new Set(existing.filter((e) => deleted.has(e.id)).map((e) => e.userId))]
    .filter((uid) => !existing.some((e) => e.userId === uid && !deleted.has(e.id))
      && !desired.some((d) => d.userId === uid));
  await notifyOwnersOfTeamChange(actor, projectId, removedUsers, 'removed');
  const had0 = new Set(existing.map((m) => m.userId));
  syncTelegramGroup(projectId, {
    remove: removedUsers,
    invite: [...new Set(diff.toInsert.map((m) => m.userId).filter((id) => !had0.has(id)))],
  });

  /**
   * ⚠️ تسکِ نقشیِ منتظر → به عضوِ تازه.
   *
   * تسک را می‌شود پیش از آمدنِ آدمش به یک **نقش** سپرد («دیزاینر»). وقتی
   * بالاخره کسی با آن نقش اضافه شد، آن کارها باید به او برسند؛ وگرنه در
   * صف می‌ماندند و کسی هرگز نمی‌دیدشان. اگر بیش از یک نفر آن نقش را دارد،
   * دست نمی‌خورند تا خودشان برش دارند (`role-assignment`).
   */
  if (diff.toInsert.length > 0) {
    const openRoleTasks = await repo.openTasksWithRoles(projectId);
    const holders = await repo.roleHoldersFor([projectId]);
    const holderCount = new Map<number, number>();
    for (const h of holders) {
      if (h.roleTagId === null) continue;
      holderCount.set(h.roleTagId, (holderCount.get(h.roleTagId) ?? 0) + 1);
    }
    const roleRows = openRoleTasks
      .filter((r): r is typeof r & { roleTagId: number } => r.roleTagId !== null)
      .map((r) => ({ taskId: r.taskId, roleTagId: r.roleTagId, claimedBy: r.claimedBy, assignedTo: r.assignedTo }));

    /*
     * ⚠️ یک تراکنش (ممیزیِ ۲۰۲۶-۱۲): مسئولِ تسک و ادعای نقش با هم نوشته می‌شوند؛ پیش از این خطای
     * دومی تسک را به عضو می‌داد ولی نقش «بی‌صاحب» می‌ماند (یا برعکس).
     */
    const assigned = await db.transaction(async (tx) => {
      const out: Array<{ userId: number; taskIds: number[] }> = [];
      for (const member of diff.toInsert) {
        const taskIds = tasksToAutoAssign(roleRows, member, holderCount);
        if (taskIds.length === 0) continue;
        await tx.update(tasks)
          .set({ assignedTo: member.userId, updatedAt: new Date() })
          .where(inArray(tasks.id, taskIds));
        await tx.update(taskRoles)
          .set({ claimedBy: member.userId, updatedAt: new Date() })
          .where(and(
            inArray(taskRoles.taskId, taskIds),
            eq(taskRoles.roleTagId, member.roleTagId!),
          ));
        out.push({ userId: member.userId, taskIds });
      }
      return out;
    });
    for (const a of assigned) await audit(actor, 'task.auto_assign', projectId, null, a);
  }

  /**
   * پورتِ `project_signed` — به **خودِ** کسی که تازه امضا شده، نه به همه.
   *
   * ⚠️ «تازه» یعنی پیش از این در **هیچ** نقشی روی پروژه نبوده. نسخهٔ قبلی هم
   * همین شرط را دارد؛ وگرنه تغییرِ نقشِ یک عضو برایش «به پروژه اضافه شدید»
   * می‌فرستاد.
   */
  const had = new Set(existing.map((m) => m.userId));
  const freshIds = [...new Set(
    diff.toInsert.map((m) => m.userId).filter((id) => !had.has(id) && id !== actor.id),
  )];
  if (freshIds.length > 0) {
    const project = await repo.getProject(projectId);
    // نقشِ هر تازه‌وارد در بدنه می‌آید — «با نقش (دولوپر)».
    const roleOfFresh = new Map<number, number | null>();
    for (const m of diff.toInsert) if (!roleOfFresh.has(m.userId)) roleOfFresh.set(m.userId, m.roleTagId);
    const roleNames = await roleNamesOf(
      [...new Set([...roleOfFresh.values()].filter((id): id is number => id !== null))],
    );
    for (const userId of freshIds) {
      const role = roleNames.get(roleOfFresh.get(userId) ?? -1) ?? '';
      await notify([userId], signedNotice(projectId, project?.title ?? '', { client: false, role }));
    }
  }

  /**
   * ⚠️ نامِ کسانی که به‌خاطرِ طلب ماندند، برای گفتن به کاربر. شناسه به‌تنهایی
   * در پیام بی‌فایده است و این تنها جایی است که نامشان در دسترس است.
   */
  const nameOf = (id: number) => existing.find((m) => m.userId === id)?.userName ?? `#${id}`;
  return {
    ...diff,
    keptOwedNames: diff.keptOwed.map(nameOf),
    keptFormerNames: diff.keptFormer.map(nameOf),
  };
}

/**
 * قطع/وصلِ دسترسیِ یک نفر به **این** پروژه — بدونِ برداشتنش.
 *
 * ⚠️ چرا لازم است: دو قاعده مانعِ حذفِ عضو می‌شوند (عضوِ سابق، و طلبِ
 * تسویه‌نشده) و هر دو درست‌اند — پول نباید با یک ویرایشِ گروهی ناپدید شود.
 * ولی راهِ سومی نبود: مدیر یا باید پول را رها می‌کرد یا دسترسی را. حالا
 * ردیف می‌ماند و فقط دیدن قطع می‌شود.
 *
 * ⚠️ همهٔ ردیف‌های آن فرد روی این پروژه با هم عوض می‌شوند: عضوِ دو-نقشه دو
 * ردیف دارد و قطع‌کردنِ یکی، دسترسی را از راهِ دیگری باز می‌گذاشت.
 */
export async function setProjectAccess(
  actor: Actor,
  projectId: number,
  userId: number,
  blocked: boolean,
) {
  await getProject(actor, projectId); // گاردِ scope
  await assertCanManageProject(actor, projectId);

  /*
   * ⚠️ یک تراکنش (ممیزیِ ۲۰۲۶-۱۲): قطعِ دسترسی و تحویلِ کارهای بازِ آن فرد با هم؛ پیش از این خطای
   * وسطِ تحویل، دسترسی را قطع و نیمی از تسک‌ها را بی‌صاحب می‌گذاشت.
   */
  const { memberResult, clientResult, handover } = await db.transaction(async (tx) => {
    const [memberResult, clientResult] = await Promise.all([
      tx.update(projectMembers)
        .set({ accessBlocked: blocked, updatedAt: new Date() })
        .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)))
        .returning({ id: projectMembers.id }),
      tx.update(projectClients)
        .set({ accessBlocked: blocked, updatedAt: new Date() })
        .where(and(eq(projectClients.projectId, projectId), eq(projectClients.userId, userId)))
        .returning({ id: projectClients.id }),
    ]);

    if (memberResult.length + clientResult.length === 0) throw new NotFoundError();

    /**
     * ⚠️ کارِ نیمه‌تمامِ کسی که دسترسی‌اش قطع شد نباید بی‌صاحب بماند: اگر
     * دقیقاً یک هم‌نقشِ دیگر هست، به او منتقل می‌شود؛ وگرنه به همان نقش
     * برمی‌گردد تا هر که می‌تواند برش دارد. تسکِ تمام‌شده دست نمی‌خورد —
     * تاریخ است (`handoverPlan`).
     */
    let handover: ReturnType<typeof handoverPlan> | null = null;
    if (blocked && memberResult.length > 0) {
      const [openRows, holders] = await Promise.all([
        repo.openTasksWithRoles(projectId),
        repo.roleHoldersFor([projectId]),
      ]);
      const mine = openRows.filter((r) => r.assignedTo === userId);
      if (mine.length > 0) {
        const rolesOfTask = new Map<number, number[]>();
        for (const r of openRows) {
          if (r.roleTagId === null) continue;
          rolesOfTask.set(r.taskId, [...(rolesOfTask.get(r.taskId) ?? []), r.roleTagId]);
        }
        const holdersByRole = new Map<number, number[]>();
        const leavingRoles: number[] = [];
        for (const h of holders) {
          if (h.roleTagId === null) continue;
          if (h.userId === userId) leavingRoles.push(h.roleTagId);
          holdersByRole.set(h.roleTagId, [...(holdersByRole.get(h.roleTagId) ?? []), h.userId]);
        }

        const plan = handoverPlan(
          [...new Set(mine.map((r) => r.taskId))].map((taskId) => ({
            taskId, roleTagIds: rolesOfTask.get(taskId) ?? [],
          })),
          { userId, roleTagIds: leavingRoles },
          holdersByRole,
        );

        for (const step of plan) {
          await tx.update(tasks)
            .set({ assignedTo: step.toUserId, updatedAt: new Date() })
            .where(eq(tasks.id, step.taskId));
          // تسکی که به نقش برمی‌گردد، ادعایش هم آزاد می‌شود.
          await tx.update(taskRoles)
            .set({ claimedBy: step.toUserId, updatedAt: new Date() })
            .where(and(eq(taskRoles.taskId, step.taskId), eq(taskRoles.claimedBy, userId)));
        }
        handover = plan;
      }
    }
    return { memberResult, clientResult, handover };
  });
  const touched = memberResult.length + clientResult.length;
  if (handover) await audit(actor, 'task.handover', projectId, { from: userId }, { plan: handover });

  await audit(
    actor,
    blocked ? 'project.access.block' : 'project.access.unblock',
    projectId,
    null,
    { userId },
  );
  if (blocked) await notifyOwnersOfTeamChange(actor, projectId, [userId], 'blocked');
  // قطع ← بیرون از گروهِ تلگرام؛ وصلِ دوبارهٔ عضو (نه کارفرما) ← دعوتِ دوباره.
  syncTelegramGroup(projectId, blocked ? { remove: [userId] } : memberResult.length > 0 ? { invite: [userId] } : {});
  return touched;
}

export interface DeleteInput {
  mode?: 'full' | 'detach';
  confirmTitle?: string;
}

/**
 * حذفِ پروژه — R-PROJ-01/03/04.
 * تصمیم در دامنه گرفته می‌شود؛ اینجا فقط اجرا می‌شود.
 */
export async function deleteProject(actor: Actor, projectId: number, input: DeleteInput) {
  // ⚠️ فقط مالک — پورتِ `manage_options` روی بخشِ حذف؛ مدیرِ پروژه‌ها هم نه.
  assertOwner(actor);
  const project = await getProject(actor, projectId);

  // ⚠️ ماندهٔ باز از خودِ داده — نه از فراخوان. با مقدارِ هاردکدِ false، قفل هرگز نمی‌افتاد.
  const impact: ProjectImpact = await repo.projectImpact(projectId, await repo.openBalances(projectId));
  const plan = planDelete(impact, {
    mode: input.mode,
    confirmTitle: input.confirmTitle,
    actualTitle: project.title,
  });

  const orphanFileIds: number[] = [];
  await db.transaction(async (tx) => {
    // فایلِ فیزیکیِ پیوست‌ها هم می‌رود (`Attachments::delete`) — وگرنه در باکت یتیم می‌ماند.
    // ⚠️ **پیش از** پاک‌کردنِ تسک و کامنت: ردیفِ رسانهٔ آن‌ها با حذفِ مادر (cascade) می‌رود
    // و شناسهٔ فایلش را هم می‌برد (همان تلهٔ سبک‌سازی).
    orphanFileIds.push(...(await tx.select({ fileId: attachments.fileId }).from(attachments)
      .where(eq(attachments.projectId, projectId))).map((a) => a.fileId).filter((id): id is number => id !== null));

    // ردیف‌های سبک همیشه می‌روند — فایل، تسک، کامنت، QA، پیشنهاد، اعضا، کارفرمایان.
    const taskIds = await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.projectId, projectId));
    if (taskIds.length > 0) {
      await tx.delete(taskRoles).where(inArray(taskRoles.taskId, taskIds.map((t) => t.id)));
    }
    await tx.delete(tasks).where(eq(tasks.projectId, projectId));
    await tx.delete(comments).where(eq(comments.projectId, projectId));
    await tx.delete(projectQa).where(eq(projectQa.projectId, projectId));
    await tx.delete(attachments).where(eq(attachments.projectId, projectId));
    await tx.delete(tenderBids).where(eq(tenderBids.projectId, projectId));
    await tx.delete(timelogs).where(eq(timelogs.projectId, projectId));
    /*
     * ⚠️ جلسه‌ها، بازبینی‌ها و نصب‌های کتابخانه هم می‌روند (ممیزیِ ۲۰۲۶-۱۲). حذفِ پروژه نرم است و
     * cascade ِ کلیدِ خارجی اجرا نمی‌شود؛ پیش از این جلسهٔ پروژهٔ حذف‌شده یادآوری می‌فرستاد و در
     * فهرست می‌ماند، و بازبینی/نصب بی‌صاحب می‌ماندند. دعوت‌ها، مخاطبانِ بازبینی و پیوست‌هایشان با
     * cascade ِ همین حذفِ سخت می‌روند. نسخهٔ جداشدهٔ کتابخانه (fork) خودش مورد است و می‌ماند.
     */
    await tx.delete(meetings).where(eq(meetings.projectId, projectId));
    await tx.delete(reviews).where(eq(reviews.projectId, projectId));
    await tx.delete(libraryProjects).where(eq(libraryProjects.projectId, projectId));
    // زیرپروژه‌ها بی‌والد می‌مانند، نه یتیمِ یک ردیفِ حذف‌شده (`purge_subordinate`).
    await tx.update(projects).set({ parentId: null }).where(eq(projects.parentId, projectId));
    await tx.delete(projectMembers).where(eq(projectMembers.projectId, projectId));
    await tx.delete(projectClients).where(eq(projectClients.projectId, projectId));

    // درخواستِ پرداخت آیتمِ گردشِ کار است، نه پول — در هر دو حالت می‌رود.
    await tx.delete(paymentRequests).where(eq(paymentRequests.projectId, projectId));

    /**
     * ⚠️ R-PROJ-03 — سرنوشتِ تراکنش‌ها:
     *  purge  — «حذف کامل»: تراکنش‌ها هم می‌روند و ماندهٔ حساب بازمحاسبه می‌شود.
     *  detach — «جداسازی»: تراکنش‌ها می‌مانند ولی از پروژه جدا می‌شوند.
     */
    if (plan.financial === 'purge') {
      await tx.delete(projectPayments).where(eq(projectPayments.projectId, projectId));
      await tx.delete(ledger).where(eq(ledger.projectId, projectId));
    } else if (plan.financial === 'detach') {
      /**
       * ⚠️ عنوانِ پروژه در **شرحِ** تراکنش نوشته می‌شود پیش از قطعِ پیوند.
       * بدونِ آن، پولِ جداشده بی‌هویت می‌شد و کسی نمی‌فهمید بابتِ چه بوده.
       */
      const tag = `بابت پروژه: ${project.title}`;
      const rows = await tx.select({ id: projectPayments.id, note: projectPayments.note })
        .from(projectPayments).where(eq(projectPayments.projectId, projectId));

      for (const row of rows) {
        const note = row.note.trim();
        const next = note === '' ? tag : (note.includes(tag) ? note : `${note} — ${tag}`);
        await tx.update(projectPayments)
          .set({ note: next, projectId: null })
          .where(eq(projectPayments.id, row.id));
      }

      /**
       * ردیف‌های دفترکل هم همان برچسب را در **شرح** می‌گیرند و بعد پیوندشان قطع
       * می‌شود — پورتِ `detach_financial`. ⚠️ پیش از این فقط پیوند قطع می‌شد و
       * ردیفِ دفتر بی‌هیچ ردی از پروژه می‌ماند. برچسبِ تکراری اضافه نمی‌شود.
       */
      await tx.update(ledger).set({
        description: sql`case
          when trim(${ledger.description}) = '' then ${tag}
          when position(${tag} in ${ledger.description}) > 0 then ${ledger.description}
          else ${ledger.description} || ' — ' || ${tag} end`,
        projectId: null,
      }).where(eq(ledger.projectId, projectId));
    }

    /**
     * ⚠️ اعلان‌های همین پروژه هم می‌روند. بدونِ این، «شما به پروژه اضافه
     * شدید» و «تسکی نیاز به بررسی دارد» در زنگولهٔ کاربر می‌ماندند و
     * دکمهٔ «مشاهده»‌شان به ۴۰۴ می‌خورد — پروژه دیگر نبود. همان کاری که
     * حذفِ رشتهٔ پیام می‌کند.
     */
    await tx.delete(notifications).where(or(
      eq(notifications.url, `/projects/${projectId}`),
      like(notifications.url, `/projects/${projectId}?%`),
    ));

    // گروهِ گفتگوی پروژه با همهٔ پیام‌هایش — حذفِ نرم cascade ِ کلیدِ خارجی را اجرا نمی‌کند.
    await deleteProjectGroupsTx(tx, projectId);

    // حذفِ نرم — سوابق برای ممیزی می‌مانند (G6).
    await tx.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, projectId));
  });

  await removeFiles(orphanFileIds);
  await audit(actor, `project.delete.${plan.financial}`, projectId, project, null);
  return plan;
}

/**
 * جزئیاتِ پروژه — پروژه، اعضا و تسک‌ها با یک گاردِ واحد.
 *
 * ⚠️ R-RBAC-12 — تسکِ خصوصی **قبل از رسیدن به UI** فیلتر می‌شود، نه در قالب.
 * وگرنه شمارنده‌ها و وضعیت‌ها اطلاعات لو می‌دهند (نشتیِ واقعیِ نسخهٔ قبلی).
 */
export async function getProjectDetail(actor: Actor, projectId: number) {
  const project = await getProject(actor, projectId); // گاردِ دسترسی + scope

  const [members, allTasks, clientRows] = await Promise.all([
    repo.listMembers(projectId),
    repo.listTasks(projectId),
    // کارفرمایان به ترتیبِ انتساب — اولی «کارفرمای اصلی» است.
    db.select({ userId: projectClients.userId, name: users.name })
      .from(projectClients)
      .innerJoin(users, eq(users.id, projectClients.userId))
      .where(eq(projectClients.projectId, projectId))
      .orderBy(asc(projectClients.id)),
  ]);

  // R-PROJ-14 با مدیریتِ پروژه‌محور: مدیرِ پروژه/دفتر تسکِ خصوصیِ پروژهٔ خودش را می‌بیند.
  const canManage = await canManageProject(actor, projectId);
  // ⚠️ تسکِ «پنهان از کارفرما» (۱.۱۱۶.۰) برای کسی که فقط کارفرمای این پروژه است.
  const clientOnly = await isClientOnly(actor, projectId);
  const privateOk = filterVisibleFor(actor, allTasks, canManage, clientOnly);
  const allRoles = await repo.taskRolesFor(privateOk.map((t) => t.id));
  const tr = await getT();

  /**
   * ⚠️ عضوِ ساده فقط **کارِ خودش** را روی تخته می‌بیند (R-TASK-VIS):
   * سپرده‌شده به خودش، تسکِ نقشیِ برنداشته‌ای که می‌تواند بردارد، و آنچه
   * تسکِ خودش به آن وابسته است. کارِ دولوپرِ دیگر نه — کاری از دستش برنمی‌آید
   * و فقط تخته را شلوغ می‌کند. مدیران (کل/پروژه/دفتر) و کارفرما استثنا
   * هستند: آن‌ها باید کلِ پروژه را ببینند.
   */
  const isPlainMember = !canManage
    && !actor.roles.includes('owner')
    && !actor.roles.includes('client')
    && members.some((m) => m.userId === actor.id);
  const visibleTasks = isPlainMember
    ? visibleTasksForMember(privateOk, allRoles, {
      userId: actor.id,
      roleTagIds: members
        .filter((m) => m.userId === actor.id && m.roleTagId !== null)
        .map((m) => m.roleTagId!),
    })
    : privateOk;
  const keptIds = new Set(visibleTasks.map((t) => t.id));
  const roles = allRoles.filter((r) => keptIds.has(r.taskId));

  const rolesByTask = new Map<number, typeof roles>();
  for (const r of roles) {
    const list = rolesByTask.get(r.taskId) ?? [];
    list.push(r);
    rolesByTask.set(r.taskId, list);
  }

  /**
   * ⚠️ ماسکِ نام **اینجا** اعمال می‌شود، نه در UI: کارفرما نباید نامِ اعضا
   * را ببیند و عضو نباید نامِ کارفرما را — `domain/access/viewer-names`.
   * اگر نامِ واقعی به کلاینت می‌رفت و آنجا پنهان می‌شد، در payload ِ همان
   * صفحه می‌ماند و با View Source خوانده می‌شد.
   */
  const viewer = await viewerContext(actor, projectId, canManage, members);
  // نقش‌های خودِ بیننده روی این پروژه — قاعدهٔ «وضعیتِ تسک دستِ کیست» (۲.۳۹.۰).
  const myRoleTagIds = members
    .filter((m) => m.userId === actor.id && m.roleTagId !== null)
    .map((m) => m.roleTagId!);

  /**
   * ⚠️ ماسکِ ردیفِ پروژه همین‌جا، نه در صفحه — MCP و هر مصرف‌کنندهٔ دیگری همین
   * ردیف را می‌گیرد (`domain/projects/project-mask`).
   */
  const audience = await moneyAudience(actor, projectId);
  const relation = await projectRelation(actor.id, projectId);
  const maskedProject = maskProject(project, {
    canSeePrice: canSeeProjectPrice(audience),
    canSeeTenderCaps: actor.roles.includes('owner') || canEditTeamMoney(actor),
    canSeeSiteLinks: canSeeSiteLinks({ clientOnly, urlsClientVisible: project.urlsClientVisible }),
    canSeeTelegramInvite: canManage || (relation.isMember && !relation.accessBlocked),
    canSeeAdminFields: canManageSection(actor, 'projects'),
  });

  return {
    project: maskedProject,
    members: members.map((m) => ({
      ...m,
      // ⚠️ مبلغِ دیگران در payload ِ صفحه نمی‌ماند (View Source)؛ مبلغِ خودِ بیننده می‌ماند.
      ...(canEditTeamMoney(actor) || m.userId === actor.id ? {} : { agreedAmount: '0', unitRate: '0' }),
      userName: m.userName === null ? null : nameForViewer(m.userId, m.userName, viewer),
    })),
    tasks: visibleTasks.map((t) => ({
      ...t,
      /**
       * ⚠️ کارفرما شمارهٔ تسک نمی‌بیند (۲.۱۶.۰): از فاصلهٔ شماره‌ها (۱۲، ۱۴)
       * وجودِ تسکِ پنهان از او لو می‌رفت. اینجا، نه در UI — payload ِ صفحه.
       */
      number: clientOnly ? null : t.number,
      /** انتخابگرِ وضعیت فقط برای صاحبِ کار یا مدیر (۲.۳۹.۰) — سرور هم همین را می‌سنجد. */
      canSetStatus: canSetTaskStatus({
        userId: actor.id,
        managesProject: canManage,
        assignedTo: t.assignedTo,
        createdBy: t.createdBy,
        roles: allRoles.filter((r) => r.taskId === t.id),
        userRoleTagIds: myRoleTagIds,
      }),
      /**
       * ⚠️ «منتظرِ …» — تسکی که وابستگی‌اش هنوز تمام نشده. بدونِ این نشان،
       * کارتِ «در نوبت» می‌گفت کاری نکن ولی نمی‌گفت **منتظرِ چه**.
       */
      blockedBy: (() => {
        if (!t.dependsOn) return null;
        const dep = allTasks.find((x) => x.id === t.dependsOn);
        if (!dep) return null;
        const done = dep.statusIsClosed === true || dep.statusGroup === 'complete';
        if (done) return null;
        // ⚠️ عنوانِ پیش‌نیازی که بیننده نمی‌بیند (خصوصی یا پنهان از کارفرما) لو نمی‌رود.
        return privateOk.some((x) => x.id === dep.id) ? dep.title : tr('یک تسکِ دیگر');
      })(),
      assigneeName: t.assigneeName === null || t.assignedTo === null
        ? t.assigneeName
        : nameForViewer(t.assignedTo, t.assigneeName, viewer),
      // ⚠️ نامِ صاحبِ نقش هم ماسک می‌شود — کارفرما نامِ واقعیِ عضوی که نقش را
      // ادعا کرده می‌دید، در حالی که نامِ همان عضو در جدولِ اعضا ماسک بود.
      roles: (rolesByTask.get(t.id) ?? []).map((r) => ({
        ...r,
        claimedByName: r.claimedBy === null || r.claimedByName === null
          ? r.claimedByName
          : nameForViewer(r.claimedBy, r.claimedByName, viewer),
      })),
    })),
    // ⚠️ نامِ کارفرما هم ماسک می‌شود: عضوِ خالص «کارفرما» می‌بیند، نه نام.
    clients: clientRows.map((c) => ({ userId: c.userId, name: nameForViewer(c.userId, c.name, viewer) })),
    canManage,
    viewer,
  };
}

/**
 * فهرستِ فایل‌های پروژه با نامِ بارگذارندهٔ ماسک‌شده — برای `files/service`.
 * ⚠️ همان `nameForViewer` ِ کامنت‌ها؛ گاردِ دسترسی با فراخواننده است.
 */
export async function maskedProjectAttachments(actor: Actor, projectId: number) {
  const [rows, members, canManage] = await Promise.all([
    repo.listAttachments(projectId),
    repo.listMembers(projectId),
    canManageProject(actor, projectId),
  ]);
  const viewer = await viewerContext(actor, projectId, canManage, members);
  return rows.map((f) => ({
    ...f,
    uploaderName: f.uploaderId === null || f.uploaderName === null
      ? f.uploaderName
      : nameForViewer(f.uploaderId, f.uploaderName, viewer),
  }));
}

/**
 * زمینهٔ ماسکِ نام برای این بیننده روی این پروژه.
 *
 * ⚠️ `roleByUser` از همان `members` ِ خوانده‌شده ساخته می‌شود تا کوئریِ
 * اضافه‌ای نخورد؛ فقط فهرستِ کارفرمایان جداگانه لازم است.
 */
export async function viewerContext(
  actor: Actor,
  projectId: number,
  canManage: boolean,
  members: Array<{ userId: number; roleName: string | null }>,
): Promise<ViewerContext> {
  const [relation, clientIds, assistantIds] = await Promise.all([
    projectRelation(actor.id, projectId),
    repo.listClientIds(projectId),
    // همکارِ ادمین — نامش برای عضو/کارفرما «دستیارِ مدیر» می‌شود.
    repo.assistantUserIds(),
  ]);
  // برچسب‌های ماسک به زبانِ بیننده — نامِ نقش از tagName() از قبل ترجمه‌شده است.
  const t = await getT();
  const labels = {
    member: t(FALLBACK_MEMBER_LABEL),
    client: t(CLIENT_LABEL),
    assistant: t(ASSISTANT_LABEL),
  };
  const roleByUser = new Map<number, string>();
  for (const m of members) {
    if (!roleByUser.has(m.userId)) {
      roleByUser.set(m.userId, m.roleName ?? labels.member);
    }
  }
  return {
    managesProject: canManage,
    viewerIsClient: relation.isClient,
    viewerIsMember: relation.isMember,
    roleByUser,
    clientIds: new Set(clientIds),
    assistantIds: new Set(assistantIds),
    viewerId: actor.id,
    labels,
  };
}

export interface CreateProjectData {
  title: string;
  description: string;
  regDate: string | null;
  deadline: string | null;
  statusTagId: number | null;
  price: string;
  currencyId: number | null;
  officeId: number | null;
  parentId: number | null;
  isUnitBased: boolean;
  /** پروژهٔ تعدادی: مبلغِ هر ردیف را مسئول بزند (۲.۲۰.۰) — نیامده = نگه‌داشتنِ مقدارِ قبلی. */
  unitManualAmount?: boolean;
  isTender: boolean;
  /** ردیف‌های جدولِ نقش/سقفِ مناقصه. */
  tenderRoles?: TenderRoleRow[];
  scope: 'company' | 'private';
  /** لینک‌های سایتِ پروژه (۲.۱۹.۰) — خالی = ثبت نشده؛ از فرم نرمال‌شده می‌آید. */
  liveUrl?: string;
  testUrl?: string;
  urlsClientVisible?: boolean;
}

/**
 * ذخیرهٔ جدولِ نقش‌های مناقصه + اعلامِ نقش‌های تازه.
 *
 * ⚠️ قاعده در `planTenderRoles` است: تیک بدونِ نقش مناقصه نیست، و اعلان
 * فقط برای نقش‌هایی می‌رود که تازه اضافه شده‌اند.
 */
async function saveTenderRoles(
  actor: Actor,
  projectId: number,
  input: { checked: boolean; rows: TenderRoleRow[]; previouslyAnnounced: number[] },
): Promise<boolean> {
  const plan = await writeTenderRoles(db, projectId, input);
  await announceTender(actor, projectId, plan);
  return plan.isTender;
}

/** نوشتنِ نقش‌های مناقصه — بی‌اعلان، تا درونِ تراکنش هم صدا زده شود. */
async function writeTenderRoles(
  exec: Pick<typeof db, 'update'>,
  projectId: number,
  input: { checked: boolean; rows: TenderRoleRow[]; previouslyAnnounced: number[] },
) {
  const plan = planTenderRoles(input);
  await exec.update(projects).set({
    isTender: plan.isTender,
    tenderRoles: plan.isTender ? plan.roles : null,
    tenderAnnounced: plan.announced.length > 0 ? plan.announced : null,
    updatedAt: new Date(),
  }).where(eq(projects.id, projectId));
  return plan;
}

/** خبرِ نقش‌های تازه‌اعلام‌شدهٔ مناقصه — پس از نوشتن (و پس از commit ِ تراکنش). */
async function announceTender(actor: Actor, projectId: number, plan: ReturnType<typeof planTenderRoles>) {
  if (plan.newlyAnnounced.length > 0) {
    // فقط دارندگانِ نقش‌های تازه خبر می‌شوند — **یک پیام به‌ازای هر نقش** با نامِ
    // همان نقش (پورتِ `tender_new()`): کسی که دو نقشِ بازشده دارد دو خبرِ روشن می‌گیرد.
    const [holders, project, roleNames] = await Promise.all([
      db.selectDistinct({ userId: tagRelations.objectId, tagId: tagRelations.tagId })
        .from(tagRelations)
        .where(and(
          eq(tagRelations.objectType, 'user'),
          inArray(tagRelations.tagId, plan.newlyAnnounced),
        )),
      db.select({ title: projects.title }).from(projects).where(eq(projects.id, projectId)),
      roleNamesOf(plan.newlyAnnounced),
    ]);
    for (const tagId of plan.newlyAnnounced) {
      const userIds = holders.filter((h) => h.tagId === tagId).map((h) => h.userId);
      if (userIds.length === 0) continue;
      await notify(userIds, {
        type: 'tender_opened',
        title: 'مناقصهٔ باز برای نقشِ شما: {role}',
        body: 'نقشِ «{role}» در پروژهٔ «{project}» به مناقصه گذاشته شد.',
        params: { role: roleNames.get(tagId) ?? '', project: project[0]?.title ?? '' },
        url: `/projects/${projectId}`,
      });
    }
    await audit(actor, 'tender.announce', projectId, null, plan.newlyAnnounced);
  }
}

/**
 * ساختِ پروژه.
 *
 * ⚠️ گاردها:
 *  - مجوزِ مدیریتِ پروژه (R-RBAC-05 لایهٔ سوم)
 *  - scope خصوصی فقط برای کسی که گرنتش را دارد — وگرنه کاربر می‌توانست
 *    پروژه‌ای بسازد که خودش هم نبیندش
 *  - R-PROJ-20: والد باید معتبر و خودش زیرپروژه نباشد
 */
/** پورتِ `Projects::currency_id()`: پروژهٔ بی‌ارز ارزِ پیش‌فرضِ شرکت را می‌گیرد، نه null. */
async function currencyOrDefault(currencyId: number | null): Promise<number | null> {
  if (currencyId !== null) return currencyId;
  const rows = await db.select({ id: currencies.id }).from(currencies).where(eq(currencies.isDefault, true)).limit(1);
  return rows[0]?.id ?? null;
}

/**
 * دامنهٔ ساختِ پروژهٔ بازیگر — مجوزِ سراسری، یا دفاترِ تحتِ مدیریتش.
 * (برای مدیرِ سراسری دفاتر خوانده نمی‌شوند؛ لازمش ندارد.)
 */
async function createAuthority(actor: Actor) {
  const hasGlobalManage = canManageSection(actor, 'projects');
  const managedOfficeIds = hasGlobalManage ? [] : await repo.managedOfficeIds(actor.id);
  return { hasGlobalManage, managedOfficeIds };
}

/** دکمهٔ «افزودنِ پروژه» دیده شود؟ — مدیرِ سراسری یا مدیرِ دفتر. */
export async function canCreateProjects(actor: Actor): Promise<boolean> {
  return mayCreateProjects(await createAuthority(actor));
}

/** دفترِ پروژه برای مدیرِ دفتر اجباری است و باید از دفاترِ خودش باشد. */
export class OfficeRequiredError extends Error {
  constructor() {
    super('project office must be one of the offices the actor manages');
    this.name = 'OfficeRequiredError';
  }
}

export async function createProject(actor: Actor, input: CreateProjectData): Promise<number> {
  /**
   * ⚠️ دو راه (`canCreateProject`): مجوزِ سراسری، یا مدیرِ دفتر با دفتری که
   * خودش اداره می‌کند — پورتِ `handle_create_project`. کسی که هیچ‌کدام نیست
   * Forbidden می‌گیرد؛ مدیرِ دفتری که دفترِ دیگر (یا هیچ دفتری) فرستاده،
   * خطای دفتر — تا فرم بگوید کدام فیلد مشکل دارد.
   */
  const authority = await createAuthority(actor);
  if (!mayCreateProjects(authority)) throw new ForbiddenError('projects.manage');
  if (!canCreateProject({ ...authority, officeId: input.officeId })) throw new OfficeRequiredError();

  if (input.scope === 'private' && !canSeeScope(actor, 'private')) {
    throw new ForbiddenError('scope.private');
  }

  if (input.parentId !== null) {
    const parent = await repo.getProject(input.parentId);
    // والدِ ناموجود، خارج از scope، یا خودش زیرپروژه → رد.
    if (!parent || !canSeeScope(actor, parent.scope as 'company' | 'private') || parent.parentId !== null) {
      throw new NotFoundError();
    }
    // ⚠️ مدیرِ دفتر فقط زیرِ پروژه‌های دفاترِ خودش — همان فهرستی که فرمش نشان می‌دهد.
    if (!authority.hasGlobalManage
      && (parent.officeId === null || !authority.managedOfficeIds.includes(parent.officeId))) {
      throw new NotFoundError();
    }
  }

  /**
   * ⚠️ پول — قیمت، ارز و مناقصه (سقف‌ها پول‌اند) — فقط با مجوزِ سراسری؛ همان
   * قاعدهٔ `updateProject`. فرمِ مدیرِ دفتر این فیلدها را ندارد و درخواستِ
   * دستی هم این‌جا بی‌اثر می‌شود: پروژه بی‌قیمت و با ارزِ پیش‌فرض ساخته می‌شود.
   */
  const moneyOk = authority.hasGlobalManage || canManageSection(actor, 'finance');

  // وضعیتِ پیش‌فرض — مناقصه «احتمالِ عقد قرارداد»، وگرنه «شروع نشده» (`default_status_id`).
  // پیش از این پروژهٔ بی‌وضعیت در هیچ تبِ پایپ‌لاین نبود و مناقصه بسته حساب می‌شد.
  const statusTagId = input.statusTagId ?? defaultProjectStatusId(await repo.statusTags(), moneyOk && input.isTender);
  await assertProjectStatusTag(statusTagId);
  /*
   * ⚠️ یک تراکنش (ممیزیِ ۲۰۲۶-۱۲): پروژه + کدِ کوتاه + نقش‌های مناقصه. پیش از این اگر گامِ دوم یا سوم
   * خطا می‌داد، پروژهٔ نیمه‌کاره (بی‌کد یا مناقصهٔ بی‌نقش) می‌ماند. اعلانِ مناقصه بعد از commit.
   */
  const { assignDefaultProjectCode } = await import('@/server/projects/task-numbers');
  const currencyId = await currencyOrDefault(moneyOk ? input.currencyId : null);
  const { id, tender } = await db.transaction(async (tx) => {
    const rows = await tx.insert(projects).values({
      title: input.title,
      description: input.description,
      regDate: input.regDate,
      deadline: input.deadline,
      statusTagId,
      price: moneyOk ? input.price : '0',
      currencyId,
      officeId: input.officeId,
      parentId: input.parentId,
      isUnitBased: input.isUnitBased,
      // از ۲.۵۱.۰ پروژهٔ قراردادی هم ممکن است عضوِ تعدادی داشته باشد.
      unitManualAmount: input.unitManualAmount ?? false,
      // ⚠️ پرچمِ نهایی را `saveTenderRoles` تعیین می‌کند (تیک بدونِ نقش، مناقصه نیست).
      isTender: false,
      scope: input.scope,
      liveUrl: input.liveUrl ?? '',
      testUrl: input.testUrl ?? '',
      urlsClientVisible: input.urlsClientVisible ?? false,
    }).returning({ id: projects.id });

    const newId = rows[0]!.id;
    // کدِ کوتاهِ پروژه (۲.۱۶.۰) — پیشنهاد از عنوان؛ مدیر در تبِ مدیریت عوضش می‌کند.
    await assignDefaultProjectCode(newId, input.title, tx);

    const plan = moneyOk
      ? await writeTenderRoles(tx, newId, {
        checked: input.isTender,
        rows: input.tenderRoles ?? [],
        previouslyAnnounced: [],
      })
      : null;
    return { id: newId, tender: plan };
  });

  if (tender) await announceTender(actor, id, tender);
  await audit(actor, 'project.create', id, null, input);
  return id;
}

/**
 * گزینه‌های فرم — وضعیت، ارز، دفتر، پروژهٔ والد.
 * با `excludeId` (حالتِ ویرایش) خودِ پروژه و فرزندانش از فهرستِ والد حذف می‌شوند.
 */
/**
 * ⚠️ بدونِ `projectId` فرمِ **ساخت** است و مجوزِ سراسری می‌خواهد (پروژه‌ای
 * نیست که کسی مدیرش باشد)؛ با `projectId` فرمِ ویرایش است و گاردِ پروژه‌ای
 * کافی است — همان قاعدهٔ `getMembersForm` و `getQaForm`.
 */
export async function getProjectFormOptions(actor: Actor, excludeId?: number) {
  /**
   * ⚠️ فرمِ ساخت برای مدیرِ دفتر هم باز است، ولی فقط با دفاترِ خودش در فهرستِ
   * دفتر و والد (`createAuthority`) — همان دامنه‌ای که سرویسِ ساخت می‌پذیرد.
   */
  const authority = await createAuthority(actor);
  if (excludeId === undefined) {
    if (!mayCreateProjects(authority)) throw new ForbiddenError('projects.manage');
  } else {
    await assertCanManageProject(actor, excludeId);
  }
  const scopedOffices = excludeId === undefined && !authority.hasGlobalManage
    ? authority.managedOfficeIds
    : undefined;
  const [
    statuses, currencyRows, officeRows, parents, roleTagRows,
    people, clientPeople, priorities, qaRows, memberRoles,
  ] = await Promise.all([
    repo.statusTags(),
    repo.currencyOptions(),
    repo.officeOptions(),
    repo.parentOptions(visibleScopes(actor), excludeId, scopedOffices),
    // تگ‌های نقشِ عضو — جدولِ نقشِ مناقصه از همین‌ها پر می‌شود.
    db.select({ id: tags.id, label: tagName(await currentLocale()) })
      .from(tags).where(eq(tags.type, 'member_role')).orderBy(tags.sortOrder, tags.id),
    // بخش‌های اولیهٔ فرمِ ساخت — اعضا، کارفرمایان، اولویت‌ها، کتابخانهٔ QA.
    repo.memberCandidates(),
    repo.clientCandidates(),
    repo.taskPriorityTags(),
    repo.qaLibrary(),
    repo.memberRoleMap(),
  ]);
  return {
    statuses,
    currencies: currencyRows,
    offices: scopedOffices ? officeRows.filter((o) => scopedOffices.includes(o.id)) : officeRows,
    /**
     * ⚠️ مدیرِ دفتر بی‌مجوزِ سراسری: دفتر اجباری است و بخشِ پول (قیمت، ارز،
     * مناقصه) پنهان — سرویس هم همین را اعمال می‌کند؛ این فقط برای فرم است.
     */
    officeRequired: scopedOffices !== undefined,
    canSetMoney: authority.hasGlobalManage || canManageSection(actor, 'finance'),
    parents,
    roleTags: roleTagRows,
    canUsePrivate: canSeeScope(actor, 'private'),
    people,
    clientPeople,
    priorities,
    hasQaLibrary: qaRows.length > 0,
    // پیش‌نمایشِ فرم — فقط عنوان و نقش و نوع؛ توضیحِ «چه‌طور بررسی شود» لازم نیست.
    qaItems: qaRows.map(({ id, title, roleTagId, isTask }) => ({ id, title, roleTagId, isTask })),
    /** نقش‌های هر عضو — فرم فقط همان‌ها را پیشنهاد می‌دهد. */
    memberRoles,
    /**
     * «مدیر پروژه» برای هر عضو (۲.۴۲.۰). سازندهٔ پروژه مدیرِ سراسری یا مدیرِ دفتر
     * است، پس می‌تواند تعیینش کند؛ `setMembers` باز هم روی همان پروژه می‌سنجد.
     */
    pmRoleIds: await repo.pmRoleTagIds(),
    canAssignPm: authority.hasGlobalManage || (await managedOfficeProjectIds(actor.id)).length > 0
      || scopedOffices !== undefined,
  };
}

/** دادهٔ فرمِ اعضا — ردیف‌های موجود + گزینه‌ها. */
export async function getMembersForm(actor: Actor, projectId: number) {
  const project = await getProject(actor, projectId); // گاردِ scope
  await assertCanManageProject(actor, projectId);

  const [rows, team, roles, currencyRows, owed, roleMap] = await Promise.all([
    repo.listMembers(projectId),
    repo.memberCandidates(),
    repo.memberRoleTags(),
    repo.currencyOptions(),
    repo.owedUserIds(projectId),
    // نقش‌های هر نفر — فهرستِ نقشِ هر ردیف به نقش‌های همان نفر محدود می‌شود.
    repo.memberRoleMap(),
  ]);

  // R-PROJ-11 — عضوِ غیرفعال در فهرستِ انتخاب نیست، ولی ردیفِ موجودش دیده می‌شود.
  const inactiveOnList = rows.filter((r) => !team.some((t) => t.id === r.userId));
  // مبلغِ اعضا فقط برای مدیرِ سراسری و مالی — نه در UI، در **داده**.
  const money = canEditTeamMoney(actor);

  return {
    isUnitBased: project.isUnitBased,
    /** ارزِ پروژه — پیش‌فرضِ ردیفِ تازه، همان قاعدهٔ افزودنِ سریع از کارت. */
    projectCurrencyId: project.currencyId,
    members: rows.map((r) => ({
      userId: r.userId,
      userName: r.userName,
      roleTagId: r.roleTagId,
      agreedAmount: money ? r.agreedAmount : '0',
      unitRate: money ? r.unitRate : '0',
      currencyId: money ? r.currencyId : null,
      /** نوعِ دستمزد (۲.۵۱.۰) — خالی = مثلِ پروژه. */
      payType: r.payType,
      /** عضوِ سابق — ردیفش می‌ماند ولی دوباره انتخاب‌شدنی نیست. */
      isFormer: inactiveOnList.some((i) => i.userId === r.userId),
      /** هنوز طلب دارد — حذفِ دسته‌جمعی رویش اثر ندارد (R-PROJ-23). */
      isOwed: owed.has(r.userId),
    })),
    team,
    roles,
    /** `userId → نقش‌هایش` — همان محدودیتِ افزودنِ سریع و فرمِ ساخت (D#90). */
    memberRoles: roleMap,
    /** «مدیر پروژه» برای همه قابلِ انتخاب است، ولی فقط با این اختیار (۲.۴۲.۰). */
    pmRoleIds: await repo.pmRoleTagIds(),
    canAssignPm: await canAssignProjectManager(actor, projectId),
    /** ستون‌های مبلغ و ارز — فقط مدیرِ سراسری و مالی. */
    canEditMoney: money,
    currencies: currencyRows,
  };
}

/**
 * ویرایشِ پروژه — همان فیلدهای ساخت.
 *
 * ⚠️ گاردِ والد اینجا سخت‌گیرانه‌تر از ساخت است: پروژه‌ای که خودش زیرپروژه
 * دارد نمی‌تواند فرزند شود (R-PROJ-20، شرطِ چهارم).
 */
export async function updateProject(actor: Actor, id: number, input: CreateProjectData): Promise<void> {
  await assertCanManageProject(actor, id);
  const before = await getProject(actor, id); // گاردِ scope + «یافت نشد»

  if (input.scope === 'private' && !canSeeScope(actor, 'private')) {
    throw new ForbiddenError('scope.private');
  }

  let parentId: number | null = null;
  if (input.parentId !== null) {
    const [parent, childCount] = await Promise.all([
      repo.getProject(input.parentId),
      repo.childCount(id),
    ]);
    if (!parent || !canSeeScope(actor, parent.scope as 'company' | 'private')) {
      throw new NotFoundError();
    }
    if (!canSetParent(id, input.parentId, parent.parentId, childCount > 0)) {
      throw new InvalidParentError();
    }
    parentId = input.parentId;
  }

  /**
   * ⚠️ پولِ پروژه — قیمت، ارز و سقف‌های مناقصه — فقط برای مالک و مدیرِ
   * **سراسریِ** پروژه‌ها یا مالی (`domain/access/project-money`). مدیرِ پروژه
   * یا دفتر کار را می‌گرداند، نه قرارداد را: فرمش این فیلدها را ندارد و
   * اینجا هم مقدارِ قبلی می‌ماند، وگرنه درخواستِ دستی قیمت را عوض می‌کرد.
   */
  const moneyOk = canManageSection(actor, 'projects') || canManageSection(actor, 'finance');

  /**
   * ⚠️ جابه‌جاییِ دفتر بی‌مجوزِ سراسری فقط به دفتری که خودش اداره می‌کند —
   * وگرنه مدیرِ دفتر (یا مدیرِ پروژه) پروژه را به شعبهٔ دیگری می‌برد، یا
   * بی‌دفتر می‌کرد، و بیرون از دامنهٔ مدیریتِ خودش می‌انداخت.
   */
  if (input.officeId !== before.officeId) {
    const authority = await createAuthority(actor);
    if (!canCreateProject({ ...authority, officeId: input.officeId })) throw new OfficeRequiredError();
  }
  // همان گاردِ `setProjectStatus` — فقط وقتی وضعیت عوض شده (وضعیتِ قبلی هرچه بود می‌ماند).
  if (input.statusTagId !== before.statusTagId) await assertProjectStatusTag(input.statusTagId);

  await db.update(projects).set({
    title: input.title,
    description: input.description,
    regDate: input.regDate,
    deadline: input.deadline,
    statusTagId: input.statusTagId,
    // ⚠️ پروژهٔ دوره‌ای (۳.۲۱.۰): قیمت مشتق است (`server/projects/billing`) و از فرم عوض نمی‌شود.
    price: moneyOk && before.billingMode !== 'recurring' ? input.price : before.price,
    currencyId: moneyOk ? await currencyOrDefault(input.currencyId) : before.currencyId,
    officeId: input.officeId,
    parentId,
    isUnitBased: input.isUnitBased,
    // فراخوانِ بی‌فیلد مقدارِ قبلی را نگه می‌دارد. از ۲.۵۱.۰ به تعدادی‌بودنِ پروژه
    // بسته نیست: پروژهٔ قراردادی هم ممکن است عضوِ تعدادی داشته باشد.
    unitManualAmount: input.unitManualAmount ?? before.unitManualAmount,
    scope: input.scope,
    // ⚠️ فیلدی که اصلاً نیامده (فراخوانِ قدیمی: API، ایمپورت) مقدارِ قبلی را نگه می‌دارد.
    liveUrl: input.liveUrl ?? before.liveUrl,
    testUrl: input.testUrl ?? before.testUrl,
    urlsClientVisible: input.urlsClientVisible ?? before.urlsClientVisible,
    updatedAt: new Date(),
  }).where(eq(projects.id, id));

  // پرچمِ مناقصه و اعلانِ نقش‌های تازه اینجا تعیین می‌شوند (سقف‌ها پول‌اند — همان قاعده).
  if (moneyOk) {
    await saveTenderRoles(actor, id, {
      checked: input.isTender,
      rows: input.tenderRoles ?? [],
      previouslyAnnounced: before.tenderAnnounced ?? [],
    });
  }

  await audit(actor, 'project.update', id, before, input);
}

/**
 * وضعیتِ پروژه باید واقعاً تگِ `project_status` باشد؛ `null` (بی‌وضعیت) مجاز است.
 * ⚠️ یک گاردِ مشترک برای ساخت، ویرایش و تغییرِ وضعیت از کارت (ممیزیِ ۲۰۲۶-۱۲) — پیش از این فقط
 * مسیرِ کارت می‌سنجید و فرمِ ساخت/ویرایش هر شناسهٔ تگی (مثلاً یک نقشِ عضو) را می‌پذیرفت.
 */
async function assertProjectStatusTag(statusTagId: number | null): Promise<void> {
  if (statusTagId === null) return;
  const tag = await repo.getTag(statusTagId);
  if (!tag || tag.type !== 'project_status') throw new NotFoundError();
}

/**
 * تغییرِ وضعیت از خودِ کارت.
 *
 * ⚠️ تگ باید واقعاً از نوعِ `project_status` باشد. بدونِ این گارد، هر شناسهٔ
 * تگی (مثلاً یک نقشِ عضو) در فیلدِ وضعیت می‌نشست و کارت بی‌معنا می‌شد.
 * `null` یعنی «بدونِ وضعیت» و مجاز است.
 */
export async function setProjectStatus(actor: Actor, projectId: number, statusTagId: number | null) {
  const before = await getProject(actor, projectId); // گاردِ scope
  await assertCanManageProject(actor, projectId);
  await assertProjectStatusTag(statusTagId);

  await db.update(projects)
    .set({ statusTagId, updatedAt: new Date() })
    .where(eq(projects.id, projectId));

  await audit(actor, 'project.status', projectId, before.statusTagId, statusTagId);
}

/** افزودنِ سریعِ عضو از کارت — قاعده‌هایش در `planAddMember` (R-PROJ-24). */
export async function addProjectMember(
  actor: Actor,
  projectId: number,
  input: {
    userId: number; roleTagId: number | null; agreedAmount: string; unitRate?: string | null; currencyId?: number | null;
    /** نوعِ دستمزد (۲.۵۱.۰) — نیامده = مثلِ پروژه. */
    payType?: PayType | null;
  },
) {
  const project = await getProject(actor, projectId); // گاردِ scope
  await assertCanManageProject(actor, projectId);
  await assertMemberRoleTags([input.roleTagId]);
  if (input.roleTagId && (await repo.pmRoleTagIds()).includes(input.roleTagId)
    && !(await canAssignProjectManager(actor, projectId))) {
    throw new ForbiddenError('project.pm_assign');
  }

  const [existing, inactive, primaryRoleOf] = await Promise.all([
    repo.listMembers(projectId),
    repo.inactiveUserIds(),
    input.roleTagId ? Promise.resolve(new Map<number, number | null>()) : repo.primaryRoleOf([input.userId]),
  ]);

  // مدیرِ بی‌اختیارِ پول: عضوِ تازه با مبلغِ صفر؛ مبلغِ عضوِ موجود دست نمی‌خورد.
  const money = canEditTeamMoney(actor);
  if (!money) input = { ...input, agreedAmount: '0', unitRate: '0', currencyId: null, payType: null };

  const plan = planAddMember(input, existing, { inactiveUserIds: inactive, primaryRoleOf });
  if (!plan) throw new ForbiddenError('member.inactive');
  if (plan.action === 'keep') return plan;
  if (plan.action === 'raise' && !money) return plan;

  // پورتِ `add_member`: نرخِ واحد و ارزِ فراخوان؛ بی‌ارز = ارزِ پروژه. افزایش هم همین دو را می‌نویسد.
  const unitRate = input.unitRate ?? '0';
  const currencyId = input.currencyId ?? project.currencyId;
  if (plan.action === 'raise') {
    await db.update(projectMembers)
      .set({ agreedAmount: input.agreedAmount, unitRate, currencyId, updatedAt: new Date() })
      .where(eq(projectMembers.id, plan.existingId!));
  } else {
    /**
     * نوع برای هر نفر یکی است (۲.۵۱.۰): نقشِ تازهٔ عضوِ موجود نوعِ ردیف‌های
     * قبلی‌اش را می‌گیرد؛ عضوِ تازه نوعِ انتخابی را (هم‌نوعِ پروژه = خالی).
     */
    const sibling = existing.find((m) => m.userId === input.userId);
    await db.insert(projectMembers).values({
      projectId,
      userId: input.userId,
      roleTagId: plan.roleTagId,
      agreedAmount: input.agreedAmount,
      unitRate,
      currencyId,
      payType: sibling ? sibling.payType : storedPayType(input.payType, project.isUnitBased),
    });
  }

  await audit(actor, 'member.add', projectId, null, { ...input, plan: plan.action });

  // تازه‌وارد (پیش از این در هیچ نقشی نبود) خبردار می‌شود — همان قاعدهٔ `setMembers`.
  if (plan.action !== 'raise' && input.userId !== actor.id
    && !existing.some((m) => m.userId === input.userId)) {
    const role = plan.roleTagId ? ((await roleNamesOf([plan.roleTagId])).get(plan.roleTagId) ?? '') : '';
    await notify([input.userId], signedNotice(projectId, project.title, { client: false, role }));
  }
  if (plan.action !== 'raise' && !existing.some((m) => m.userId === input.userId)) {
    syncTelegramGroup(projectId, { invite: [input.userId] });
  }
  return plan;
}

/**
 * حذفِ صریحِ **یک ردیفِ** عضویت — پورتِ `remove_member()`: راهِ فرارِ مستندِ افزونه
 * برای عضوِ طلبکار یا سابق که ویرایشِ دسته‌جمعی (R-PROJ-23) حذفش نمی‌کند.
 * ⚠️ فقط مدیرِ پروژه، با ممیزی؛ طلبِ عضو با حذف از بین نمی‌رود (پرداخت‌ها می‌مانند).
 */
export async function removeProjectMember(actor: Actor, projectId: number, memberRowId: number) {
  await getProject(actor, projectId); // گاردِ scope
  await assertCanManageProject(actor, projectId);

  const rows = await db.select({
    id: projectMembers.id, userId: projectMembers.userId, roleTagId: projectMembers.roleTagId,
    agreedAmount: projectMembers.agreedAmount,
  })
    .from(projectMembers)
    .where(and(eq(projectMembers.id, memberRowId), eq(projectMembers.projectId, projectId)));
  const row = rows[0];
  if (!row) throw new NotFoundError();

  await db.delete(projectMembers).where(eq(projectMembers.id, row.id));
  await audit(actor, 'member.remove', projectId, row, null);
  // ⚠️ عضوِ دو-نقشه با حذفِ یک ردیف هنوز عضو است — آن «حذف از پروژه» نیست.
  const left = await db.select({ id: projectMembers.id }).from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, row.userId)));
  if (left.length === 0) {
    await notifyOwnersOfTeamChange(actor, projectId, [row.userId], 'removed');
    syncTelegramGroup(projectId, { remove: [row.userId] });
  }
  return row.userId;
}

/**
 * خبرِ مالک: مدیرِ پروژه یا مدیرِ تیم عضوی را از پروژه برداشت یا دسترسی‌اش
 * را قطع کرد (۲.۱.۰، به خواستِ کاربر) — زنگوله، تلگرام و ایمیل.
 *
 * ⚠️ فقط وقتی کننده **مدیرِ سراسری نیست**: کارِ خودِ مالک/مدیرِ کل خبر
 * نمی‌خواهد. مالک‌ها، نه دستیارِ مدیر — این خبرِ نظارتی است.
 * ⚠️ شکستِ اعلان نباید خودِ تغییر را بشکند؛ تغییر پیش‌تر ثبت شده است.
 */
async function notifyOwnersOfTeamChange(
  actor: Actor,
  projectId: number,
  userIds: number[],
  kind: 'removed' | 'blocked',
) {
  if (userIds.length === 0 || canManageSection(actor, 'projects')) return;
  try {
    const owners = (await ownerIds()).filter((id) => id !== actor.id);
    if (owners.length === 0) return;
    const [project, people] = await Promise.all([
      db.select({ title: projects.title }).from(projects).where(eq(projects.id, projectId)),
      db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, [actor.id, ...userIds])),
    ]);
    const nameOf = (id: number) => people.find((p) => p.id === id)?.name ?? `#${id}`;
    const params = {
      actor: nameOf(actor.id),
      members: userIds.map(nameOf).join('، '),
      project: project[0]?.title ?? '',
    };
    await notify(owners, kind === 'removed'
      ? {
        type: 'project.team_changed',
        title: 'عضو از پروژه حذف شد',
        body: '{actor} «{members}» را از پروژهٔ «{project}» حذف کرد.',
        params,
        url: `/projects/${projectId}`,
      }
      : {
        type: 'project.team_changed',
        title: 'دسترسیِ عضو به پروژه قطع شد',
        body: '{actor} دسترسیِ «{members}» به پروژهٔ «{project}» را قطع کرد.',
        params,
        url: `/projects/${projectId}`,
      });
  } catch {
    // R-NOTIF-03 — اعلان بی‌صدا شکست می‌خورد.
  }
}

/**
 * افزودنِ کارفرما از کارت.
 * ⚠️ ایندکسِ یکتا در دیتابیس تکراری را می‌گیرد؛ اینجا هم پیش از نوشتن بررسی
 * می‌شود تا کاربر خطای دیتابیس نبیند.
 */
export async function addProjectClient(actor: Actor, projectId: number, userId: number) {
  const project = await getProject(actor, projectId); // گاردِ scope
  await assertCanManageProject(actor, projectId);

  const existing = await repo.listClientIds(projectId);
  if (existing.has(userId)) return;
  // ⚠️ فقط کاربرِ فعالِ با نقشِ کارفرما — همان استخرِ `setClients` (ممیزیِ ۲۰۲۶-۱۲). پیش از این
  // افزودنِ سریع هر شناسه‌ای (حتی عضوِ تیم یا کاربرِ غیرفعال) را کارفرمای پروژه می‌کرد.
  const allowed = new Set((await repo.clientCandidates()).map((c) => c.id));
  if (!allowed.has(userId)) throw new ForbiddenError('client.invalid');

  await db.insert(projectClients).values({ projectId, userId });
  await audit(actor, 'client.add', projectId, null, { userId });

  // «شما به‌عنوان کارفرما به پروژهٔ … اضافه شدید» — پیش از این کارفرما هیچ خبری نمی‌گرفت.
  if (userId !== actor.id) {
    await notify([userId], signedNotice(projectId, project.title, { client: true }));
  }
}

/** دادهٔ فرمِ کارفرمایان — کارفرمایانِ فعلی (به ترتیبِ انتساب) + کاندیداها. */
export async function getClientsForm(actor: Actor, projectId: number) {
  await getProject(actor, projectId);
  await assertCanManageProject(actor, projectId);
  const [current, candidates] = await Promise.all([
    db.select({ userId: projectClients.userId }).from(projectClients)
      .where(eq(projectClients.projectId, projectId)).orderBy(asc(projectClients.id)),
    repo.clientCandidates(),
  ]);
  return {
    clientIds: current.map((c) => c.userId),
    candidates: candidates.map((c) => ({ id: c.id, label: c.name })),
  };
}

/**
 * جایگزینیِ کارفرمایان — پورتِ `Projects::set_clients()`: diff، نه پاک‌کردن و
 * نوشتنِ دوباره، تا کارفرمای **اصلی** (قدیمی‌ترین انتساب) با هر ویرایش
 * جابه‌جا نشود؛ تازه‌واردها `project_signed` می‌گیرند.
 * ⚠️ پیش از این هیچ راهی برای حذفِ کارفرما از پروژه نبود.
 */
export async function setClients(actor: Actor, projectId: number, userIds: number[]) {
  const project = await getProject(actor, projectId);
  await assertCanManageProject(actor, projectId);

  const want = [...new Set(userIds.filter((id) => Number.isInteger(id) && id > 0))];
  const before = await repo.listClientIds(projectId);
  const toAdd = want.filter((id) => !before.has(id));
  const toRemove = [...before].filter((id) => !want.includes(id));

  if (toAdd.length > 0) {
    // فقط کاربرانِ فعالِ با نقشِ کارفرما — همان استخرِ افزودنِ سریع.
    const allowed = new Set((await repo.clientCandidates()).map((c) => c.id));
    if (toAdd.some((id) => !allowed.has(id))) throw new ForbiddenError('client.invalid');
  }

  await db.transaction(async (tx) => {
    if (toRemove.length > 0) {
      await tx.delete(projectClients)
        .where(and(eq(projectClients.projectId, projectId), inArray(projectClients.userId, toRemove)));
    }
    if (toAdd.length > 0) {
      await tx.insert(projectClients).values(toAdd.map((userId) => ({ projectId, userId })));
    }
  });

  await audit(actor, 'clients.set', projectId, [...before], want);
  for (const userId of toAdd) {
    if (userId !== actor.id) await notify([userId], signedNotice(projectId, project.title, { client: true }));
  }
  return { added: toAdd.length, removed: toRemove.length };
}

/** وضعیت‌های پروژه — چیپِ کارت برای همه لازمش دارد، حتی کاربرِ خواندنی. */
export async function getStatusOptions(actor: Actor) {
  assertCanView(actor, 'projects');
  return repo.statusTags();
}

/** گزینه‌های افزودنِ سریعِ کارت — عضو، نقش، کارفرما. */
export async function getCardOptions(actor: Actor) {
  /**
   * ⚠️ مدیرِ دفتر و مدیرِ پروژهٔ تگ‌دار هم — فقط روی پروژه‌های خودشان.
   * پیش از این منوی کارت فقط برای مدیرِ سراسری ساخته می‌شد، در حالی که
   * سرور (`addProjectMember`، `addProjectClient`، `setProjectStatus`) همان
   * کار را با `assertCanManageProject` به آن‌ها اجازه می‌داد و در صفحهٔ
   * پروژه هم «مدیریتِ اعضا» را داشتند: یک اجازه، دو رفتار.
   * `manageableIds` تهی یعنی همهٔ پروژه‌ها (مدیرِ سراسری).
   */
  const all = canManageSection(actor, 'projects');
  const manageableIds = all ? null : [...new Set([
    ...await managedOfficeProjectIds(actor.id),
    ...await pmProjectIds(actor.id),
  ])];
  if (manageableIds !== null && manageableIds.length === 0) throw new ForbiddenError('projects.manage');
  const [team, roles, clients, roleMap, currencies, statuses] = await Promise.all([
    repo.memberCandidates(),
    repo.memberRoleTags(),
    repo.clientCandidates(),
    /**
     * ⚠️ افزودنِ سریعِ کارت هم مثلِ فرمِ کاملِ اعضا باید فقط نقش‌های **خودِ
     * آن فرد** را پیشنهاد دهد. بدونِ این، فهرست همهٔ نقش‌های سامانه را
     * می‌داد و می‌شد کسی را با نقشی روی پروژه نشاند که اصلاً ندارد.
     */
    repo.memberRoleMap(),
    // پورتِ ستونِ «ارز» ِ افزودنِ عضو — پیش‌فرض ارزِ خودِ پروژه است.
    repo.currencyOptions(),
    // منوی وضعیتِ کارت — مدیرِ دفتر مجوزِ «دیدنِ بخشِ پروژه‌ها» را ندارد که از راهِ دیگر بخواندش.
    repo.statusTags(),
  ]);
  /**
   * «مدیر پروژه» روی کارت (۲.۴۲.۰): مدیرِ سراسری همه‌جا، مدیرِ دفتر روی پروژه‌های
   * دفترش؛ مدیرِ پروژهٔ تنها هیچ‌جا. `null` = همهٔ پروژه‌ها.
   */
  const pmAssignableIds = all ? null : await managedOfficeProjectIds(actor.id);
  return {
    team, roles, clients, roleMap, currencies, statuses, manageableIds, canEditMoney: canEditTeamMoney(actor),
    pmRoleIds: await repo.pmRoleTagIds(), pmAssignableIds,
  };
}

/**
 * دادهٔ کاملِ صفحهٔ پروژه — هشت تبِ مودالِ نسخهٔ قبلی.
 *
 * ⚠️ همه‌چیز پشتِ همان گاردِ scope ِ خودِ پروژه است؛ اگر پروژه دیده نشود
 * هیچ‌کدام از این کوئری‌ها اجرا نمی‌شوند. تبِ مالی مجوزِ جداگانه دارد.
 */
export async function getProjectTabs(actor: Actor, projectId: number) {
  const detail = await getProjectDetail(actor, projectId);

  /**
   * ⚠️ دیدنِ پول با «مجوزِ بخشِ مالی» یکی نیست و همین‌جا اشتباه بود:
   * `canViewSection(actor, 'finance')` نه کارفرما را می‌دید (که باید
   * صورت‌حسابِ خودش را ببیند) و نه جلوی مدیرِ دفتر را می‌گرفت. قاعدهٔ
   * نسخهٔ قبلی در `domain/access/project-money` است.
   */
  const audience = await moneyAudience(actor, projectId);
  const canSeePrice = canSeeProjectPrice(audience);
  const canSeeFinance = canSeeProjectFinance(audience);

  const [commentRows, qa, files, bids, hours, finance, payments, statusGroup] = await Promise.all([
    repo.listComments(projectId),
    repo.listProjectQa(projectId),
    repo.listAttachments(projectId),
    /**
     * ⚠️ فقط مدیر — نه فقط در UI، در **داده**: پیش از این فهرستِ کاملِ
     * پیشنهادها (با مبلغِ رقبا) برای عضوِ عادی هم لود و به کلاینت پاس
     * می‌شد؛ تبش پنهان بود ولی مبالغ در payload ِ صفحه بودند. نسخهٔ قبلی به
     * عضو فقط پیشنهادِ خودِ او را می‌دهد (`getMemberTender`) — «دیدنِ
     * قیمتِ رقبا یعنی مناقصهٔ بی‌معنا».
     */
    // ⚠️ حتی وقتی مناقصه خاموش شده: تاریخچهٔ پیشنهادها فقط‌خواندنی می‌ماند (D#64).
    detail.canManage
      ? repo.listBids(projectId)
      : Promise.resolve([]),
    detail.canManage ? repo.memberHours(projectId) : Promise.resolve([]),
    canSeeFinance ? repo.financeSummary(projectId) : Promise.resolve(null),
    canSeeFinance ? repo.listPayments(projectId) : Promise.resolve([]),
    repo.projectStatusGroup(projectId),
  ]);

  /**
   * ⚠️ همان ماسکِ نامِ `getProjectDetail`، اینجا روی کامنت‌ها و چک‌لیستِ QA
   * هم اعمال می‌شود: کارفرمایی که رشتهٔ کامنت‌ها را می‌خواند نباید نامِ
   * نویسنده را ببیند، و عضو نباید نامِ کارفرما را — همان قاعده، همان جا.
   * ساعت‌های کاری فقط برای مدیر خوانده می‌شوند، پس ماسک نمی‌خواهند.
   */
  const mask = (id: number | null, name: string | null) =>
    (id === null || name === null ? name : nameForViewer(id, name, detail.viewer));

  /**
   * ⚠️ مبلغِ پیشنهادها دستمزدِ پیشنهادیِ اعضاست — فقط برای کسی که مبلغِ تیم را
   * ویرایش می‌کند (`canEditTeamMoney`). مدیرِ پروژه/دفتر پیشنهاد را بی‌مبلغ
   * می‌بیند و تأییدش هم با مدیرِ مالی/مالک است (`approveBid`).
   */
  const moneyOk = canEditTeamMoney(actor);
  const visibleBids = bids.map((b) => (moneyOk
    ? { ...b, amountHidden: false }
    : { ...b, amount: '0', amountHidden: true }));

  // ⚠️ نامِ بارگذارندهٔ فایل همان ماسکِ کامنت‌ها را دارد — کارفرما نامِ عضو را نمی‌بیند.
  const maskedFiles = files.map((f) => ({ ...f, uploaderName: mask(f.uploaderId, f.uploaderName) }));

  const commentMedia = await repo.mediaFor({ commentIds: commentRows.map((c) => c.id) });
  const comments = commentRows.map((c) => ({
    ...c,
    media: shapeMedia(actor, commentMedia.filter((m) => m.commentId === c.id), false),
    // رنگِ قابِ کامنت از نقشِ نویسنده — نه از نامش، پس با ماسک هم درست است.
    author: commentAuthor(c.userId, detail.members, detail.viewer.clientIds),
    userName: mask(c.userId, c.userName),
    closedByName: mask(c.closedBy, c.closedByName),
  }));
  const maskedQa = qa.map((q) => ({ ...q, doneByName: mask(q.doneBy, q.doneByName) }));
  /**
   * ⚠️ اول فیلترِ مخاطب، بعد ماسکِ نام: کارفرما «پرداخت به عضو» را اصلاً
   * نباید ببیند — نه با نامِ ماسک‌شده. قاعده در `domain/access/project-payments`.
   */
  const maskedPayments = visiblePayments(audience, actor.id, payments)
    .map((p) => ({ ...p, userName: mask(p.userId, p.userName) }));

  /**
   * سه‌حالتیِ حذف فقط برای مدیر خوانده می‌شود — کوئریِ سنگینی است و کاربرِ
   * خواندنی هم دکمه‌اش را نمی‌بیند.
   */
  // ⚠️ از دادهٔ واقعی — با false ِ هاردکد، بنر هرگز «قفل» نمی‌گفت در حالی که حذف رد می‌شد.
  const impact = detail.canManage
    ? await repo.projectImpact(projectId, await repo.openBalances(projectId))
    : null;
  const deleteState = impact ? impactState(impact) : 'clean';

  // نقش ← دارندگانش؛ لازمِ قاعدهٔ «برداشتنِ تسک» در UI و سرور.
  const memberRoleRows = await db
    .select({ roleTagId: projectMembers.roleTagId, userId: projectMembers.userId })
    .from(projectMembers).where(eq(projectMembers.projectId, projectId));

  const roleHolders: Record<number, number[]> = {};
  for (const m of memberRoleRows) {
    if (m.roleTagId === null) continue;
    (roleHolders[m.roleTagId] ??= []).push(m.userId);
  }

  // پورتِ نوارِ «فقط‌خواندنی»: منجمد = بایگانی **یا** لغو/توقف — نه فقط بایگانی.
  const isFrozen = isFrozenProject({ isArchived: detail.project.isArchived, statusGroup });

  /**
   * پورتِ `qa_visible_items`: مدیر همه، عضو فقط آیتم‌های نقش‌های خودش، کارفرما
   * فقط آیتم‌های کارفرمایی (بی‌نقش). پیش از این کلِ چک‌لیست به هر بیننده می‌رفت.
   */
  const myRoleIds = new Set(
    detail.members.filter((m) => m.userId === actor.id && m.roleTagId !== null).map((m) => m.roleTagId!),
  );
  const visibleQa = detail.canManage
    ? maskedQa
    : maskedQa.filter((q) => (q.roleTagId === null ? audience.isClientOfProject : myRoleIds.has(q.roleTagId)));

  // متای جزئیات — پورتِ `kteam-detail-meta`: پیشرفت، ساعتِ من/تیم، والد، زیرپروژه‌ها.
  const [parentTitles, children, progress, myMinutes, teamMinutes] = await Promise.all([
    detail.project.parentId ? repo.projectTitles([detail.project.parentId]) : Promise.resolve(new Map<number, string>()),
    repo.childProjects(projectId),
    repo.taskProgressFor(projectId),
    audience.isMemberOfProject ? repo.userMinutesOn(actor.id, projectId) : Promise.resolve(0),
    detail.canManage ? repo.teamMinutesFor([projectId]) : Promise.resolve(new Map<number, number>()),
  ]);
  const meta = {
    doneTasks: progress.done,
    totalTasks: progress.total,
    /** «ساعت کاری شما» برای عضو؛ وگرنه «ساعت کاری تیم» برای مدیر (عضو مقدم است). */
    myMinutes: audience.isMemberOfProject ? myMinutes : null,
    teamMinutes: !audience.isMemberOfProject && detail.canManage ? (teamMinutes.get(projectId) ?? 0) : null,
    parent: detail.project.parentId
      ? { id: detail.project.parentId, title: parentTitles.get(detail.project.parentId) ?? '' }
      : null,
    children,
  };

  // «معادل (محاسبه)» — ارزشِ هر پرداخت در ارزِ پروژه (پورتِ `Payments::row_value_in`).
  const { source: rates } = await rateSource();
  const countedPayments = maskedPayments.map((p) => ({
    ...p,
    countedValue: detail.project.currencyId && p.currencyId
      ? rowValueIn(rates, {
        amount: p.amount, currencyId: p.currencyId, amountSettled: p.amountSettled, settledCurrencyId: p.settledCurrencyId,
      }, detail.project.currencyId)
      : null,
  }));

  /**
   * خلاصهٔ کارفرما به ارزِ پروژه (۲.۳۰.۰) — ⚠️ پیش از این جمعِ خامِ مبلغ‌ها
   * بود: واریزِ تومانی با عددِ خودش کنارِ قیمتِ یورویی می‌نشست. حالا هر ردیف
   * با همان «معادل (محاسبه)» شمرده می‌شود؛ نبودِ نرخ = عددِ اسمی.
   */
  const counted = (p: (typeof payments)[number]) => {
    const value = detail.project.currencyId && p.currencyId
      ? rowValueIn(rates, {
        amount: p.amount, currencyId: p.currencyId, amountSettled: p.amountSettled, settledCurrencyId: p.settledCurrencyId,
      }, detail.project.currencyId)
      : null;
    return Number(value ?? p.amountSettled ?? p.amount);
  };
  /**
   * ⚠️ جمع‌ها فقط از ردیف‌هایی که همین بیننده می‌بیند و فقط برای کسی که قیمت
   * را می‌بیند (۲.۵۷.۰): پیش از این از همهٔ ردیف‌ها جمع زده و برای کارفرما و
   * عضوِ خالص هم فرستاده می‌شد — «پرداختی به اعضا» در payload ِ صفحه بود.
   */
  const ownPayments = visiblePayments(audience, actor.id, payments);
  const sumOf = (direction: string) => String(
    ownPayments.filter((p) => p.direction === direction).reduce((sum, p) => sum + counted(p), 0),
  );
  const financeInProjectCurrency = finance && canSeePrice
    ? { incoming: sumOf('incoming'), memberPayout: sumOf('member_payout'), projectExpense: sumOf('project_expense') }
    : null;

  /**
   * بخشِ «تیم» (۲.۳۰.۰): توافق با اعضا در برابرِ پرداختی به آنها. فقط مدیرِ
   * سراسریِ پروژه‌ها یا مالی — همان کسانی که مبلغِ اعضا را می‌بینند؛ کارفرما
   * هرگز.
   */
  const seesTeamMoney = audience.hasGlobalProjectManage || audience.hasGlobalFinanceManage;
  const teamMoney = seesTeamMoney && finance
    ? teamSummary({
      members: detail.members.map((m) => ({
        userId: m.userId, name: mask(m.userId, m.userName) ?? `#${m.userId}`, agreed: m.agreedAmount, currencyId: m.currencyId,
        payType: m.payType,
      })),
      // همیشه خوانده می‌شود: عضوِ تعدادی روی پروژهٔ قراردادی هم ممکن است (۲.۵۱.۰).
      units: await repo.unitAmounts(projectId),
      payouts: payments.filter((p) => p.direction === 'member_payout'),
      isUnitBased: detail.project.isUnitBased,
      projectCurrencyId: detail.project.currencyId,
      source: rates,
    })
    : null;
  const codes = teamMoney ? await repo.currencyCodeMap() : new Map<number, string>();
  const team = teamMoney && {
    ...teamMoney,
    currencyCode: teamMoney.currencyId ? codes.get(teamMoney.currencyId) ?? null : null,
    members: teamMoney.members.map((m) => ({ ...m, currencyCode: m.currencyId ? codes.get(m.currencyId) ?? null : null })),
  };

  // پورتِ تبِ تیم/مدیریت: ریزِ ثبت‌های ساعت (تازه‌تر اول، سقفِ ۵۰۰) و ماتریسِ دسترس‌پذیریِ اعضا — فقط مدیر.
  const memberPeople = [...new Map(
    detail.members.map((m) => [m.userId, { id: m.userId, name: m.userName ?? `#${m.userId}` }]),
  ).values()];
  const [logs, matrixRows, systemForMatrix] = await Promise.all([
    detail.canManage ? repo.projectLogs(projectId) : Promise.resolve([]),
    detail.canManage ? matrixForIds(memberPeople) : Promise.resolve([]),
    getSystemConfig(),
  ]);
  const order = weekOrder(systemForMatrix.weekStart);
  const todayIdx = weekdayIndex(new Date());
  const matrix = matrixRows.map((r) => ({ id: r.id, name: r.name, roles: r.roleNames, cells: rowCells(r, order, todayIdx) }));
  const dayLabels = order.map((d) => WEEKDAYS[d]!);

  // پورتِ `QA::project_tasks`: تسکِ ساخته‌شده از آیتمِ تسک‌ساز با عنوان پیدا می‌شود (مثلِ `find_task_item`).
  const qaWithTasks = visibleQa.map((q) => {
    if (q.isTask !== true) return { ...q, taskId: null, taskStatusName: null, taskStatusColor: null };
    const task = detail.tasks.find((t) => t.title === q.title);
    return { ...q, taskId: task?.id ?? null, taskStatusName: task?.statusName ?? null, taskStatusColor: task?.statusColor ?? null };
  });

  // کدِ ارزِ پروژه — تبِ مالی مبالغ را با واحد نشان می‌دهد (پورتِ `Money::format`).
  const currencyCode = detail.project.currencyId
    ? (await db.select({ code: currencies.code }).from(currencies).where(eq(currencies.id, detail.project.currencyId)))[0]?.code ?? null
    : null;

  // نام و گروهِ وضعیتِ پروژه برای کنترلِ وضعیتِ هدر (پورتِ `project_status_control`).
  const statusTag = detail.project.statusTagId
    ? (await repo.statusTags()).find((tag) => tag.id === detail.project.statusTagId) ?? null
    : null;
  const statusName = statusTag?.name ?? null;
  // رنگِ خودِ تگ — همان رنگی که فهرستِ پروژه‌ها نشان می‌دهد.
  const statusColor = statusTag?.color ?? null;

  /**
   * تسک‌هایی که QA ساخته — پورتِ `QA::project_tasks` + `qa_tasks_subtabs`:
   * گروه‌بندی با نقش، هر کدام بازشدنی در مودالِ تسک.
   * ⚠️ از `qaItemId` ِ خودِ تسک، نه تطبیقِ عنوان: آیتمِ تسک‌ساز ردیفِ
   * `project_qa` نمی‌سازد، پس بخشِ «تسک‌ها» ی تبِ QA پیش از این هرگز پر نمی‌شد.
   * فهرست همان تسک‌های دیدنیِ این بیننده است (قاعدهٔ تخته).
   */
  const qaTasks = detail.tasks
    .filter((t) => t.qaItemId !== null)
    .map((t) => ({
      id: t.id,
      title: t.title,
      statusName: t.statusName,
      statusColor: t.statusColor,
      roleNames: t.roles.map((r) => r.roleName).filter((n): n is string => Boolean(n)),
      assigneeId: t.assignedTo,
      assigneeName: t.assigneeName,
    }));

  return {
    ...detail,
    qaTasks,
    currencyCode,
    logs,
    matrix,
    dayLabels,
    // روزِ آغازِ هفته (۰ = شنبه) — میان‌بُرِ «این هفته» و تقویمِ فیلترِ ثبت‌ها.
    weekStart: systemForMatrix.weekStart,
    isFrozen,
    statusGroup,
    statusName,
    statusColor,
    meta,
    roleHolders,
    currentUserId: actor.id,
    comments,
    qa: qaWithTasks,
    files: maskedFiles,
    bids: visibleBids,
    hours,
    finance: financeInProjectCurrency,
    team,
    payments: countedPayments,
    canSeeFinance,
    /**
     * ⚠️ به کلاینت **پاس داده می‌شود تا رندر گارد شود**، ولی خودِ عدد هم
     * فقط وقتی می‌رود که حق دیدنش باشد: پنهان‌کردن با CSS یعنی قیمت در
     * payload ِ صفحه بماند و با View Source خوانده شود.
     */
    canSeePrice,
    tenderIsOpen: tenderIsOpen(detail.project.isTender, statusGroup),
    /** «کار کردن» روی پروژه — تیکِ کامنت و یادداشت برای عضو/کارفرما، نه بینندهٔ فقط‌خواندنی. */
    canInteract: await canInteractWithProject(actor, projectId),
    deleteState,
    /** شمارش‌های «وضعیتِ پروژه» در بالای تبِ مدیریت — فقط برای مدیر. */
    impactCounts: impact
      ? {
          ledgerRows: impact.ledgerRows,
          paymentRows: impact.paymentRows,
          timelogRows: impact.timelogRows,
          openRequests: impact.openRequests,
        }
      : null,
  };
}

/**
 * گزینه‌های وضعیتِ تسک برای هر کسی که روی پروژه «کار می‌کند» — پورتِ dropdown ِ
 * همهٔ بینندگان (عضو تسکش را به «نیاز به ریویو» می‌فرستد). بدونِ مجوزِ سراسری.
 */
export async function taskStatusOptionsFor(actor: Actor, projectId: number) {
  await getProject(actor, projectId);
  await assertCanInteractWithProject(actor, projectId);
  return repo.taskStatusTags();
}

/**
 * قاعدهٔ «وضعیتِ این تسک دستِ کیست» روی دیتابیس — تصمیم در
 * `domain/projects/task-status-authority`. مدیر بی‌کوئری رد می‌شود.
 */
async function mayChangeTaskStatus(
  actor: Actor,
  task: { id: number; projectId: number; assignedTo: number | null; createdBy: number | null },
  managesProject: boolean,
): Promise<boolean> {
  if (managesProject) return true;
  const [roles, relation] = await Promise.all([
    repo.taskRolesFor([task.id]),
    projectRelation(actor.id, task.projectId),
  ]);
  return canSetTaskStatus({
    userId: actor.id,
    managesProject,
    assignedTo: task.assignedTo,
    createdBy: task.createdBy,
    roles,
    userRoleTagIds: relation.roleTagIds,
  });
}

/** تغییرِ وضعیتِ تسک از تبِ تسک‌ها — قرینهٔ `setProjectStatus`. */
export async function setTaskStatus(actor: Actor, taskId: number, statusTagId: number | null) {
  const task = await repo.getTask(taskId);
  if (!task) throw new NotFoundError();
  await getProject(actor, task.projectId); // گاردِ scope
  // ⚠️ «کار کردن» نه «دیدن»: همکارِ فقط‌خواندنی (projects.view) وضعیتِ تسک را عوض نمی‌کند.
  await assertCanInteractWithProject(actor, task.projectId);
  const managesTask = await canManageProject(actor, task.projectId);

  /**
   * ⚠️ پورتِ `ajax_task_status`: هر کسی که به پروژه دسترسی دارد می‌تواند
   * وضعیتِ تسکِ **دیدنی** را عوض کند — عضو تسکش را به ریویو می‌فرستد.
   * پیش از این `assertCanManageProject` بود، یعنی عضو حتی تسکِ خودش را هم
   * نمی‌توانست جابه‌جا کند و کلِ چرخهٔ ریویو فقط برای مدیر کار می‌کرد.
   * تسکِ خصوصی همان قاعدهٔ R-PROJ-14 را دارد: سازنده/مسئول/مدیرِ **همین پروژه**.
   */
  const [visible] = filterVisibleFor(actor, [task], managesTask, await isClientOnly(actor, task.projectId));
  if (!visible) throw new NotFoundError();
  // ⚠️ دیدن کافی نیست (۲.۳۹.۰): وضعیت را فقط صاحبِ کار یا مدیر عوض می‌کند.
  if (!(await mayChangeTaskStatus(actor, task, managesTask))) throw new ForbiddenError('task.status_not_yours');

  /**
   * ⚠️ این گارد **نبود**: پروژهٔ منجمد هر نوشتنِ دیگری را رد می‌کند، ولی
   * وضعیتِ تسک از کنارش رد می‌شد — و چون این مسیر عمداً فقط «دیدن» را
   * می‌خواهد، هر عضو یا کارفرمایی می‌توانست روی پروژهٔ بایگانی بنویسد.
   */
  await assertNotFrozen(task.projectId, actor);

  const nextTag = statusTagId === null ? null : await repo.getTag(statusTagId);
  if (statusTagId !== null) {
    // R-PROJ-25 (قرینه) — تگ باید از نوعِ وضعیتِ **تسک** باشد.
    if (!nextTag || nextTag.type !== 'task_status') throw new NotFoundError();
  }
  // پورتِ `is_done`: پرچمِ بسته یا گروهِ complete.
  const nextDone = nextTag !== null && (nextTag.isClosed || nextTag.statusGroup === 'complete');

  // پورتِ `set_status_tag`: `updated_by` هم مهر می‌خورد («آخرین ویرایش توسط» کهنه نماند).
  await db.update(tasks)
    .set({ statusTagId, updatedAt: new Date(), updatedBy: actor.id })
    .where(eq(tasks.id, taskId));

  /*
   * ⚠️ شناسهٔ تسک هم در رویداد (ممیزیِ ۲۰۲۶-۱۲): «انجام‌شده‌های امروز» ِ گزارشِ روزانه از همین
   * رویدادها خوانده می‌شود. پیش از این فقط شناسهٔ تگ (مقدارِ تنها) ثبت می‌شد و معلوم نبود کدام تسک.
   */
  await audit(actor, 'task.status', task.projectId,
    { taskId, statusTagId: task.statusTagId }, { taskId, statusTagId });

  await applyStatusEffects(actor, {
    id: taskId,
    projectId: task.projectId,
    title: task.title,
    before: task.statusTagId,
    after: statusTagId,
  });

  return task.projectId;
}

/**
 * پیامدهای عوض‌شدنِ وضعیتِ یک تسک — اعلانِ «برای بررسی» و «برگشت»، و
 * بازکردنِ صفِ وابسته‌ها.
 *
 * ⚠️ چرا تابعِ جدا: این قواعد فقط در `setTaskStatus` بودند، یعنی وقتی مدیر
 * از **فرمِ ویرایشِ تسک** وضعیت را روی «نیاز به کار بیشتر» می‌گذاشت، ردیف
 * عوض می‌شد و انجام‌دهنده هیچ خبری نمی‌گرفت. تسکِ برگشتی بی‌صدا سرِ جایش
 * می‌ماند تا وقتی خودش سر بزند. همان اتفاق برای تسکی که از فرمِ ویرایش
 * «انجام شد» می‌شد: صفِ پشتش باز نمی‌شد.
 *
 * ⚠️ ملاک **ورود به** و **خروج از** حالتِ ریویو است، نه خودِ تگ: تغییر بینِ
 * دو وضعیتِ ریویو اعلانِ تکراری نمی‌فرستد.
 */
function normalizedTiming(start: number | null, end: number | null) {
  const t = normalizeTiming(start, end);
  return { reviewStart: t.start, reviewEnd: t.end };
}

/**
 * بدنهٔ اعلانِ تسک (۲.۵۷.۱) — عنوان، و زیرش «پروژه» و (اگر خواسته شود)
 * «مسئول»، هر کدام یک سطر.
 *
 * ⚠️ پیش از این بدنه فقط عنوانِ تسک بود: مودالِ اعلان نمی‌گفت تسکِ کدام پروژه
 * است و کارِ چه کسی. شکلِ «برچسب: مقدار» در سطرهای بعد از اولی را مودال
 * سطر به سطر نشان می‌دهد (`structuredBody`)؛ ایمیل و تلگرام همان متنِ چندخطی‌اند.
 *
 * ⚠️ عنوان از دیتابیس خوانده می‌شود، پس پس از ویرایش عنوانِ **تازه** می‌رود.
 * سطرِ مسئول را فقط برای غیرِکارفرما بخواهید — نامِ اعضا برای کارفرما ماسک است.
 */
async function taskNotice(
  taskId: number,
  withDoers = false,
): Promise<{ body: string; params: Record<string, string> }> {
  const [row] = await db
    .select({ title: tasks.title, project: projects.title })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(eq(tasks.id, taskId));
  if (!row) return { body: '', params: {} };

  const doerIds = withDoers ? await taskDoerIds(taskId) : [];
  const names = doerIds.length === 0 ? [] : await db
    .select({ name: users.name })
    .from(users)
    .where(inArray(users.id, doerIds));
  const assignee = names.map((n) => n.name).filter(Boolean).join('، ');

  return assignee
    ? { body: '{task}\nپروژه: {project}\nمسئول: {assignee}', params: { task: row.title, project: row.project, assignee } }
    : { body: '{task}\nپروژه: {project}', params: { task: row.title, project: row.project } };
}

/**
 * مخاطبِ «تسک به ریویو رفت» — منهای کارفرمایی که این تسک را نمی‌بیند.
 *
 * ⚠️ `reviewRecipients` همهٔ کارفرمایانِ پروژه را می‌دهد و عنوانِ تسک در
 * بدنهٔ اعلان (درون‌برنامه، ایمیل و تلگرام) می‌رود؛ پس عنوانِ تسکِ خصوصی و
 * «پنهان از کارفرما» به کارفرما لو می‌رفت. کارفرمایی که هم‌زمان عضوِ پروژه
 * است، یا تسک به خودش سپرده شده (یا تسکِ خصوصیِ ساختهٔ خودش است) می‌ماند.
 */
async function visibleReviewRecipients(taskId: number, projectId: number, actorId: number): Promise<number[]> {
  const recipients = await reviewRecipients(projectId, actorId);
  const flags = await repo.getTask(taskId);
  if (!flags || (!flags.isPrivate && !flags.clientHidden)) return recipients;
  const [members, clients] = await Promise.all([repo.listMembers(projectId), repo.listClientIds(projectId)]);
  const memberIds = new Set(members.map((m) => m.userId));
  const clientIds = new Set(clients);
  return recipients.filter((id) => !clientIds.has(id)
    || memberIds.has(id)
    || id === flags.assignedTo
    || (!flags.clientHidden && id === flags.createdBy));
}

async function applyStatusEffects(
  actor: Actor,
  task: { id: number; projectId: number; title: string; before: number | null; after: number | null },
): Promise<void> {
  // ویرایشی که وضعیت را دست نزده، هیچ پیامدی ندارد.
  if (task.before === task.after) return;

  const nextTag = task.after === null ? null : await repo.getTag(task.after);
  // پورتِ `is_done`: پرچمِ بسته یا گروهِ complete.
  const nextDone = nextTag !== null && (nextTag.isClosed || nextTag.statusGroup === 'complete');
  if (nextDone) void announceTask(task.id, 'done', actor.id);

  const [wasReview, isReview] = await Promise.all([
    task.before === null ? Promise.resolve(false) : repo.isReviewTag(task.before),
    task.after === null ? Promise.resolve(false) : repo.isReviewTag(task.after),
  ]);

  /**
   * ⚠️ با **تمام‌شدنِ** این تسک، صفِ پشتش باز می‌شود: هر تسکِ وابسته‌ای که
   * «در نوبت» بود به «شروع نشده» می‌رود و صاحبش خبر می‌گیرد. بدونِ این،
   * پیوندِ «وابسته به» فقط یک یادداشت بود و کسی نمی‌فهمید نوبتش رسیده.
   */
  if (nextDone) await releaseDependents(actor, task.id, task.projectId);

  if (!wasReview && isReview) {
    const recipients = await visibleReviewRecipients(task.id, task.projectId, actor.id);
    // ⚠️ کارفرمای غیرِعضو سطرِ «مسئول» نمی‌گیرد — نامِ اعضا برای او ماسک است.
    const [members, clients] = await Promise.all([repo.listMembers(task.projectId), repo.listClientIds(task.projectId)]);
    const memberIds = new Set(members.map((m) => m.userId));
    const clientOnly = new Set([...clients].filter((id) => !memberIds.has(id)));
    const [team, forClient] = await Promise.all([taskNotice(task.id, true), taskNotice(task.id)]);
    for (const [ids, notice] of [
      [recipients.filter((id) => !clientOnly.has(id)), team],
      [recipients.filter((id) => clientOnly.has(id)), forClient],
    ] as const) {
      if (ids.length === 0) continue;
      await notify(ids, {
        type: 'task.review',
        title: 'تسکی نیاز به بررسی دارد',
        ...notice,
        /**
         * ⚠️ مقصد **صندوقِ تسک‌ها**ست، نه صفحهٔ پروژه: مدیر معمولاً چند پروژه
         * دارد و کارِ «بررسی» را یک‌جا انجام می‌دهد. کارتِ «در انتظارِ بررسی»
         * همان فهرست است؛ فرستادنش به یک پروژهٔ خاص کار را تکه‌تکه می‌کرد.
         */
        url: '/tasks',
      });
    }
  } else if ((wasReview && !isReview && !nextDone) || nextTag?.slug === 'need-more-work') {
    // ⚠️ «نیاز به کار بیشتر» از هر وضعیتی (نه فقط از ریویو) هم خبر می‌دهد (۲.۱۷.۱).
    // ⚠️ فقط وقتی کار **برمی‌گردد**؛ تأیید (ریویو → انجام‌شده) اعلانِ «برگشت» ندارد (پورتِ افزونه).
    // ⚠️ گیرنده «انجام‌دهنده» است، نه مدیر: کارِ برگشتی دستِ اوست.
    const doers = (await taskDoerIds(task.id)).filter((id) => id !== actor.id);
    await notify(doers, {
      type: 'task.back',
      title: 'تسکِ شما برای ادامهٔ کار برگشت',
      ...await taskNotice(task.id),
      url: `/projects/${task.projectId}?tab=tasks`,
    });
  }
}

/**
 * صفِ پشتِ یک تسکِ تمام‌شده را باز می‌کند.
 *
 * ⚠️ فقط تسک‌هایی که واقعاً «در نوبت»‌اند: اگر کسی خودش کارِ وابسته را
 * زودتر شروع کرده، وضعیتش دست نمی‌خورد (`tasksToRelease`).
 */
async function releaseDependents(actor: Actor, taskId: number, projectId: number): Promise<void> {
  const [dependents, statusTags] = await Promise.all([
    repo.dependentsOf(taskId),
    repo.taskStatusTags(),
  ]);
  if (dependents.length === 0) return;

  const plan = tasksToRelease(dependents, statusTags);
  if (plan.taskIds.length === 0) return;

  await db.update(tasks)
    .set({ statusTagId: plan.statusTagId, updatedAt: new Date(), updatedBy: actor.id })
    .where(inArray(tasks.id, plan.taskIds));
  await audit(actor, 'task.released', projectId, null, { taskIds: plan.taskIds });

  // خبر به کسی که کار دستِ اوست — مسئول یا دارندگانِ نقشِ تسک.
  for (const released of dependents.filter((d) => plan.taskIds.includes(d.id))) {
    const doers = (await taskDoerIds(released.id)).filter((id) => id !== actor.id);
    if (doers.length === 0) continue;
    await notify(doers, {
      type: 'task.assigned',
      title: 'نوبتِ این تسک رسید',
      ...await taskNotice(released.id),
      taskId: released.id,
      url: `/projects/${projectId}?tab=tasks`,
    });
  }
}

/**
 * تیکِ وضعیتِ کامنت — R-PROJ-27: حالتِ بسته به نوعِ رشته بستگی دارد و
 * «انجام شد توسط X» فقط هنگامِ بستن مهر می‌خورد.
 */
/**
 * رشته‌های کامنتِ بازِ پروژه‌های من — پورتِ `view_thread_list( 'comment' )`:
 * هر رشته‌ای که **تازه‌ترین** پیامش هنوز «نیازمند بررسی» است، روی پروژه‌هایی
 * که عضو یا کارفرمایشم. مقصدِ کارتِ «کامنت‌های نیازمند بررسی» ِ داشبوردِ عضو
 * و کارفرما — پیش از این آن کارت به فهرستِ پروژه‌ها می‌رفت.
 *
 * ⚠️ نامِ نویسنده با همان ماسکِ صفحهٔ پروژه (`author_for_viewer`): کارفرما
 * نامِ عضو را نمی‌بیند و عضو نامِ کارفرما را — هر پروژه زمینهٔ خودش را دارد.
 * ⚠️ پروژهٔ منجمد بیرون است؛ همان دامنهٔ شمارِ کارت، تا عدد با فهرست بخواند.
 */
export async function myOpenCommentThreads(actor: Actor) {
  const ids = await repo.nonFrozenProjectIds(await membershipProjectIds(actor.id, ['member', 'client']));
  if (ids.length === 0) return [];

  const rows = await db
    .select({
      id: comments.id, parentId: comments.parentId, status: comments.status, body: comments.body,
      projectId: comments.projectId, userId: comments.userId, userName: users.name, createdAt: comments.createdAt,
    })
    .from(comments)
    .leftJoin(users, eq(users.id, comments.userId))
    .where(and(inArray(comments.projectId, ids), eq(comments.type, 'comment'), isNull(comments.taskId)))
    .orderBy(asc(comments.id));
  const threads = openThreads(rows);
  if (threads.length === 0) return [];

  const pids = [...new Set(threads.map((t) => t.root.projectId!))];
  const locale = await currentLocale();
  const [memberRows, clientRows, assistants, titles, pmIds, officeIds, t] = await Promise.all([
    db.select({ projectId: projectMembers.projectId, userId: projectMembers.userId, roleName: tagName(locale) })
      .from(projectMembers)
      .leftJoin(tags, eq(tags.id, projectMembers.roleTagId))
      .where(inArray(projectMembers.projectId, pids))
      .orderBy(projectMembers.id),
    db.select({ projectId: projectClients.projectId, userId: projectClients.userId })
      .from(projectClients).where(inArray(projectClients.projectId, pids)),
    repo.assistantUserIds(),
    db.select({ id: projects.id, title: projects.title }).from(projects).where(inArray(projects.id, pids)),
    pmProjectIds(actor.id),
    managedOfficeProjectIds(actor.id),
    getT(),
  ]);
  const labels = { member: t(FALLBACK_MEMBER_LABEL), client: t(CLIENT_LABEL), assistant: t(ASSISTANT_LABEL) };
  const global = canManageSection(actor, 'projects');
  const titleOf = new Map(titles.map((p) => [p.id, p.title]));

  const contexts = new Map<number, ViewerContext>();
  for (const pid of pids) {
    const members = memberRows.filter((m) => m.projectId === pid);
    const clients = clientRows.filter((c) => c.projectId === pid).map((c) => c.userId);
    const roleByUser = new Map<number, string>();
    for (const m of members) if (!roleByUser.has(m.userId)) roleByUser.set(m.userId, m.roleName ?? labels.member);
    contexts.set(pid, {
      managesProject: global || pmIds.includes(pid) || officeIds.includes(pid),
      viewerIsClient: clients.includes(actor.id),
      viewerIsMember: members.some((m) => m.userId === actor.id),
      roleByUser,
      clientIds: new Set(clients),
      assistantIds: new Set(assistants),
      viewerId: actor.id,
      labels,
    });
  }

  return threads
    .map(({ root, latest }) => ({
      rootId: root.id,
      id: latest.id,
      projectId: root.projectId!,
      projectTitle: titleOf.get(root.projectId!) ?? '',
      authorId: latest.userId,
      authorName: latest.userId === null || latest.userName === null
        ? latest.userName
        : nameForViewer(latest.userId, latest.userName, contexts.get(root.projectId!)!),
      createdAt: latest.createdAt,
      // پورتِ `wp_trim_words( …, 30 )`.
      // کامنتِ فقط‌عکس متنی ندارد؛ نشانهٔ تصویر جایش می‌نشیند.
      excerpt: excerptWords(latest.body, 30) || '🖼',
    }))
    .sort((a, b) => b.id - a.id);
}

export async function toggleCommentStatus(actor: Actor, commentId: number) {
  const row = await repo.getComment(commentId);
  if (!row || row.projectId === null) throw new NotFoundError();
  await getProject(actor, row.projectId); // گاردِ scope
  // ⚠️ هر شرکت‌کننده (عضو/کارفرما/مدیر) تیک می‌زند — پورتِ `handle_comment_status`؛ و قفلِ انجماد.
  await assertCanInteractWithProject(actor, row.projectId);
  await assertNotFrozen(row.projectId, actor);

  const next = toggleStatus(row.type as CommentType, row.status);
  await db.update(comments)
    .set({
      status: next.status,
      closedBy: next.stampCloser ? actor.id : null,
      closedAt: next.stampCloser ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(eq(comments.id, commentId));

  await audit(actor, 'comment.status', row.projectId, row.status, next.status);
  return row.projectId;
}

/** کامنت و یادداشتِ تسک هر دو در `comments` اند؛ سقفِ رگبار روی جمعِ هر دو (۲.۵۷.۰). */
async function assertNoCommentBurst(userId: number) {
  const [row] = await db.select({ recent: sql<number>`count(*)::int` }).from(comments)
    .where(and(eq(comments.userId, userId), sql`${comments.createdAt} > now() - make_interval(secs => ${BURST_WINDOW_SECONDS})`));
  assertNotBurst(row?.recent ?? 0);
}

/**
 * افزودنِ کامنت به پروژه.
 * ⚠️ نوعِ دومِ «بازبینی» برداشته شد (مهاجرتِ 0026) — یک رشتهٔ گفت‌وگو، و تسک برای کار.
 */
export async function addComment(
  actor: Actor,
  projectId: number,
  body: string,
  parentId: number | null = null,
  media: readonly UploadBlob[] = [],
) {
  // عضو و کارفرمای پروژه هم کامنت می‌گذارند (مخاطبِ comment_added ِ نسخهٔ قبلی).
  await assertCanInteractWithProject(actor, projectId);
  await getProject(actor, projectId); // گاردِ scope
  // ⚠️ پروژهٔ منجمد فقط-خواندنی است (`block_if_frozen`).
  await assertNotFrozen(projectId, actor);

  const text = body.trim();
  if (text === '' && media.length === 0) throw new ForbiddenError('comment.empty');
  assertTextLength(text);
  await assertNoCommentBurst(actor.id);

  // پاسخ (پورتِ `parent_id`): والد باید از همین پروژه و از رشتهٔ کامنت باشد.
  if (parentId !== null) {
    const parent = await repo.getComment(parentId);
    if (!parent || parent.projectId !== projectId || parent.type !== 'comment') throw new NotFoundError();
  }

  const uploads = await storeUploads(actor, media);
  let newCommentId = 0;
  await db.transaction(async (tx) => {
    const [comment] = await tx.insert(comments).values({
      projectId,
      userId: actor.id,
      parentId,
      type: 'comment',
      // ⚠️ پاسخِ تازه با «نیازمند بررسی» می‌آید — وضعیتِ رشته از تازه‌ترین پیام است، پس رشتهٔ بسته باز می‌شود.
      status: OPEN_STATUS,
      body: text,
    }).returning({ id: comments.id });
    await linkMedia(actor, { projectId, commentId: comment!.id }, uploads, tx);
    newCommentId = comment!.id;
  }).catch(async (error: unknown) => {
    await discardUploads(uploads);
    throw error;
  });
  await audit(actor, 'comment.add', projectId, null, { length: text.length });

  /**
   * پورتِ `comment_added`: مدیران + مدیرانِ دفترِ پروژه + اعضا + کارفرمایان،
   * منهای نویسنده.
   *
   * ⚠️ کارفرما هم گیرنده است — کامنت گفت‌وگوی پروژه است، نه یادداشتِ داخلی.
   */
  const project = await repo.getProject(projectId);
  await notify(await commentRecipients(projectId, actor.id), {
    type: 'comment',
    // ⚠️ عنوان **ثابت** است تا کلیدِ ترجمه بماند؛ دادهٔ متغیر در بدنه
    // می‌نشیند (R-NOTIF-06). همین الگو در بقیهٔ اعلان‌ها هم هست.
    title: 'کامنت جدید در پروژه',
    // کامنتِ فقط‌عکس متنی ندارد؛ نشانهٔ تصویر جایش می‌نشیند.
    // قالبِ ترجمه‌پذیر با پارامتر (۲.۱۶.۲) — نه رشتهٔ ساخته‌شده.
    body: '«{project}» — {text}',
    params: { project: project?.title ?? '', text: text.slice(0, 140) || '🖼' },
    url: `/projects/${projectId}?tab=comments`,
    // پاسخ از زیرِ اعلانِ تلگرام — به رشتهٔ همین کامنت (یا والدش، اگر خودش پاسخ است).
    replyTo: { projectId, commentId: parentId ?? newCommentId },
  });
  void announceComment(projectId, actor.id, text);
}

/** بایگانی/خروج از بایگانی — `ajax_archive_toggle`. */
export async function setArchived(actor: Actor, projectId: number, archived: boolean) {
  const before = await getProject(actor, projectId);
  await assertCanManageProject(actor, projectId);

  await db.update(projects)
    .set({ isArchived: archived, updatedAt: new Date() })
    .where(eq(projects.id, projectId));

  await audit(actor, 'project.archive', projectId, before.isArchived, archived);
}

/** وضعیت‌های تسک — انتخابگرِ تبِ تسک‌ها. */
/**
 * ⚠️ با `projectId` گاردِ **پروژه‌ای** است، نه سراسری: مدیرِ دفتر و مدیرِ پروژهٔ
 * تگ‌دار مجوزِ سراسریِ `projects.view` ندارند ولی صفحهٔ پروژه برایشان
 * گزینه‌های وضعیت را می‌خواند. با گاردِ سراسری، بازکردنِ هر پروژه‌ای که
 * مدیریتش می‌کردند صفحهٔ خطا می‌داد.
 */
export async function getTaskStatusOptions(actor: Actor, projectId?: number) {
  if (projectId === undefined) assertCanView(actor, 'projects');
  else await assertCanViewProject(actor, projectId);
  return repo.taskStatusTags();
}

export interface TaskInput {
  title: string;
  description: string;
  statusTagId: number | null;
  priorityTagId: number | null;
  assignedTo: number | null;
  dueDate: string | null;
  /**
   * شروعِ اختیاری (۳.۲۳.۰) — `undefined` یعنی فرم این فیلد را نداشت و مقدارِ قبلی
   * می‌ماند (افزودنِ سریع، ویرایشِ تک‌فیلدی).
   */
  startDate?: string | null;
  isPrivate: boolean;
  /** «وابسته به» — تسکِ دیگری از همین پروژه (پورتِ `depends_on`). */
  dependsOn?: number | null;
  /**
   * تسکِ **نقشی** — هر کس آن نقش را روی پروژه داشته باشد آن را می‌بیند.
   * ⚠️ مسئولِ مشخص ندارد تا کسی بتواند «برش دارد» (R-CLAIM).
   */
  roleTagIds?: number[];
  /** پنهان از کارفرما — فقط از مدیرِ پروژه پذیرفته می‌شود (۱.۱۱۶.۰). */
  clientHidden?: boolean;
  /** بخشِ سایت («هدر»، «فوتر»…) — برای مرتب‌کردنِ موردهای بازبینی. */
  area?: string;
  /** بازهٔ ویدئوی موردِ بازبینی به ثانیه — فقط روی تسکی که بازبینی دارد. */
  reviewStart?: number | null;
  reviewEnd?: number | null;
  /**
   * ردیفِ کارکردِ پروژهٔ تعدادی (۲.۲۲.۰) — «Simon - CAT». نیامده = دست‌نخورده،
   * `null` = بی‌ردیف. ⚠️ باید ردیفِ **همین** پروژه باشد.
   */
  unitEntryId?: number | null;
}

/** ردیفِ کارکرد باید مالِ همین پروژه باشد — وگرنه شناسهٔ ردیفِ پروژهٔ دیگری می‌نشست. */
async function validUnitEntry(projectId: number, unitEntryId: number | null | undefined): Promise<number | null | undefined> {
  if (unitEntryId === undefined || unitEntryId === null) return unitEntryId;
  const [row] = await db.select({ id: unitEntries.id }).from(unitEntries)
    .where(and(eq(unitEntries.id, unitEntryId), eq(unitEntries.projectId, projectId)));
  if (!row) throw new ForbiddenError('task.unit_entry');
  return row.id;
}

/** «وابسته به» — فقط تسکِ همین پروژه و نه خودش (پورتِ انتخابگرِ `depends_on`). */
/**
 * وابستگی تمام شده؟ `null` یعنی وابستگی ندارد.
 * ⚠️ همان قاعدهٔ `is_done`: پرچمِ بسته یا گروهِ `complete`.
 */
async function dependencyDone(dependsOn: number | null): Promise<boolean | null> {
  if (!dependsOn) return null;
  const dep = await repo.getTask(dependsOn);
  if (!dep) return null;
  const tag = dep.statusTagId === null ? null : await repo.getTag(dep.statusTagId);
  return isDoneStatus(tag === null ? null : { id: tag.id, group: tag.statusGroup, isClosed: tag.isClosed });
}

async function validDependency(projectId: number, dependsOn: number | null, selfId: number | null): Promise<number | null> {
  if (!dependsOn || dependsOn === selfId) return null;
  const dep = await repo.getTask(dependsOn);
  if (!dep || dep.projectId !== projectId) return null;
  /*
   * ⚠️ چرخه رد می‌شود (ممیزیِ ۲۰۲۶-۱۲): «الف منتظرِ ب» وقتی ب (مستقیم یا با واسطه) منتظرِ الف است،
   * هر دو را تا ابد در صف نگه می‌داشت. زنجیره فقط در همین پروژه است — یک کوئری.
   */
  if (selfId !== null) {
    const chain = await db.select({ id: tasks.id, dependsOn: tasks.dependsOn }).from(tasks)
      .where(and(eq(tasks.projectId, projectId), isNull(tasks.deletedAt), isNotNull(tasks.dependsOn)));
    const parent = new Map(chain.map((r) => [r.id, r.dependsOn]));
    if (wouldCycle(selfId, dep.id, (id) => parent.get(id))) throw new ForbiddenError('task.dependency_cycle');
  }
  return dep.id;
}

/** گزینه‌های فرمِ تسک — مسئول، وضعیت، اولویت. */
/**
 * پروژه‌هایی که این کاربر می‌تواند سریع رویشان تسک بزند — همان دامنهٔ
 * `loggableProjects` ِ ساعتِ کاری: عضویت ∪ دفترهای تحتِ مدیریت (مالک و
 * مدیرِ پروژه‌ها: همه)، فقط **باز** و **غیرمنجمد**.
 *
 * ⚠️ این فهرست فقط برای پر کردنِ انتخابگر است؛ گاردِ واقعی در `createTask`
 * می‌ماند (R-ARCH-01) — پروژه‌ای که اینجا نیامده هم اگر دستی پست شود، همان‌جا
 * رد می‌شود.
 */
export async function taskableProjects(actor: Actor): Promise<Array<{ id: number; title: string }>> {
  const global = actor.roles.includes('owner') || canManageSection(actor, 'projects');
  const ids = global ? null : [...new Set([
    ...(await membershipProjectIds(actor.id, ['member', 'client'])),
    ...(await managedOfficeProjectIds(actor.id)),
  ])];
  if (ids !== null && ids.length === 0) return [];
  return repo.openProjects(visibleScopes(actor), ids);
}

export async function getTaskFormOptions(actor: Actor, projectId: number, currentAssignee?: number | null) {
  // ⚠️ «مدیریت» ِ کنارِ نامِ مدیران ثابتِ فارسی بود و در رابطِ انگلیسی خام دیده می‌شد.
  const tr = await getT();
  await getProject(actor, projectId);
  /**
   * ⚠️ **دسترسی**، نه مدیریت — قرینهٔ `createTask`. اگر اینجا گاردِ مدیریت
   * می‌ماند و صفحه فرم را برای کارفرما می‌خواست، این پرتاب از یک کامپوننتِ
   * سرور **بیرونِ** try/catch ِ صفحه می‌آمد و کلِ صفحهٔ پروژه ۵۰۰ می‌شد،
   * نه اینکه فقط دکمه پنهان بماند. سه گارد باید با هم حرکت کنند.
   */
  await assertCanInteractWithProject(actor, projectId);

  const [members, clientIds, inactive, statuses, priorities, allTasks, admins] = await Promise.all([
    repo.listMembers(projectId),
    repo.listClientIds(projectId),
    repo.inactiveUserIds(),
    repo.taskStatusTags(),
    repo.taskPriorityTags(),
    repo.listTasks(projectId),
    repo.adminCandidates(),
  ]);
  const canManageProjectNow = await canManageProject(actor, projectId);
  // گزینه‌های «وابسته به» — فقط تسک‌هایی که خودِ بیننده می‌بیند.
  const dependencyOptions = filterVisibleFor(actor, allTasks, canManageProjectNow, await isClientOnly(actor, projectId))
    .map((t) => ({ id: t.id, title: t.title }));

  const clientNames = await repo.userNames([...clientIds, actor.id]);

  /**
   * ⚠️ کارفرمای خالص تسک را فقط به **نقش** می‌دهد، نه به شخص — پورتِ
   * `if (! $client_view)` در `assign_options_html()`. نامِ اعضا اصلاً به او
   * نمی‌رسد، پس فهرستِ اشخاص هم نباید ساخته شود.
   */
  const viewer = await viewerContext(actor, projectId, canManageProjectNow, members);

  return {
    /**
     * ⚠️ برای **مدیر** همهٔ نقش‌های تعریف‌شده می‌آیند، نه فقط نقش‌هایی که
     * همین حالا کسی روی پروژه دارد: کارِ متعارف این است که تسک‌های
     * «دیزاینر» را پیش از پیداشدنِ دیزاینر بنویسند و بعد که او اضافه شد،
     * کارها خودکار به نامش بخورند (`setMembers` → `tasksToAutoAssign`).
     * عضو و کارفرما همان نقش‌های موجود را می‌بینند تا فهرستشان شلوغ نشود.
     */
    roles: canManageProjectNow
      ? await repo.memberRoleTags()
      : [...new Map(members
        .filter((m) => m.roleTagId !== null)
        .map((m) => [m.roleTagId!, { id: m.roleTagId!, name: m.roleName ?? FALLBACK_MEMBER_LABEL }]),
      ).values()],
    assignees: assignableToPeople(viewer)
      ? assigneeOptions(
        // ⚠️ ماسکِ نام اینجا هم لازم است: عضوِ خالص نامِ واقعیِ کارفرما را در
        // فهرستِ انتساب می‌دید — همان یک جایی که قاعدهٔ ماسک برایش نوشته شده.
        // مدیران (مالک/ادمین) هم برای مدیرِ پروژه در فهرست‌اند: سپردنِ یک
        // تأیید یا تصمیم به مدیرِ کل کارِ روزمره است.
        [
          ...members.map((m) => ({ userId: m.userId, name: nameForViewer(m.userId, m.userName, viewer), roleName: m.roleName })),
          ...(canManageProjectNow ? admins.map((a) => ({ userId: a.userId, name: a.name, roleName: tr(MANAGER_ROLE_LABEL) })) : []),
          /**
           * ⚠️ خودِ مدیر هم (۲.۴۴.۰): مدیرِ دفتری که پروژه را مدیریت می‌کند ولی
           * عضوش نیست، تسک را به خودش نمی‌توانست بدهد. اگر عضو یا ادمین باشد،
           * همان ردیفِ قبلی می‌ماند (تکراری حذف می‌شود).
           */
          ...(canManageProjectNow ? [{ userId: actor.id, name: clientNames.get(actor.id) ?? String(actor.id), roleName: tr(MANAGER_ROLE_LABEL) }] : []),
        ],
        [...clientIds].map((id) => ({
          userId: id, name: nameForViewer(id, clientNames.get(id) ?? String(id), viewer), isClient: true,
        })),
        { inactiveUserIds: inactive, currentAssignee },
        await getT(),
      )
      : [],
    statuses,
    priorities,
    tasks: dependencyOptions,
    /**
     * ردیف‌های نام‌دارِ پروژهٔ تعدادی (۲.۲۲.۰) — «تسک مالِ کدام ردیف است». مدیر همه را
     * می‌بیند؛ بقیه فقط ردیف‌های خودشان را (نامِ ردیفِ دیگران هم کارِ اوست).
     */
    unitEntries: await db.select({ id: unitEntries.id, name: unitEntries.name }).from(unitEntries)
      .where(and(
        eq(unitEntries.projectId, projectId),
        sql`${unitEntries.name} <> ''`,
        canManageProjectNow ? sql`true` : eq(unitEntries.userId, actor.id),
      ))
      .orderBy(asc(unitEntries.name)),
  };
}

/**
 * افزودنِ تسک به پروژه.
 *
 * ⚠️ `silent` برای تسک‌های **اولیهٔ** هنگامِ ساختِ پروژه است: بدونِ آن، ساختنِ
 * یک پروژه با ده تسک، ده اعلانِ پشتِ‌سرِ هم می‌فرستد — همان چیزی که نسخهٔ قبلی
 * با پرچمِ `silent` جلویش را می‌گیرد.
 */
export async function createTask(
  actor: Actor,
  projectId: number,
  input: TaskInput,
  options: {
    silent?: boolean;
    media?: readonly UploadBlob[];
    /** موردِ بازبینی — فقط از `server/projects/reviews` که گاردِ بازبینی را گذرانده. */
    review?: { id: number; start: number | null; end: number | null; area: string; clientHidden: boolean };
  } = {},
): Promise<number> {
  const project = await getProject(actor, projectId);
  /**
   * ⚠️ گاردْ **دسترسی** است نه **مدیریت** — پورتِ `handle_add_task()` که فقط
   * `user_can_access()` را می‌خواهد. عضو و کارفرمای پروژه هم تسک می‌سازند؛
   * کارفرما آن را به یک نقش می‌دهد، نه به شخص.
   *
   * ⚠️ آنچه با بازشدنِ این گارد **باید** بسته می‌شد، پایین‌تر است: پیش از
   * این `assignedTo`، `priorityTagId` و `roleTagIds` خام درج می‌شدند. تا
   * وقتی فقط مدیر به فرم می‌رسید این بی‌دقتی بود؛ حالا راهِ سوءاستفاده بود.
   */
  await assertCanInteractWithProject(actor, projectId);
  await assertNotFrozen(projectId, actor);

  const canManage = await canManageProject(actor, projectId);
  await assertTaskTags(input);
  const statusTags = await repo.taskStatusTags();
  // وضعیتِ پیش‌فرض — اولین تگِ گروهِ `todo` (`default_status_tag_id`)؛ تسکِ بی‌وضعیت چیپِ خالی داشت.
  const chosenStatus = input.statusTagId ?? defaultTaskStatusId(statusTags);
  /**
   * ⚠️ تسکی که وابستگیِ **باز** دارد «در نوبت» است، نه «شروع نشده»: هنوز
   * نوبتش نرسیده و صاحبش نباید سراغش برود (`domain/projects/dependency`).
   */
  const dependsOn = await validDependency(projectId, input.dependsOn ?? null, null);
  const statusTagId = statusForDependency(
    chosenStatus,
    await dependencyDone(dependsOn),
    statusTags,
  );

  /**
   * ⚠️ تخصیص از دامنه می‌گذرد: شخص باید روی پروژه باشد، نقش باید تگِ
   * `member_role` باشد، و شخص نقش‌ها را پاک می‌کند. برای کارفرمای خالص
   * `rolesOnly` است — در UI فقط نقش می‌بیند، ولی درخواست را می‌شود دستی
   * ساخت و شناسهٔ یک عضوِ واقعی را گذاشت. نسخهٔ قبلی همین‌جا سوراخ است
   * (`parse_assignment` فقط عضویتِ **هدف** را می‌سنجد، نه نقشِ فرستنده).
   */
  const assignment = await resolveTaskAssignment(actor, projectId, canManage, input);

  const unitEntryId = await validUnitEntry(projectId, input.unitEntryId);

  // ⚠️ رسانه پیش از ردیف: فایلِ ردشده نباید تسکی بی‌عکس جا بگذارد که کاربر دوباره بسازدش.
  const uploads = await storeUploads(actor, options.media ?? []);

  const rows = await db.insert(tasks).values({
    projectId,
    unitEntryId: unitEntryId ?? null,
    title: input.title,
    description: input.description,
    statusTagId,
    priorityTagId: input.priorityTagId,
    assignedTo: assignment.assignedTo,
    dueDate: input.dueDate,
    startDate: taskStart(input.startDate, input.dueDate),
    dependsOn,
    /**
     * ⚠️ «خصوصی» فقط از مدیر پذیرفته می‌شود. `canSeePrivateRecord` به مجوزِ
     * **سراسری** برمی‌گردد، پس تسکی که کارفرما خصوصی کند حتی مدیرِ خودِ
     * پروژه هم نمی‌بیند — و چون سازنده‌اش هم نمی‌تواند پاکش کند، برای همیشه
     * می‌ماند.
     */
    isPrivate: canManage ? input.isPrivate : false,
    createdBy: actor.id,
    scope: project.scope,
    ...(options.review ? {
      reviewId: options.review.id,
      reviewStart: options.review.start,
      reviewEnd: options.review.end,
      area: options.review.area,
      clientHidden: options.review.clientHidden,
    } : {
      area: (input.area ?? '').trim().slice(0, 120),
      // ⚠️ مثلِ «خصوصی»: تصمیمِ مدیریتی؛ از دیگران نادیده گرفته می‌شود.
      clientHidden: canManage ? Boolean(input.clientHidden) : false,
    }),
  }).returning({ id: tasks.id }).catch(async (error: unknown) => {
    await discardUploads(uploads);
    throw error;
  });

  const id = rows[0]!.id;
  await linkMedia(actor, { projectId, taskId: id }, uploads);

  if (assignment.roleTagIds.length > 0) {
    await db.insert(taskRoles).values(
      assignment.roleTagIds.map((roleTagId: number) => ({ taskId: id, roleTagId })),
    ).onConflictDoNothing();
  }

  /**
   * ⚠️ تسکِ بی‌صدا (تسک‌های اولیهٔ فرمِ ساخت و QA) ردیفِ فعالیت نمی‌گیرد — نسخهٔ
   * قبلی `Activity::log` را هم با `silent` رد می‌کرد. خودِ ساختِ پروژه یا اعمالِ
   * QA یک ردیف دارد؛ بیست ردیفِ «تسک ساخته شد» پشتِ سرِ هم فیدِ فعالیت را پر می‌کرد.
   */
  if (!options.silent) await audit(actor, 'task.create', projectId, null, input);

  /**
   * R-NOTIF-01 — مسئولِ مستقیم، و اگر تسک **نقشی** است دارندگانِ آن نقش.
   *
   * ⚠️ دارندگانِ نقش اضافه شدند چون بدونشان تسکی که کارفرما می‌سازد به
   * هیچ‌کس نمی‌رسید: کارفرما به شخص تخصیص نمی‌دهد، پس شرطِ `assignedTo`
   * هرگز برقرار نمی‌شد و کار در فهرست می‌ماند بی‌آنکه کسی خبردار شود.
   */
  if (!options.silent) {
    const targets = assignment.assignedTo !== null
      ? [assignment.assignedTo]
      : await repo.usersWithRolesOnProject(projectId, assignment.roleTagIds);

    const recipients = targets.filter((userId) => userId !== actor.id);
    if (recipients.length > 0) {
      await notify(recipients, {
        type: 'task.assigned',
        title: 'تسکِ تازه به شما تخصیص یافت',
        ...await taskNotice(id),
        taskId: id,
        url: `/projects/${projectId}?tab=tasks`,
      });
    }
  }
  // گروهِ تلگرامِ پروژه (۲.۱۴.۰) — بی‌انتظار؛ خصوصی/پنهان از کارفرما خودش کنار می‌رود.
  void announceTask(id, 'new');
  return id;
}

/**
 * **ارجاعِ تسک** به شخصِ دیگر — پورتِ کارِ روزمرهٔ مدیر: «این را بده به سارا
 * که ببیند» یا «بسپارش به علی».
 *
 * ⚠️ فرقش با ویرایشِ ساده: نیت را ثبت می‌کند. ارجاع‌دهنده، گیرنده و دلیل در
 * یادداشتِ تسک می‌نشیند، گیرنده اعلان می‌گیرد، و ادعای نقشِ صاحبِ قبلی آزاد
 * می‌شود تا تسک دو صاحب نداشته باشد.
 *
 * ⚠️ فقط **مدیر** (کل، پروژه، دفتر): ارجاع یعنی تغییرِ صاحبِ کار؛ اگر هر
 * عضوی می‌توانست، کار را به هم پاس می‌دادند و هیچ‌کس مسئول نمی‌ماند.
 */
export async function referTask(
  actor: Actor,
  taskId: number,
  toUserId: number,
  note: string,
): Promise<number> {
  const task = await repo.getTask(taskId);
  if (!task) throw new NotFoundError();
  const project = await getProject(actor, task.projectId);
  await assertCanManageProject(actor, task.projectId);
  // ⚠️ با `actor` — مدیرِ بخشِ پروژه‌ها مثلِ بقیهٔ نوشتن‌ها معاف است (ممیزیِ ۲۰۲۶-۱۲).
  await assertNotFrozen(task.projectId, actor);

  // گیرنده باید عضو/کارفرمای همین پروژه یا یکی از مدیران باشد.
  const [members, clientIds, admins] = await Promise.all([
    repo.listMembers(task.projectId),
    repo.listClientIds(task.projectId),
    repo.adminCandidates(),
  ]);
  const allowed = new Set<number>([
    ...members.map((m) => m.userId),
    ...clientIds,
    ...admins.map((a) => a.userId),
  ]);
  if (!allowed.has(toUserId)) throw new ForbiddenError('task.refer.stranger');

  const before = task.assignedTo;
  if (before === toUserId) return task.projectId;

  /*
   * ⚠️ یک تراکنش (ممیزیِ ۲۰۲۶-۱۲): مسئولِ تازه، آزادشدنِ ادعای نقشِ قبلی و یادداشتِ ارجاع با هم؛
   * پیش از این خطای گامِ دوم تسک را ارجاع‌شده ولی بی‌ردِ ارجاع می‌گذاشت. `updatedBy` هم مهر می‌خورد
   * («آخرین ویرایش توسط» کهنه نماند).
   */
  const trimmed = note.trim();
  await db.transaction(async (tx) => {
    await tx.update(tasks)
      .set({ assignedTo: toUserId, updatedAt: new Date(), updatedBy: actor.id })
      .where(eq(tasks.id, taskId));
    // ادعای نقشِ صاحبِ قبلی آزاد می‌شود؛ صاحبِ تسک حالا شخصِ تازه است.
    if (before !== null) {
      await tx.update(taskRoles)
        .set({ claimedBy: null, updatedAt: new Date() })
        .where(and(eq(taskRoles.taskId, taskId), eq(taskRoles.claimedBy, before)));
    }
    // ردِ ارجاع در گفتگوی خودِ تسک می‌ماند، نه فقط در لاگِ ادمین.
    await tx.insert(comments).values({
      projectId: task.projectId,
      taskId,
      userId: actor.id,
      type: 'task_note',
      status: OPEN_STATUS,
      body: trimmed === '' ? 'ارجاع شد.' : trimmed,
    });
  });

  await audit(actor, 'task.refer', taskId, { assignedTo: before }, { assignedTo: toUserId, note: trimmed });

  if (toUserId !== actor.id) {
    await notify([toUserId], {
      type: 'task.assigned',
      title: 'تسکی به شما ارجاع شد',
      ...await taskNotice(taskId),
      taskId,
      url: `/projects/${task.projectId}?tab=tasks`,
    });
  }
  void project;
  return task.projectId;
}

/**
 * تگ‌های تسک از نوعِ درست‌اند؟/**
 * تگ‌های تسک از نوعِ درست‌اند؟
 *
 * ⚠️ `priorityTagId` پیش از این **هیچ** بررسی‌ای نداشت (فقط وضعیت داشت)، پس
 * هر شناسهٔ تگی — نقشِ عضو، دفتر، دستهٔ دفترکل — در جای اولویت می‌نشست و
 * نامش به‌عنوانِ اولویت به همهٔ بینندگان نشان داده می‌شد.
 */
async function assertTaskTags(input: TaskInput): Promise<void> {
  if (input.statusTagId !== null) {
    const tag = await repo.getTag(input.statusTagId);
    if (!tag || tag.type !== 'task_status') throw new NotFoundError();
  }
  if (input.priorityTagId !== null) {
    const tag = await repo.getTag(input.priorityTagId);
    if (!tag || tag.type !== 'task_priority') throw new NotFoundError();
  }
}

/** واقعیت‌های لازم برای `resolveAssignment`، از دیتابیس. */
async function resolveTaskAssignment(
  actor: Actor,
  projectId: number,
  canManage: boolean,
  input: TaskInput,
) {
  const [members, clientIds, roleTags, admins] = await Promise.all([
    repo.listMembers(projectId),
    repo.listClientIds(projectId),
    repo.memberRoleTags(),
    /**
     * ⚠️ مالک و ادمین‌ها — همان فهرستی که فرمِ تسک به مدیرِ پروژه نشان
     * می‌دهد (`getTaskFormOptions`). پیش از این فرم آنها را پیشنهاد می‌داد
     * ولی اینجا بی‌صدا دور ریخته می‌شدند و تسک بی‌مسئول ذخیره می‌شد.
     */
    canManage ? repo.adminCandidates() : Promise.resolve([]),
  ]);
  const viewer = await viewerContext(actor, projectId, canManage, members);

  return resolveAssignment(
    { assignedTo: input.assignedTo, roleTagIds: input.roleTagIds ?? [] },
    {
      // خودِ مدیر هم — همان فهرستِ `getTaskFormOptions` (۲.۴۴.۰).
      projectUserIds: new Set([
        ...members.map((m) => m.userId), ...clientIds, ...admins.map((a) => a.userId), ...(canManage ? [actor.id] : []),
      ]),
      memberRoleTagIds: new Set(roleTags.map((r) => r.id)),
      rolesOnly: !assignableToPeople(viewer),
    },
  );
}

/** ویرایشِ تسک. */
export async function updateTask(
  actor: Actor,
  taskId: number,
  input: TaskInput,
  /** رسانهٔ تازه برای توضیحِ تسک — به رسانهٔ قبلی اضافه می‌شود. */
  media: readonly UploadBlob[] = [],
): Promise<number> {
  const before = await repo.getTask(taskId);
  if (!before) throw new NotFoundError();
  await getProject(actor, before.projectId);
  const beforeRoleIds = (await db.select({ id: taskRoles.roleTagId }).from(taskRoles)
    .where(eq(taskRoles.taskId, taskId))).map((r) => r.id);

  /**
   * ⚠️ «مدیرِ پروژه **یا** سازندهٔ تسک» — پورتِ `may_edit` ِ نسخهٔ قبلی.
   * بدونِ شاخهٔ دوم، کارفرمایی که تازه اجازهٔ ساختِ تسک گرفته نمی‌توانست
   * غلطِ تایپیِ خودش را هم درست کند و ردیف تا ابد می‌ماند.
   */
  const canManage = await canManageProject(actor, before.projectId);
  if (!canManage && before.createdBy !== actor.id) {
    throw new ForbiddenError('projects.manage');
  }
  // ⚠️ پروژهٔ منجمد ویرایش نمی‌شود — این گارد اینجا **نبود**، برخلافِ حذف.
  await assertNotFrozen(before.projectId, actor);
  await assertTaskTags(input);
  /**
   * ⚠️ سازنده‌ای که مدیر نیست متنِ تسکش را ویرایش می‌کند، ولی وضعیتِ کاری که
   * به **دیگری** سپرده شده دستِ او نیست (۲.۳۹.۰) — همان قاعدهٔ `setTaskStatus`؛
   * وگرنه از راهِ فرمِ ویرایش دورش می‌زد.
   */
  if (input.statusTagId !== before.statusTagId && !(await mayChangeTaskStatus(actor, before, canManage))) {
    throw new ForbiddenError('task.status_not_yours');
  }

  const assignment = await resolveTaskAssignment(actor, before.projectId, canManage, input);
  const uploads = await storeUploads(actor, media);

  // همان قاعدهٔ ساخت: وابستگیِ باز، تسکِ نشروع را به صف می‌برد.
  const nextDependsOn = await validDependency(before.projectId, input.dependsOn ?? null, taskId);
  const nextStatus = statusForDependency(
    input.statusTagId,
    await dependencyDone(nextDependsOn),
    await repo.taskStatusTags(),
  );

  const nextUnitEntry = await validUnitEntry(before.projectId, input.unitEntryId);

  /*
   * ⚠️ انجام‌دهندگانِ **پیش از** ذخیره (۳.۱۶.۰). پیش از این بعد از نوشتن حساب می‌شد؛ برای تسکِ بی‌مسئولِ
   * مستقیم (نقشی یا بی‌صاحب) `taskDoerIds` همان مسئولِ تازه را برمی‌گرداند و او «تازه» به حساب نمی‌آمد —
   * سپردنِ چنین تسکی به یک نفر هرگز اعلانِ «تسک به شما محول شد» نمی‌فرستاد.
   */
  const beforeDoers = before.assignedTo ? [before.assignedTo] : await taskDoerIds(taskId);
  /**
   * ⚠️ سازنده‌ای که مدیر نیست، مسئول و «خصوصی» را دست نمی‌زند: اینها تصمیمِ مدیریتی‌اند و باز
   * گذاشتنشان همان دو رخنه‌ای بود که در ساخت بسته شد، فقط یک گام دیرتر.
   * همین مقدار برای اعلانِ «تسک به شما محول شد» هم به کار می‌رود (ممیزیِ ۲۰۲۶-۱۲): پیش از این
   * اعلان از `input.assignedTo` ساخته می‌شد و به کسی می‌رسید که اصلاً مسئول نشده بود.
   */
  const writtenAssignee = canManage ? assignment.assignedTo : before.assignedTo;

  await db.update(tasks).set({
    title: input.title,
    description: input.description,
    statusTagId: nextStatus,
    ...(nextUnitEntry !== undefined ? { unitEntryId: nextUnitEntry } : {}),
    priorityTagId: input.priorityTagId,
    assignedTo: writtenAssignee,
    dueDate: input.dueDate,
    startDate: taskStart(input.startDate !== undefined ? input.startDate : before.startDate, input.dueDate),
    dependsOn: nextDependsOn,
    isPrivate: canManage ? input.isPrivate : before.isPrivate,
    clientHidden: canManage && input.clientHidden !== undefined ? input.clientHidden : before.clientHidden,
    area: input.area !== undefined ? input.area.trim().slice(0, 120) : before.area,
    // زمانِ ویدئو فقط برای موردِ بازبینی معنا دارد.
    ...(before.reviewId !== null && input.reviewStart !== undefined
      ? normalizedTiming(input.reviewStart, input.reviewEnd ?? null)
      : {}),
    updatedBy: actor.id,
    updatedAt: new Date(),
  }).where(eq(tasks.id, taskId)).catch(async (error: unknown) => {
    await discardUploads(uploads);
    throw error;
  });
  await linkMedia(actor, { projectId: before.projectId, taskId }, uploads);

  /**
   * نقش‌های تسک — پورتِ `Tasks::set_roles()`: مجموعه جایگزین می‌شود ولی
   * `claimed_by` ِ نقش‌هایی که می‌مانند حفظ می‌شود (فقط تازه‌ها درج و رفته‌ها
   * حذف می‌شوند). تا پیش از این ویرایش هرگز `task_roles` را نمی‌نوشت: نقشِ
   * تسک بعد از ساخت غیرقابلِ تغییر بود و هر تیکِ فرمِ ویرایش بی‌صدا می‌افتاد.
   * ⚠️ فقط مدیر — نقش‌دهی تصمیمِ مدیریتی است، مثلِ مسئولِ مستقیم.
   */
  if (canManage) {
    const next = assignment.roleTagIds;
    await db.transaction(async (tx) => {
      if (next.length === 0) {
        await tx.delete(taskRoles).where(eq(taskRoles.taskId, taskId));
      } else {
        await tx.delete(taskRoles).where(and(eq(taskRoles.taskId, taskId), notInArray(taskRoles.roleTagId, next)));
        await tx.insert(taskRoles).values(next.map((roleTagId) => ({ taskId, roleTagId }))).onConflictDoNothing();
      }
    });
  }

  // نقش‌های پیشین هم در حالتِ قبل — تا جزئیاتِ رویداد تغییرِ نقش را نشان دهد.
  await audit(actor, 'task.update', before.projectId, { ...before, roleTagIds: beforeRoleIds }, input);

  /**
   * پورتِ `task_assignment_changed` — فقط کسانی که **تازه** مسئول شده‌اند.
   *
   * ⚠️ محاسبه روی «انجام‌دهندگان» است نه فقط `assigned_to`: تسکِ نقشی مسئولِ
   * مستقیم ندارد و برداشتنِ مسئولِ مستقیم عملاً کار را به صاحبانِ نقش
   * می‌سپارد. خودِ ویرایش‌کننده هم کنار می‌رود.
   */
  // ⚠️ از مقدارِ **واقعاً نوشته‌شده**، نه درخواست (ممیزیِ ۲۰۲۶-۱۲).
  const afterDoers = writtenAssignee ? [writtenAssignee] : await taskDoerIds(taskId);
  const fresh = assignmentDelta({
    after: afterDoers, before: beforeDoers, editorId: actor.id,
  });

  if (fresh.length > 0) {
    await notify(fresh, {
      type: 'task.assigned',
      title: 'تسک به شما محول شد',
      ...await taskNotice(before.id),
      taskId: before.id,
      url: `/projects/${before.projectId}?tab=tasks`,
    });
  }

  /**
   * ⚠️ ویرایش هم یک **تغییرِ وضعیت** است. تا امروز این خط نبود: مدیری که در
   * فرمِ ویرایش وضعیت را روی «نیاز به کار بیشتر» می‌گذاشت، تسک را برمی‌گرداند
   * ولی انجام‌دهنده هیچ اعلانی نمی‌گرفت — همان کار از منوی وضعیت اعلان داشت.
   * عنوان **جدید** در بدنه می‌رود، چون ممکن است همین‌جا عوض شده باشد.
   */
  await applyStatusEffects(actor, {
    id: taskId,
    projectId: before.projectId,
    title: input.title,
    before: before.statusTagId,
    after: nextStatus,
  });

  return before.projectId;
}

/**
 * ویرایشِ جزئیِ تسک (۳.۱۶.۰) — اولویت، مسئول یا ددلاین از روی فهرست/برد، تک‌تک یا گروهی.
 *
 * ⚠️ منطقِ تازه‌ای ندارد: حالتِ فعلیِ تسک خوانده، فقط فیلدهای داده‌شده عوض و همان `updateTask` صدا
 * زده می‌شود — پس همهٔ گاردها (مدیر یا سازنده، منجمد، مسئولِ مجاز، فقط-مدیر برای مسئول)، اعلانِ «تسک
 * به شما محول شد» و رویداد دقیقاً همان ویرایشِ کامل است. فیلدی که نیامده دست نمی‌خورد.
 * مسئولِ مستقیم ⇄ نقش: انتخابِ شخص نقش‌ها را برمی‌دارد (همان قاعدهٔ فرم)، «بی‌مسئول» نقش‌ها را نگه می‌دارد.
 */
export async function patchTask(
  actor: Actor,
  taskId: number,
  patch: { priorityTagId?: number | null; assignedTo?: number | null; dueDate?: string | null; startDate?: string | null },
): Promise<number> {
  const before = await repo.getTask(taskId);
  if (!before) throw new NotFoundError();
  const roleTagIds = (await db.select({ id: taskRoles.roleTagId }).from(taskRoles)
    .where(eq(taskRoles.taskId, taskId))).map((r) => r.id).filter((id): id is number => id !== null);
  const assignedTo = patch.assignedTo !== undefined ? patch.assignedTo : before.assignedTo;
  return updateTask(actor, taskId, {
    title: before.title,
    description: before.description,
    statusTagId: before.statusTagId,
    priorityTagId: patch.priorityTagId !== undefined ? patch.priorityTagId : before.priorityTagId,
    assignedTo,
    dueDate: patch.dueDate !== undefined ? (patch.dueDate || null) : before.dueDate,
    // بی `startDate` در وصله، شروعِ قبلی می‌ماند (و اگر بعد از ددلاینِ تازه افتاد پاک می‌شود).
    startDate: patch.startDate !== undefined ? (patch.startDate || null) : before.startDate,
    isPrivate: before.isPrivate,
    dependsOn: before.dependsOn,
    roleTagIds: patch.assignedTo !== undefined && assignedTo !== null ? [] : roleTagIds,
    clientHidden: before.clientHidden,
    area: before.area,
  });
}

/**
 * رسانه برای کلاینت — فقط آنچه گالری لازم دارد، با اجازهٔ حذفِ همین بیننده.
 * ⚠️ حذف همان قاعدهٔ `deleteAttachment` است: بارگذارنده یا مدیرِ بخشِ
 * پروژه‌ها، و نه روی پروژهٔ منجمد.
 */
export type MediaView = ReturnType<typeof shapeMedia>[number];
function shapeMedia(actor: Actor, items: readonly repo.MediaItem[], frozen: boolean) {
  const manager = canManageSection(actor, 'projects');
  return items.map((m) => ({
    id: m.id,
    fileId: m.fileId,
    kind: m.kind,
    mime: m.mime,
    size: m.size,
    name: m.name,
    canDelete: !frozen && (m.userId === actor.id || manager),
  }));
}

/**
 * ردیف‌های پیوستِ رسانهٔ تازه — داخلِ همان تراکنشِ یادداشت/کامنت وقتی هست.
 * ⚠️ `projectId` همیشه پر است تا حذف و «سبک‌کردنِ» پروژه این فایل‌ها را هم ببرند.
 */
async function linkMedia(
  actor: Actor,
  target: { projectId: number; taskId?: number | null; commentId?: number | null },
  uploads: readonly StoredUpload[],
  executor: Pick<typeof db, 'insert'> = db,
): Promise<void> {
  if (uploads.length === 0) return;
  try {
    await executor.insert(attachments).values(uploads.map((u) => ({
      projectId: target.projectId,
      taskId: target.taskId ?? null,
      commentId: target.commentId ?? null,
      fileId: u.fileId,
      kind: u.kind,
      userId: actor.id,
    })));
  } catch (error) {
    // داخلِ تراکنش، فراخوان پس می‌گیرد؛ بیرونش همین‌جا.
    if (executor === db) await discardUploads(uploads);
    throw error;
  }
}

/**
 * حذفِ تسک — نرم، نه سخت.
 * گفتگو و ساعتِ کاریِ مرتبط می‌مانند؛ حذفِ سخت آن‌ها را هم می‌برد.
 */
export async function deleteTask(actor: Actor, taskId: number): Promise<number> {
  const task = await repo.getTask(taskId);
  if (!task) throw new NotFoundError();
  await getProject(actor, task.projectId);
  /**
   * ⚠️ «مدیرِ پروژه **یا** سازنده» — همان قاعدهٔ `updateTask`. اگر فقط
   * مدیر می‌ماند، کارفرمایی که تسکِ اشتباهی ساخته راهی برای پس‌گرفتنش
   * نداشت.
   */
  if (!(await canManageProject(actor, task.projectId)) && task.createdBy !== actor.id) {
    throw new ForbiddenError('projects.manage');
  }
  await assertNotFrozen(task.projectId, actor);

  await db.update(tasks)
    .set({ deletedAt: new Date(), updatedBy: actor.id })
    .where(eq(tasks.id, taskId));

  await audit(actor, 'task.delete', task.projectId, task, null);
  /*
   * ⚠️ تسک‌هایی که در صفِ همین تسک بودند آزاد می‌شوند (ممیزیِ ۲۰۲۶-۱۲) — همان کارِ «تمام شدنِ»
   * وابستگی. پیش از این با حذف تا ابد «در نوبت» می‌ماندند. `dependsOn` پاک نمی‌شود تا تاریخچه
   * بماند؛ وابستگیِ حذف‌شده همه‌جا «بی‌وابستگی» حساب می‌شود (`repo.getTask` حذف‌شده نمی‌دهد).
   */
  await releaseDependents(actor, taskId, task.projectId);
  return task.projectId;
}

/**
 * برگرداندنِ تسکِ حذف‌شده (۳.۲۵.۰) — دکمهٔ «برگردان» ِ توستِ حذف.
 *
 * ⚠️ همان گاردِ حذف: مدیرِ پروژه یا سازنده، و پروژهٔ بایگانی/بسته نه. `repo.getTask`
 * تسکِ حذف‌شده را نمی‌دهد، پس ردیف مستقیم خوانده می‌شود — و فقط اگر واقعاً حذف شده.
 */
export async function restoreTask(actor: Actor, taskId: number): Promise<number> {
  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId));
  if (!task || !task.deletedAt) throw new NotFoundError();
  await getProject(actor, task.projectId);
  /**
   * ⚠️ مدیرِ پروژه همیشه؛ بقیه فقط تسکی که **خودشان** حذف کرده‌اند و همان روز. وگرنه سازنده
   * (مثلاً کارفرما) تسکی را که مدیر عمداً حذف کرده بود، هر وقت بعد برمی‌گرداند.
   */
  const manages = await canManageProject(actor, task.projectId);
  const ownRecentDelete = task.updatedBy === actor.id
    && Date.now() - task.deletedAt.getTime() < 24 * 60 * 60 * 1000;
  if (!manages && !ownRecentDelete) throw new ForbiddenError('projects.manage');
  await assertNotFrozen(task.projectId, actor);

  await db.update(tasks)
    .set({ deletedAt: null, updatedBy: actor.id, updatedAt: new Date() })
    .where(eq(tasks.id, taskId));

  await audit(actor, 'task.restore', task.projectId, null, task);
  return task.projectId;
}

/** یادداشتِ گفتگوی تسک. */
export async function addTaskNote(
  actor: Actor,
  taskId: number,
  body: string,
  media: readonly UploadBlob[] = [],
): Promise<number> {
  const task = await repo.getTask(taskId);
  if (!task) throw new NotFoundError();
  await getProject(actor, task.projectId);
  // ⚠️ پورتِ گاردِ یادداشت: دسترسیِ کاری + دیدنِ تسکِ خصوصی — نه هر بیننده‌ای.
  await assertCanInteractWithProject(actor, task.projectId);
  const [noteVisible] = filterVisibleFor(
    actor, [task], await canManageProject(actor, task.projectId), await isClientOnly(actor, task.projectId),
  );
  if (!noteVisible) throw new NotFoundError();
  await assertNotFrozen(task.projectId, actor);

  // ⚠️ یادداشتِ فقط‌عکس مجاز است — «این را ببین» با یک اسکرین‌شات.
  const text = body.trim();
  if (text === '' && media.length === 0) throw new ForbiddenError('note.empty');
  assertTextLength(text);
  await assertNoCommentBurst(actor.id);

  const uploads = await storeUploads(actor, media);
  await db.transaction(async (tx) => {
    const [note] = await tx.insert(comments).values({
      projectId: task.projectId,
      taskId,
      userId: actor.id,
      type: 'task_note',
      status: OPEN_STATUS,
      body: text,
    }).returning({ id: comments.id });
    await linkMedia(actor, { projectId: task.projectId, taskId, commentId: note!.id }, uploads, tx);
  }).catch(async (error: unknown) => {
    await discardUploads(uploads);
    throw error;
  });
  await audit(actor, 'task.note', task.projectId, null, { taskId });
  await notifyTaskNote(actor, task, text);
  return task.projectId;
}

/**
 * کامنتِ تازه روی تسک ← مسئولِ تسک (یا دارندگانِ نقشش) و سازنده‌اش (۲.۱۷.۱).
 * ⚠️ نویسنده خودش نمی‌گیرد؛ تسکِ «پنهان از کارفرما» به کارفرما نمی‌رسد (مگر به
 * خودش سپرده شده)؛ و شمارهٔ تسک در پیوندِ کارفرما نمی‌آید.
 */
async function notifyTaskNote(
  actor: Actor,
  task: { id: number; projectId: number; title: string; createdBy: number | null; assignedTo: number | null; clientHidden: boolean; number: number },
  text: string,
) {
  const ids = [...new Set([...(await taskDoerIds(task.id)), task.createdBy ?? 0])].filter((id) => id > 0 && id !== actor.id);
  const team: number[] = [];
  const clients: number[] = [];
  for (const id of ids) {
    const rel = await projectRelation(id, task.projectId);
    const clientOnly = rel.isClient && !rel.isMember;
    if (clientOnly && task.clientHidden && task.assignedTo !== id) continue;
    (clientOnly ? clients : team).push(id);
  }
  const base = {
    type: 'task_note',
    title: 'کامنتِ تازه روی تسک',
    body: '«{project}» — {text}',
    params: { project: task.title, text: text.slice(0, 140) || '🖼' },
  };
  if (team.length > 0) await notify(team, { ...base, url: `/projects/${task.projectId}?task=${task.number}` });
  if (clients.length > 0) await notify(clients, { ...base, url: `/projects/${task.projectId}?tab=tasks` });
}

/** جزئیاتِ یک تسک + گفتگویش — برای مودالِ تسک. */
export async function getTaskDetail(actor: Actor, taskId: number) {
  const task = await repo.getTaskFull(taskId);
  if (!task) throw new NotFoundError();
  await getProject(actor, task.projectId); // مجوزی یا عضویتی — هر دو راه.

  const canManage = await canManageProject(actor, task.projectId);
  // R-PROJ-14 — تسکِ خصوصی فقط برای سازنده، مسئول و مدیرانِ **همین پروژه**؛
  // و تسکِ پنهان از کارفرما نه برای کسی که فقط کارفرمای این پروژه است.
  const clientOnly = await isClientOnly(actor, task.projectId);
  const [visible] = filterVisibleFor(actor, [task], canManage, clientOnly);
  if (!visible) throw new NotFoundError();
  // یادداشت‌نویسی «کار کردن» است: همکارِ فقط‌خواندنی فرمش را نمی‌بیند.
  const canInteract = await canInteractWithProject(actor, task.projectId);
  const frozen = !canManageSection(actor, 'projects') && await isProjectFrozen(task.projectId);
  const [notes, roles, members, dependency, media] = await Promise.all([
    repo.taskNotes(taskId),
    repo.taskRolesFor([taskId]),
    repo.listMembers(task.projectId),
    task.dependsOn ? repo.getTask(task.dependsOn) : Promise.resolve(null),
    // رسانهٔ توضیح و همهٔ یادداشت‌ها — یک کوئری.
    repo.mediaFor({ taskIds: [taskId] }),
  ]);
  // «برمی‌دارم» در مودال (پورتِ `can_claim`): دارندگانِ هر نقش از اعضای پروژه.
  const holders = new Map<number, number[]>();
  for (const m of members) {
    if (m.roleTagId === null) continue;
    holders.set(m.roleTagId, [...(holders.get(m.roleTagId) ?? []), m.userId]);
  }
  const claimable = canClaimTask({
    assignedTo: task.assignedTo,
    roles: roles.filter((r) => r.roleTagId !== null).map((r) => ({ roleTagId: r.roleTagId!, claimedBy: r.claimedBy })),
    roleHolders: holders,
    userId: actor.id,
  });

  /**
   * ⚠️ این تنها مسیرِ خواندن بود که ماسکِ نام را **نداشت** — یعنی کارفرما
   * با بازکردنِ هر تسکی نامِ واقعیِ اعضا را می‌دید، دقیقاً همان چیزی که
   * `viewer-names` همه‌جای دیگر جلویش را می‌گیرد. مسئول، آخرین ویرایشگر و
   * نویسندهٔ هر یادداشت، هر سه.
   */
  const viewer = await viewerContext(actor, task.projectId, canManage, members);
  const mask = (id: number | null, name: string | null) =>
    (id === null || name === null ? name : nameForViewer(id, name, viewer));

  return {
    task: {
      ...task,
      // ⚠️ کارفرما شماره و کدِ پروژه را نمی‌بیند — همان قاعدهٔ فهرستِ تسک‌ها.
      number: clientOnly ? null : task.number,
      projectCode: clientOnly ? '' : task.projectCode,
      assigneeName: mask(task.assignedTo, task.assigneeName),
      updatedByName: mask(task.updatedBy, task.updatedByName),
    },
    /** رسانهٔ خودِ تسک (زیرِ توضیح) — رسانهٔ یادداشت‌ها کنارِ هر یادداشت است. */
    media: shapeMedia(actor, media.filter((m) => m.commentId === null), frozen),
    notes: notes.map((n) => ({
      ...n,
      userName: mask(n.userId, n.userName),
      media: shapeMedia(actor, media.filter((m) => m.commentId === n.id), frozen),
    })),
    roles: roles.map((r) => ({ ...r, claimedByName: mask(r.claimedBy, r.claimedByName) })),
    /** عنوانِ تسکِ وابسته — فقط اگر خودِ بیننده آن را می‌بیند. */
    dependsOnTitle: dependency && filterVisibleFor(actor, [dependency], canManage, clientOnly).length > 0 ? dependency.title : null,
    /**
     * ⚠️ پروژهٔ منجمد (بایگانی/لغو/توقف) برای **این بیننده** — همان قاعدهٔ
     * `assertNotFrozen`: مدیرِ سراسری مستثناست. پیش از این مودال دکمه‌های
     * ویرایش/حذف/وضعیت را نشان می‌داد و کلیک به خطای سرور می‌خورد.
     */
    claimable: claimable && canInteract && !frozen,
    canManage: canManage && !frozen,
    /**
     * ویرایش و حذف — مدیرِ پروژه **یا سازندهٔ تسک** (`may_edit`)، همان گاردِ
     * `updateTask`/`deleteTask`. ⚠️ پیش از این دکمه‌ها فقط با `canManage` دیده
     * می‌شدند و قاعدهٔ سرور برای سازنده (کارفرما یا عضو) در UI مرده بود.
     */
    canEdit: (canManage || task.createdBy === actor.id) && !frozen,
    canInteract: canInteract && !frozen,
    /** وضعیت فقط برای صاحبِ کار یا مدیر (۲.۳۹.۰). */
    canSetStatus: canInteract && !frozen && canSetTaskStatus({
      userId: actor.id,
      managesProject: canManage,
      assignedTo: task.assignedTo,
      createdBy: task.createdBy,
      roles,
      userRoleTagIds: members.filter((m) => m.userId === actor.id && m.roleTagId !== null).map((m) => m.roleTagId!),
    }),
  };
}

/** کتابخانهٔ QA + آنچه روی این پروژه اعمال شده — فرمِ «افزودن چک‌لیست». */
export async function getQaForm(actor: Actor, projectId: number) {
  await getProject(actor, projectId);
  await assertCanManageProject(actor, projectId);

  const [library, applied, roles] = await Promise.all([
    repo.qaLibrary(),
    repo.appliedQaItemIds(projectId),
    repo.memberRoleTags(),
  ]);

  return { library, appliedIds: [...applied], roles };
}

/**
 * اعمالِ چک‌لیستِ QA بر نقش‌های انتخاب‌شده.
 * قاعده‌هایش در `planQaApply` است و تست دارد.
 */
export async function applyQa(actor: Actor, projectId: number, audiences: QaAudience[]) {
  const project = await getProject(actor, projectId);
  await assertCanManageProject(actor, projectId);

  const [library, applied, primaryClientId, statusTags] = await Promise.all([
    repo.qaLibrary(),
    repo.appliedQaItemIds(projectId),
    // کارفرمای اصلی = قدیمی‌ترین انتساب — نه کوچک‌ترین شناسهٔ کاربر.
    repo.primaryClientId(projectId),
    repo.taskStatusTags(),
  ]);
  /**
   * ⚠️ تسکی که از آیتمِ QA ساخته می‌شود هم مثلِ هر تسکِ دیگر با «شروع نشده»
   * شروع می‌شود. پیش از این بی‌وضعیت درج می‌شد: در تختهٔ کانبان هیچ ستونی
   * نداشت و در فهرست چیپِ «بدون وضعیت» می‌گرفت.
   */
  const defaultStatus = defaultTaskStatusId(statusTags);

  const plan = planQaApply(library, audiences, {
    appliedItemIds: applied,
    primaryClientId,
  });
  if (plan.entries.length === 0) return { added: 0, tasks: 0 };

  await db.transaction(async (tx) => {
    for (const entry of plan.entries) {
      if (entry.kind === 'checklist') {
        await tx.insert(projectQa).values({
          projectId,
          qaItemId: entry.item.id,
          roleTagId: entry.item.roleTagId > 0 ? entry.item.roleTagId : null,
          title: entry.item.title,
          // ⚠️ توضیح هم کپی می‌شود — مسیرِ تسک‌ساز همیشه می‌کرد، این یکی نه.
          description: entry.item.description,
          isDone: false,
        });
        continue;
      }

      const rows = await tx.insert(tasks).values({
        projectId,
        title: entry.item.title,
        description: entry.item.description,
        createdBy: actor.id,
        assignedTo: entry.kind === 'client_task' ? entry.assignUserId : null,
        statusTagId: defaultStatus,
        scope: project.scope,
        // ⚠️ ردِ آیتمِ مبدأ — بدونِ آن، اعمالِ دوبارهٔ همین نقش تسکِ تکراری
        // می‌سازد، چون آیتمِ تسک‌ساز در «قبلاً اعمال‌شده» دیده نمی‌شود.
        qaItemId: entry.item.id,
      }).returning({ id: tasks.id });

      // تسکِ نقشی به **نقش** تخصیص می‌یابد، نه به شخص.
      if (entry.kind === 'task') {
        await tx.insert(taskRoles).values({ taskId: rows[0]!.id, roleTagId: entry.assignRoleTagId });
      }
    }
  });

  /**
   * ⚠️ شمارِ **تسک‌ها** جدا برمی‌گردد: آیتمِ تسک‌ساز کارِ واقعی روی تختهٔ
   * پروژه می‌سازد و کاربر باید بداند چند تا. پیامِ «۳ آیتم اعمال شد» این را
   * نمی‌گفت و تسک‌ها بی‌صدا ظاهر می‌شدند.
   */
  const taskCount = plan.entries.filter((e) => e.kind !== 'checklist').length;
  await audit(actor, 'qa.apply', projectId, null, { audiences, added: plan.entries.length, tasks: taskCount });
  return { added: plan.entries.length, tasks: taskCount };
}

/** تیکِ آیتمِ چک‌لیست — «انجام‌شده توسط X» فقط هنگامِ تیک‌زدن مهر می‌خورد. */
export async function toggleQaItem(actor: Actor, qaId: number) {
  const row = await repo.getProjectQa(qaId);
  if (!row) throw new NotFoundError();
  await getProject(actor, row.projectId);

  /**
   * پورتِ `handle_qa_toggle` — سه راه، به همان ترتیب:
   *   ۱. مدیرِ پروژه (سراسری یا پروژه‌محور)
   *   ۲. عضوی که **همان نقش** را روی این پروژه دارد
   *   ۳. آیتمِ کارفرمایی (سنتینلِ ۰) و کاربر کارفرمای همین پروژه است
   *
   * ⚠️ پیش از این فقط راهِ ۱ بود — یعنی نه عضو می‌توانست چک‌لیستِ نقشِ
   * خودش را تیک بزند نه کارفرما آیتمِ کارفرمایی را؛ کلِ قابلیتِ
   * «QA ِ کارفرما» (R-QA-02) عملاً خاموش بود.
   */
  const allowed = await canManageProject(actor, row.projectId)
    || await (async () => {
      const relation = await projectRelation(actor.id, row.projectId);
      // ⚠️ سنتینلِ کارفرما (۰) هنگامِ ذخیره به NULL نگاشت می‌شود — ردیفِ
      // بی‌نقش یعنی آیتمِ کارفرمایی، نه آیتمِ بی‌صاحب.
      if (row.roleTagId === null) return relation.isClient;
      return relation.roleTagIds.includes(row.roleTagId);
    })();
  if (!allowed) throw new ForbiddenError('qa.toggle');
  // ⚠️ پروژهٔ بایگانی/متوقف/لغوشده تیکِ چک‌لیست هم نمی‌پذیرد — همان گاردِ بقیهٔ نوشتن‌ها.
  await assertNotFrozen(row.projectId, actor);

  const next = qaToggle(row.isDone);
  await db.update(projectQa).set({
    isDone: next.isDone,
    doneBy: next.stampDoer ? actor.id : null,
    doneAt: next.stampDoer ? new Date() : null,
    updatedAt: new Date(),
  }).where(eq(projectQa.id, qaId));

  await audit(actor, 'qa.toggle', row.projectId, row.isDone, next.isDone);
  return row.projectId;
}

/**
 * تأییدِ پیشنهادِ مناقصه.
 * برندهٔ قبلیِ همان نقش کنار می‌رود و برندهٔ نو روی پروژه ساین می‌شود.
 */
export async function approveBid(actor: Actor, bidId: number) {
  const bid = await repo.getBid(bidId);
  if (!bid) throw new NotFoundError();
  const project = await getProject(actor, bid.projectId);
  await assertCanManageProject(actor, bid.projectId);
  /**
   * ⚠️ تأیید یعنی نوشتنِ `agreedAmount` ِ عضو از مبلغِ پیشنهاد — همان مرزِ
   * ویرایشِ مبلغِ تیم. مدیرِ پروژه/دفتر پیشنهاد را می‌بیند ولی تأیید نمی‌کند.
   */
  if (!canEditTeamMoney(actor)) throw new ForbiddenError('tender.money');

  const [allBids, statusGroup] = await Promise.all([
    repo.projectBids(bid.projectId),
    repo.projectStatusGroup(bid.projectId),
  ]);
  const plan = planApproveBid(bid, allBids, {
    isOpen: tenderIsOpen(project.isTender, statusGroup),
    projectCurrencyId: project.currencyId,
  });

  if (plan.action === 'locked') throw new ForbiddenError('tender.closed');
  if (plan.action === 'noop') return { changed: false };

  // پورتِ `approve` → `add_member`: عضوِ غیرفعال امضا نمی‌شود؛ تازه‌وارد خبردار می‌شود.
  const [inactive, membersBefore] = await Promise.all([repo.inactiveUserIds(), repo.listMembers(bid.projectId)]);
  if (inactive.has(plan.sign.userId)) throw new ForbiddenError('member.inactive');
  const wasMember = membersBefore.some((m) => m.userId === plan.sign.userId);

  await db.transaction(async (tx) => {
    if (plan.unseat) {
      await tx.delete(projectMembers).where(and(
        eq(projectMembers.projectId, bid.projectId),
        eq(projectMembers.userId, plan.unseat.userId),
        eq(projectMembers.roleTagId, bid.roleTagId),
      ));
      await tx.update(tenderBids)
        .set({ status: 'pending', updatedAt: new Date() })
        .where(eq(tenderBids.id, plan.unseat.bidId));
    }

    await tx.insert(projectMembers).values({
      projectId: bid.projectId,
      userId: plan.sign.userId,
      roleTagId: plan.sign.roleTagId,
      agreedAmount: plan.sign.amount,
      unitRate: '0',
      currencyId: plan.sign.currencyId,
    }).onConflictDoUpdate({
      target: [projectMembers.projectId, projectMembers.userId, projectMembers.roleTagId],
      // پورتِ `add_member`: همان (کاربر، نقش) ادغام می‌شود و فقط مبلغِ **بزرگ‌تر** می‌نشیند.
      set: {
        agreedAmount: sql`greatest(${projectMembers.agreedAmount}::numeric, excluded.agreed_amount::numeric)`,
        currencyId: plan.sign.currencyId,
        updatedAt: new Date(),
      },
    });

    await tx.update(tenderBids)
      .set({ status: 'approved', updatedAt: new Date() })
      .where(eq(tenderBids.id, bidId));
  });

  await audit(actor, 'bid.approve', bid.projectId, plan.unseat, plan.sign);

  // پورتِ `project_signed` در `add_member`: برندهٔ تازه‌وارد خبردار می‌شود.
  if (!wasMember && plan.sign.userId !== actor.id) {
    const role = (await roleNamesOf([plan.sign.roleTagId])).get(plan.sign.roleTagId) ?? '';
    await notify([plan.sign.userId], signedNotice(bid.projectId, project.title, { client: false, role }));
  }
  return { changed: true };
}

/** پس‌گرفتنِ پیشنهاد — اگر برنده بود، عضویتش هم برداشته می‌شود. */
export async function withdrawBid(actor: Actor, bidId: number) {
  const bid = await repo.getBid(bidId);
  if (!bid) throw new NotFoundError();
  await getProject(actor, bid.projectId);
  await assertCanManageProject(actor, bid.projectId);
  // ⚠️ مدیر فقط **برنده** را پس می‌گیرد («حذفِ برنده»)؛ پیشنهادِ در انتظارِ دیگران دستِ خودشان است.
  if (bid.status !== 'approved') throw new ForbiddenError('bid.not_winner');

  const plan = planWithdrawBid(bid);

  await db.transaction(async (tx) => {
    if (plan.unsign) {
      await tx.delete(projectMembers).where(and(
        eq(projectMembers.projectId, bid.projectId),
        eq(projectMembers.userId, bid.userId),
        eq(projectMembers.roleTagId, bid.roleTagId),
      ));
    }
    await tx.update(tenderBids)
      .set({ status: plan.nextStatus, updatedAt: new Date() })
      .where(eq(tenderBids.id, bidId));
  });

  await audit(actor, 'bid.withdraw', bid.projectId, bid.status, plan.nextStatus);
  return { unsigned: plan.unsign };
}

/**
 * سبک‌سازیِ پروژه.
 *
 * ⚠️ برگشت‌ناپذیر است و فقط روی پروژهٔ **بایگانی‌شده** اجازه دارد (R-PROJ-06).
 * جزئیات پاک می‌شود ولی **پول و پیوندهای انسانی می‌مانند** — و پیش از پاک‌کردن،
 * یک عکسِ لحظه‌ای از مجموع‌ها ثبت می‌شود.
 */
export async function lightenProject(actor: Actor, projectId: number) {
  assertCanManage(actor, 'projects');
  const project = await getProject(actor, projectId);

  assertCanLighten({ isArchived: project.isArchived, lightenSummary: project.lightenSummary });

  // ۱) عکسِ لحظه‌ای **پیش از** پاک‌شدنِ جزئیات — وگرنه ساعت صفر می‌افتاد.
  const totals = await repo.lightenTotals(projectId);
  const summary: LightenSummary = {
    minutes: totals.minutes,
    price: project.price,
    currencyId: project.currencyId,
    clientPaidEur: totals.clientPaidEur,
    memberPaidEur: totals.memberPaidEur,
    lightenedAt: new Date().toISOString(),
    wasTender: project.isTender,
  };

  const orphanFileIds: number[] = [];
  await db.transaction(async (tx) => {
    /**
     * ⚠️ فایل‌های همهٔ پیوست‌ها — فایل‌های پروژه، رسانهٔ تسک و کامنت، و پیوستِ
     * بازبینی — **پیش از** پاک‌کردنِ تسک و کامنت و بازبینی جمع می‌شوند. ردیفِ
     * پیوستِ تسک/کامنت/بازبینی با حذفِ مادرش (cascade) می‌رفت و شناسهٔ فایلش
     * همراهش؛ فایلِ فیزیکی در باکت یتیم می‌ماند و سبک‌سازی جایی آزاد نمی‌کرد.
     * همهٔ این ردیف‌ها `project_id` دارند، پس یک کوئری کافی است.
     */
    orphanFileIds.push(...(await tx.select({ fileId: attachments.fileId }).from(attachments)
      .where(eq(attachments.projectId, projectId))).map((a) => a.fileId).filter((id): id is number => id !== null));

    const taskIds = await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.projectId, projectId));
    if (taskIds.length > 0) {
      await tx.delete(taskRoles).where(inArray(taskRoles.taskId, taskIds.map((t) => t.id)));
    }
    await tx.delete(tasks).where(eq(tasks.projectId, projectId));
    await tx.delete(comments).where(eq(comments.projectId, projectId));
    // بازبینی‌ها هم جزئیاتِ پروژه‌اند (عنوان، یادداشت، پیوند، مخاطب) — با تسک‌هایشان می‌روند.
    await tx.delete(reviews).where(eq(reviews.projectId, projectId));
    await tx.delete(projectQa).where(eq(projectQa.projectId, projectId));
    await tx.delete(attachments).where(eq(attachments.projectId, projectId));
    await tx.delete(timelogs).where(eq(timelogs.projectId, projectId));
    await tx.delete(tenderBids).where(eq(tenderBids.projectId, projectId));
    // گروهِ گفتگوی پروژه هم — سبک‌سازی یعنی آزاد کردنِ جا؛ پیام‌ها هم دادهٔ سنگین‌اند.
    await deleteProjectGroupsTx(tx, projectId);

    // پرچمِ مناقصه و نقش‌ها/اعلام‌شده‌ها پاک می‌شوند تا پروژهٔ سبک‌شده نشان و تبِ
    // مناقصه نداشته باشد و مناقصهٔ دوباره از نو اعلام شود؛ خاطره‌اش در `wasTender` می‌ماند.
    await tx.update(projects)
      .set({ lightenSummary: summary, isTender: false, tenderRoles: null, tenderAnnounced: null, updatedAt: new Date() })
      .where(eq(projects.id, projectId));
  });

  await removeFiles(orphanFileIds);
  await audit(actor, 'project.lighten', projectId, null, summary);
  return summary;
}

/* ------------------------------------------------------------------ *
 * برداشتنِ تسک
 * ------------------------------------------------------------------ */

/**
 * برداشتنِ تسکِ نقشی.
 *
 * ⚠️ قاعده در `canClaimTask` است و ظرافتش این است: اگر تنها دارندهٔ آن نقش
 * شمایید، «برداشتن» بی‌معناست. اینجا فقط داده را جمع می‌کنیم و تصمیم را به
 * دامنه می‌سپاریم — تا گاردِ صفحه و گاردِ سرور یک منطق داشته باشند.
 */
export async function claimTask(actor: Actor, taskId: number) {
  const task = await repo.getTask(taskId);
  if (!task) throw new ForbiddenError('task.not_found');

  // گاردِ دسترسیِ پروژه، همان‌جا که بقیهٔ کارهای تسک گارد می‌شوند.
  await getProjectDetail(actor, task.projectId);

  const [roleRows, memberRows] = await Promise.all([
    db.select({ roleTagId: taskRoles.roleTagId, claimedBy: taskRoles.claimedBy })
      .from(taskRoles).where(eq(taskRoles.taskId, taskId)),
    db.select({ roleTagId: projectMembers.roleTagId, userId: projectMembers.userId })
      .from(projectMembers).where(eq(projectMembers.projectId, task.projectId)),
  ]);

  const roleHolders = new Map<number, number[]>();
  for (const m of memberRows) {
    if (m.roleTagId === null) continue;
    roleHolders.set(m.roleTagId, [...(roleHolders.get(m.roleTagId) ?? []), m.userId]);
  }

  // ⚠️ پروژهٔ منجمد برداشتن هم نمی‌پذیرد (`block_if_frozen` روی `ajax_claim_task`).
  await assertNotFrozen(task.projectId, actor);

  const roleTagIds = claimableRoleIds({
    assignedTo: task.assignedTo ?? null,
    roles: roleRows.map((r) => ({ roleTagId: r.roleTagId, claimedBy: r.claimedBy })),
    roleHolders,
    userId: actor.id,
  });

  if (roleTagIds.length === 0) throw new ForbiddenError('task.not_claimable');

  /**
   * ⚠️ **هر** نقشِ بازی که کاربر دارد برداشته می‌شود و تسک نقشی **می‌ماند**
   * (`assigned_to` دست نمی‌خورد) — پورتِ `Tasks::claim()`. پیش از این یک نقش
   * برداشته و `assignedTo` ست می‌شد: تسکِ چندنقشه یک‌نفره می‌شد و صاحبانِ
   * نقش‌های دیگر تسک و اعلانش را از دست می‌دادند.
   */
  /*
   * ⚠️ مسابقه (ممیزیِ ۲۰۲۶-۱۲): دو نفر هم‌زمان «برداشتن» می‌زدند، هر دو نقش را باز می‌دیدند و دومی
   * برداشتنِ اولی را بی‌صدا رونویسی می‌کرد. حالا فقط ردیفی که **هنوز** برداشته نشده نوشته می‌شود و
   * اگر هیچ ردیفی نماند، «قابلِ برداشتن نیست».
   */
  const claimed = await db.transaction(async (tx) => {
    const rows = await tx.update(taskRoles).set({ claimedBy: actor.id, updatedAt: new Date() })
      .where(and(
        eq(taskRoles.taskId, taskId),
        inArray(taskRoles.roleTagId, roleTagIds),
        isNull(taskRoles.claimedBy),
      ))
      .returning({ roleTagId: taskRoles.roleTagId });
    if (rows.length === 0) return [];
    await tx.update(tasks).set({ updatedAt: new Date(), updatedBy: actor.id })
      .where(eq(tasks.id, taskId));
    return rows.map((r) => r.roleTagId);
  });
  if (claimed.length === 0) throw new ForbiddenError('task.not_claimable');

  await audit(actor, 'task.claim', taskId, null, { roleTagIds: claimed });
  return claimed[0]!;
}

/* ------------------------------------------------------------------ *
 * مناقصه از سمتِ عضو
 * ------------------------------------------------------------------ */

/**
 * نمای مناقصه برای عضو: نقش‌های بازِ او + پیشنهادِ فعلی‌اش.
 * ⚠️ فقط پیشنهادِ **خودش** را می‌بیند؛ دیدنِ قیمتِ رقبا یعنی مناقصهٔ بی‌معنا.
 */
export async function getMemberTender(actor: Actor, projectId: number) {
  await getProjectDetail(actor, projectId); // گاردِ دسترسی
  /**
   * ⚠️ ردیفِ خام، نه `detail.project`: سقفِ نقش‌ها در جزئیات برای عضو ماسک
   * می‌شود، ولی عضوِ پیشنهاددهنده سقفِ **نقش‌های بازِ خودش** را لازم دارد
   * (همان رفتارِ قبلیِ فرمِ پیشنهاد).
   */
  const project = await repo.getProject(projectId);
  if (!project || !project.isTender) return null;

  const roles = (project.tenderRoles ?? {}) as Record<string, string | null>;
  const roleIds = Object.keys(roles).map(Number).filter(Number.isInteger);
  if (roleIds.length === 0) return null;

  const [myTags, bids, statusGroup] = await Promise.all([
    db.select({ tagId: tagRelations.tagId }).from(tagRelations)
      .where(and(eq(tagRelations.objectType, 'user'), eq(tagRelations.objectId, actor.id))),
    repo.listBids(projectId),
    repo.projectStatusGroup(projectId),
  ]);

  const awarded = bids.filter((b) => b.status === 'approved');
  const open = openRolesForUser({
    isTender: true,
    tenderRoleIds: roleIds,
    userRoleTagIds: myTags.map((t) => t.tagId),
    awardedRoleIds: awarded.map((b) => b.roleTagId).filter((r): r is number => r !== null),
  });

  const tagRows = roleIds.length === 0 ? [] : await db
    .select({ id: tags.id, name: tagName(await currentLocale()) }).from(tags).where(inArray(tags.id, roleIds));
  const roleNameOf = new Map(tagRows.map((t) => [t.id, t.name]));

  const mine = bids.filter((b) => b.userId === actor.id);

  return {
    isOpen: tenderIsOpen(true, statusGroup),
    /** نقش‌هایی که این کاربر برنده شده — پیامِ تبریک. */
    wonRoles: mine
      .filter((b) => b.status === 'approved')
      .map((b) => roleNameOf.get(b.roleTagId ?? 0) ?? `#${b.roleTagId}`),
    openRoles: open.map((rid) => {
      const own = mine.find((b) => b.roleTagId === rid);
      return {
        roleTagId: rid,
        roleName: roleNameOf.get(rid) ?? `#${rid}`,
        cap: roles[String(rid)] ?? null,
        myAmount: own?.amount ?? '',
        myNote: own?.note ?? '',
        hasBid: Boolean(own),
      };
    }),
    currencyId: project.currencyId,
  };
}

/**
 * ثبت یا به‌روزرسانیِ پیشنهاد.
 *
 * ⚠️ سقف و بازبودنِ مناقصه **سمتِ سرور** دوباره بررسی می‌شوند؛ `max` ِ فرم
 * فقط راهنمای کاربر است و با ابزارِ توسعه‌دهنده دور زده می‌شود.
 *
 * ⚠️ از مسیرِ **مناقصه‌گر** می‌خواند، نه مسیرِ عضو: پیشنهاددهنده معمولاً
 * عضوِ پروژه **نیست** و مسیرِ عضو گاردِ عضویت دارد. اولین نسخه همین را
 * اشتباه کرده بود و غیرعضو اصلاً نمی‌توانست پیشنهاد بدهد — یعنی خودِ
 * قابلیت کار نمی‌کرد.
 */
export async function submitBid(
  actor: Actor,
  input: { projectId: number; roleTagId: number; amount: string; note: string },
) {
  const bidder = await getBidderView(actor, input.projectId);
  if (!bidder) throw new ForbiddenError('tender.not_available');
  const view = bidder.bid;

  const role = view.openRoles.find((r) => r.roleTagId === input.roleTagId);
  if (!role) throw new BidError('role_closed');

  const rejection = validateBid({
    amount: input.amount,
    cap: role.cap,
    roleIsAwarded: false,
    tenderIsOpen: view.isOpen,
  });
  const currencyRows = await db.select({ currencyId: projects.currencyId, code: currencies.code })
    .from(projects)
    .leftJoin(currencies, eq(currencies.id, projects.currencyId))
    .where(eq(projects.id, input.projectId));
  // پورتِ افزونه: خطای سقف، خودِ سقف را می‌گوید («حداکثر قیمت مجاز … است»).
  if (rejection) throw new BidError(rejection, rejection === 'over_cap'
    ? { cap: String(role.cap), currencyCode: currencyRows[0]?.code ?? '' }
    : undefined);

  const existing = await db.select({ id: tenderBids.id }).from(tenderBids)
    .where(and(
      eq(tenderBids.projectId, input.projectId),
      eq(tenderBids.userId, actor.id),
      eq(tenderBids.roleTagId, input.roleTagId),
    ));

  if (existing[0]) {
    /**
     * ⚠️ ثبتِ دوباره = پیشنهادِ تازه: وضعیت به «در انتظار» برمی‌گردد — پورتِ
     * `Bids::submit()`. پیش از این فقط مبلغ و توضیح عوض می‌شد و پیشنهاددهنده‌ای
     * که پس گرفته بود، «پس‌گرفته» می‌ماند: نامرئی برای مدیر، ولی فرم می‌گفت
     * «ثبت شد».
     */
    await db.update(tenderBids)
      .set({ amount: input.amount, note: input.note.slice(0, 500), status: 'pending', updatedAt: new Date() })
      .where(eq(tenderBids.id, existing[0].id));
    await audit(actor, 'bid.update', existing[0].id, null, input);
    return existing[0].id;
  }

  const rows = await db.insert(tenderBids).values({
    projectId: input.projectId,
    userId: actor.id,
    roleTagId: input.roleTagId,
    amount: input.amount,
    currencyId: currencyRows[0]?.currencyId ?? null,
    note: input.note.slice(0, 500),
  }).returning({ id: tenderBids.id });

  await audit(actor, 'bid.submit', rows[0]!.id, null, input);
  return rows[0]!.id;
}

export class BidError extends Error {
  constructor(
    public readonly reason: BidRejection,
    /** سقفِ نقش برای پیامِ «حداکثر قیمت مجاز …». */
    public readonly detail?: { cap: string; currencyCode: string },
  ) {
    super(reason);
    this.name = 'BidError';
  }
}

/**
 * نمای **محدودِ** مناقصه‌گر — کسی که عضوِ پروژه نیست ولی نقشِ بازی دارد.
 *
 * ⚠️ این تنها راهی است که یک غیرعضو به پروژه دسترسی پیدا می‌کند، و عمداً
 * تنگ است: عنوان و توضیحِ پروژه، **فقط تسک‌های نقشِ خودش** (فقط‌خواندنی)،
 * فایل‌ها، و فرمِ پیشنهاد. نه کامنت، نه مالی، نه اعضا، نه تسکِ بقیه —
 * وگرنه هر کسی با یک تگِ نقش می‌توانست داخلِ پروژه‌های شرکت را ببیند.
 */
/**
 * آیا این کاربر مناقصه‌گرِ این پروژه است؟ — همان شرطِ نمای مناقصه‌گر: پروژه
 * مناقصه است، در دامنهٔ او، و نقشِ بازی برای او دارد یا از قبل پیشنهاد داده.
 * گیتِ فایل برای پیوست‌های پروژه از همین استفاده می‌کند.
 */
export async function isTenderBidder(actor: Actor, projectId: number): Promise<boolean> {
  return (await bidderContext(actor, projectId)) !== null;
}

async function bidderContext(actor: Actor, projectId: number) {
  const rows = await db
    .select({
      id: projects.id,
      title: projects.title,
      description: projects.description,
      scope: projects.scope,
      isTender: projects.isTender,
      tenderRoles: projects.tenderRoles,
      currencyId: projects.currencyId,
      // سرِ نمای مناقصه‌گر — تصویرِ شاخص و وضعیت (dash-3 #44).
      thumbnailFileId: projects.thumbnailFileId,
      statusName: tagName(await currentLocale()),
      statusColor: tags.color,
    })
    .from(projects)
    .leftJoin(tags, eq(tags.id, projects.statusTagId))
    .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)));

  const project = rows[0];
  if (!project || !project.isTender) return null;
  if (!canSeeScope(actor, project.scope)) return null;

  const roleIds = Object.keys((project.tenderRoles ?? {}) as Record<string, unknown>)
    .map(Number).filter(Number.isInteger);
  if (roleIds.length === 0) return null;

  const [myTags, bids, statusGroup] = await Promise.all([
    db.select({ tagId: tagRelations.tagId }).from(tagRelations)
      .where(and(eq(tagRelations.objectType, 'user'), eq(tagRelations.objectId, actor.id))),
    repo.listBids(projectId),
    repo.projectStatusGroup(projectId),
  ]);

  const open = openRolesForUser({
    isTender: true,
    tenderRoleIds: roleIds,
    userRoleTagIds: myTags.map((t) => t.tagId),
    awardedRoleIds: bids.filter((b) => b.status === 'approved')
      .map((b) => b.roleTagId).filter((r): r is number => r !== null),
  });

  const mine = bids.filter((b) => b.userId === actor.id);
  if (open.length === 0 && mine.length === 0) return null;
  return { project, roleIds, bids, statusGroup, open, mine };
}

export async function getBidderView(actor: Actor, projectId: number) {
  const context = await bidderContext(actor, projectId);
  if (!context) return null;
  const { project, roleIds, bids, statusGroup, open, mine } = context;
  const bidPriority = alias(tags, 'bidder_priority_tag');

  // تسک‌هایی که نقششان با نقشِ بازِ این کاربر می‌خورد — نه بیشتر.
  const scopedTasks = open.length === 0 ? [] : await db
    .selectDistinct({
      id: tasks.id,
      title: tasks.title,
      description: tasks.description,
      // چیپِ اولویت روی کارتِ تسکِ مناقصه‌گر (dash-2 #156).
      priorityName: tagName(await currentLocale(), bidPriority),
      priorityColor: bidPriority.color,
    })
    .from(tasks)
    .innerJoin(taskRoles, eq(taskRoles.taskId, tasks.id))
    .leftJoin(bidPriority, eq(bidPriority.id, tasks.priorityTagId))
    .where(and(
      eq(tasks.projectId, projectId),
      isNull(tasks.deletedAt),
      // ⚠️ تسکِ خصوصی به مناقصه‌گر هم نشان داده نمی‌شود.
      eq(tasks.isPrivate, false),
      inArray(taskRoles.roleTagId, open),
    ));

  const tagRows = await db.select({ id: tags.id, name: tagName(await currentLocale()) })
    .from(tags).where(inArray(tags.id, roleIds));
  const roleNameOf = new Map(tagRows.map((t) => [t.id, t.name]));
  const roles = (project.tenderRoles ?? {}) as Record<string, string | null>;

  /**
   * همهٔ نقش‌های مناقصه با سقف — و «واگذار شد» برای نقشی که به دیگری رسیده
   * (dash-2 #159). ⚠️ نامِ برنده نمی‌آید؛ مناقصه‌گر فقط می‌فهمد نقش دیگر باز نیست.
   */
  const awardedTo = new Map(bids.filter((b) => b.status === 'approved').map((b) => [b.roleTagId, b.userId]));
  const allRoles = roleIds.map((rid) => ({
    roleTagId: rid,
    roleName: roleNameOf.get(rid) ?? `#${rid}`,
    cap: roles[String(rid)] ?? null,
    state: !awardedTo.has(rid) ? 'open' as const : awardedTo.get(rid) === actor.id ? 'mine' as const : 'awarded' as const,
  }));

  return {
    project: {
      id: project.id, title: project.title, description: project.description,
      thumbnailFileId: project.thumbnailFileId, statusName: project.statusName, statusColor: project.statusColor,
    },
    roles: allRoles,
    tasks: scopedTasks,
    // ⚠️ مناقصه‌گر عضوِ پروژه نیست — نامِ بارگذارنده‌ها (اعضای تیم) را نمی‌گیرد.
    files: (await repo.listAttachments(projectId)).map((f) => ({ ...f, uploaderName: null })),
    bid: {
      projectId,
      isOpen: tenderIsOpen(true, statusGroup),
      wonRoles: mine.filter((b) => b.status === 'approved')
        .map((b) => roleNameOf.get(b.roleTagId ?? 0) ?? `#${b.roleTagId}`),
      openRoles: open.map((rid) => {
        const own = mine.find((b) => b.roleTagId === rid);
        return {
          roleTagId: rid,
          roleName: roleNameOf.get(rid) ?? `#${rid}`,
          cap: roles[String(rid)] ?? null,
          myAmount: own?.amount ?? '',
          myNote: own?.note ?? '',
          hasBid: Boolean(own),
        };
      }),
    },
  };
}

/* ------------------------------------------------------------------ *
 * راه‌اندازیِ اولیهٔ پروژه — آنچه فرمِ ساخت یک‌جا می‌گیرد
 * ------------------------------------------------------------------ */

export interface InitialTask {
  title: string;
  roleTagIds: number[];
  /** ⚠️ توکنِ «کارفرما» — تسک به کارفرمای اصلیِ پروژه می‌رسد. */
  toClient: boolean;
  dueDate: string | null;
  priorityTagId: number | null;
}

export interface ProjectBootstrap {
  members: MemberInput[];
  clientIds: number[];
  tasks: InitialTask[];
  /** نقش‌هایی که چک‌لیستِ QAشان اعمال شود (`client` هم مجاز است). */
  qaAudiences: QaAudience[];
  links: Array<{ url: string; label: string }>;
  /**
   * فایل‌های محلی که همان فرمِ ساخت آورده — پیش از این فقط لینکِ بیرونی
   * ممکن بود و کاربر باید پروژه را می‌ساخت، بازش می‌کرد و از تبِ فایل‌ها
   * دوباره آپلود می‌کرد.
   */
  attachments: Array<{ name: string; mime: string; bytes: Uint8Array }>;
  /** تصویرِ شاخص، از همان فرم. */
  thumbnail: { name: string; mime: string; bytes: Uint8Array } | null;
}

/**
 * اعمالِ همهٔ چیزهایی که فرمِ ساخت جمع کرده — اعضا، کارفرمایان، تسک‌های
 * اولیه، چک‌لیستِ QA و لینک‌ها.
 *
 * ⚠️ **بعد از** ساختِ پروژه اجرا می‌شود، چون همه به شناسهٔ پروژه نیاز دارند.
 * ⚠️ هر بخش مستقل `try` می‌شود: خطای یک تسکِ اولیه نباید کلِ ساختِ پروژه را
 * باطل کند — پروژه ساخته شده و کاربر باید ببیندش.
 */
/** بخش‌های اولیهٔ فرمِ ساخت — نامِ بخشِ شکست‌خورده در نشانیِ پروژه می‌آید. */
export type BootstrapStep = 'members' | 'clients' | 'tasks' | 'qa' | 'links' | 'attachments' | 'thumbnail';

export async function bootstrapProject(
  actor: Actor,
  projectId: number,
  input: Partial<ProjectBootstrap>,
): Promise<BootstrapStep[]> {
  /**
   * ⚠️ شکستِ یک بخش ساختِ پروژه را برنمی‌گرداند (پروژهٔ ساخته‌شده بی‌صاحب
   * نمی‌ماند)، ولی **پنهان** هم نمی‌ماند: نامِ بخش‌های شکست‌خورده برمی‌گردد تا
   * سازنده پس از ساخت بفهمد پروژه کدام بخش را ندارد (F#81).
   */
  const failed: BootstrapStep[] = [];
  const step = async (name: BootstrapStep, run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (error) {
      console.error(`[bootstrap] ${name}`, error);
      failed.push(name);
    }
  };

  if (input.members?.length) {
    await step('members', () => setMembers(actor, projectId, input.members!));
  }

  if (input.clientIds?.length) {
    await step('clients', async () => {
      for (const userId of input.clientIds!) await addProjectClient(actor, projectId, userId);
    });
  }

  if (input.tasks?.length) {
    await step('tasks', async () => {
      // کارفرمای اصلی — برای تسک‌هایی که توکنِ «کارفرما» دارند.
      const primaryClient = input.clientIds?.[0] ?? null;

      for (const task of input.tasks!) {
        if (!task.title.trim()) continue;
        await createTask(actor, projectId, {
          title: task.title.trim(),
          description: '',
          statusTagId: null,
          priorityTagId: task.priorityTagId,
          assignedTo: task.toClient ? primaryClient : null,
          roleTagIds: task.roleTagIds,
          dueDate: task.dueDate,
          isPrivate: false,
        }, { silent: true });
      }
    });
  }

  if (input.qaAudiences?.length) {
    await step('qa', () => applyQa(actor, projectId, input.qaAudiences!));
  }

  if (input.links?.length) {
    await step('links', async () => {
      const { addLink } = await import('@/server/files/service');
      for (const link of input.links!) {
        if (link.url.trim()) await addLink(actor, projectId, link.url, link.label);
      }
    });
  }

  if (input.attachments?.length) {
    await step('attachments', async () => {
      const { addAttachment } = await import('@/server/files/service');
      for (const blob of input.attachments!) {
        await addAttachment(actor, projectId, blob, '');
      }
    });
  }

  if (input.thumbnail) {
    await step('thumbnail', async () => {
      const { setProjectThumbnail } = await import('@/server/files/service');
      await setProjectThumbnail(actor, projectId, input.thumbnail!);
    });
  }
  return failed;
}

/* ------------------------------------------------------------------ *
 * حذف‌ها — کامنت و آیتمِ QA
 * ------------------------------------------------------------------ */

/**
 * حذفِ کامنت یا ریویو.
 * ⚠️ فقط مدیرِ پروژه‌ها. نویسندهٔ کامنت هم نمی‌تواند پاکش کند: کامنت بخشی از
 * تاریخچهٔ گفتگوی پروژه است و پاک‌کردنش تصمیمِ مدیریتی است، نه شخصی.
 */
export async function deleteComment(actor: Actor, commentId: number): Promise<number> {
  const row = await repo.getComment(commentId);
  if (!row || row.projectId === null) throw new NotFoundError();
  await getProject(actor, row.projectId); // گاردِ scope
  await assertCanManageProject(actor, row.projectId);

  // پورتِ `Comments::delete`: گره و **همهٔ** پاسخ‌های زیرِ آن می‌روند، نه فقط یک ردیف.
  // ⚠️ ردیفِ پیوست با cascade می‌رود ولی فایل نه؛ شناسه‌ها پیش از حذف جمع می‌شوند (R-FILE-10).
  const orphanFileIds = await db.transaction(async (tx) => {
    const media = await tx.execute<{ file_id: number }>(sql`with recursive sub as (
        select id from comments where id = ${commentId}
        union all
        select c.id from comments c join sub on c.parent_id = sub.id
      ) select a.file_id from attachments a where a.comment_id in (select id from sub) and a.file_id is not null`);
    await tx.execute(sql`with recursive sub as (
        select id from comments where id = ${commentId}
        union all
        select c.id from comments c join sub on c.parent_id = sub.id
      ) delete from comments where id in (select id from sub)`);
    return [...media].map((r) => Number(r.file_id));
  });
  await removeFiles(orphanFileIds);
  await audit(actor, 'comment.delete', row.projectId, row, null);
  return row.projectId;
}

/** حذفِ یک آیتمِ چک‌لیستِ QA ِ اعمال‌شده. */
export async function deleteQaItem(actor: Actor, itemId: number): Promise<number> {
  const rows = await db.select({ id: projectQa.id, projectId: projectQa.projectId })
    .from(projectQa).where(eq(projectQa.id, itemId));
  const item = rows[0];
  if (!item) throw new NotFoundError();
  await getProject(actor, item.projectId);
  await assertCanManageProject(actor, item.projectId);

  await db.delete(projectQa).where(eq(projectQa.id, itemId));
  await audit(actor, 'qa.item_delete', item.projectId, item, null);
  return item.projectId;
}

/**
 * برداشتنِ همهٔ آیتم‌های QA ِ یک نقش.
 * ⚠️ نقشِ «کارفرما» با شناسهٔ صفر نمایش داده می‌شود (R-QA-02)، پس اینجا هم
 * `null` معنایش «کارفرما» است، نه «همه».
 */
export async function removeQaRole(
  actor: Actor,
  projectId: number,
  roleTagId: number | null,
): Promise<number> {
  await getProject(actor, projectId);
  await assertCanManageProject(actor, projectId);

  await db.delete(projectQa).where(and(
    eq(projectQa.projectId, projectId),
    roleTagId === null
      ? isNull(projectQa.roleTagId)
      : eq(projectQa.roleTagId, roleTagId),
  ));

  await audit(actor, 'qa.role_remove', projectId, null, { roleTagId });
  return projectId;
}

/* ------------------------------------------------------------------ *
 * تسک‌های خودِ کاربر
 * ------------------------------------------------------------------ */

/**
 * تسک‌های بازِ کاربرِ جاری — پورتِ نمای «تسک‌های شما» (`view_tasks()`).
 *
 * ⚠️ دو سطل، نه یک فهرست: «جاری» و «در انتظارِ بررسی». تسکی که کارِ تو
 * تمام شده و منتظرِ نظرِ دیگری است، در فهرستِ کارهای امروزت جا ندارد ولی
 * فراموش هم نباید شود.
 *
 * ⚠️ تسکِ **پروژهٔ خصوصی** فقط با دسترسیِ خصوصی دیده می‌شود؛ فیلترِ scope
 * همان جایی اعمال می‌شود که بقیهٔ کوئری‌ها (R-PROJ-17).
 */
export async function myTasks(actor: Actor) {
  const scopes = visibleScopes(actor);
  const isPureClient = actor.roles.includes('client') && !actor.roles.includes('member');

  /**
   * پورتِ صفحهٔ تسک‌های **کارفرما**: تسک‌های در انتظارِ بررسی روی پروژه‌های
   * (غیرِمنجمدِ) او — فراخوانِ اصلیِ کارفرما. پیش از این همان کوئریِ
   * «سپرده‌شده به من» را می‌دید که برای کارفرما همیشه خالی است.
   */
  if (isPureClient) {
    const ids = await repo.nonFrozenProjectIds(await membershipProjectIds(actor.id, ['client']));
    /**
     * ⚠️ کارفرما دو دسته تسک دارد و تا امروز فقط یکی را می‌دید:
     *  · **در انتظارِ بررسیِ او** — کاری که تیم تمام کرده و منتظرِ تأییدِ اوست.
     *  · **سپرده‌شده به خودش** — تسکی که مدیر با «سپردن به کارفرما» به نامش
     *    زده (تأییدِ متن، فرستادنِ محتوا، امضای قرارداد). این‌ها در فهرستِ
     *    ریویو نمی‌آمدند و کارفرما هیچ‌جا نمی‌دیدشان.
     */
    const [review, own] = await Promise.all([
      // ⚠️ تسکِ «پنهان از کارفرما» در صندوقِ کارفرما نمی‌آید (۱.۱۱۶.۰).
      repo.reviewTasksForProjects(ids, scopes, actor.id),
      repo.openTasksForUser(actor.id, scopes),
    ]);
    const reviewIds = new Set(review.map((t) => t.id));
    /**
     * ⚠️ کارفرما شمارهٔ تسک نمی‌بیند (۲.۱۶.۰) — null، نه پنهان در UI.
     * نامِ مسئول هم همین‌طور: نامِ اعضا برای کارفرما ماسک می‌شود (`nameForViewer`).
     */
    const forClient = (t: typeof own[number]) => ({
      ...t, number: null as number | null, projectCode: '', assigneeName: null as string | null,
      roles: [] as InboxRole[], claimable: false, mine: t.assignedTo === actor.id,
    });
    return {
      kind: 'client' as const,
      active: own.filter((t) => !reviewIds.has(t.id)).map(forClient),
      waiting: [] as InboxTask[],
      review: review.map(forClient),
    };
  }

  const rows = await repo.openTasksForUser(actor.id, scopes);
  const [roles, holderRows] = await Promise.all([
    repo.taskRolesFor(rows.map((r) => r.id)),
    repo.roleHoldersFor([...new Set(rows.map((r) => r.projectId))]),
  ]);
  const rolesByTask = new Map<number, typeof roles>();
  for (const r of roles) rolesByTask.set(r.taskId, [...(rolesByTask.get(r.taskId) ?? []), r]);
  const holdersByProject = new Map<number, Map<number, number[]>>();
  for (const h of holderRows) {
    if (h.roleTagId === null) continue;
    const m = holdersByProject.get(h.projectId) ?? new Map<number, number[]>();
    m.set(h.roleTagId, [...(m.get(h.roleTagId) ?? []), h.userId]);
    holdersByProject.set(h.projectId, m);
  }

  const decorated: InboxTask[] = rows.map((t) => {
    const taskRolesList = rolesByTask.get(t.id) ?? [];
    return {
      ...t,
      mine: t.assignedTo === actor.id,
      roles: taskRolesList.map((r) => ({
        roleName: r.roleName,
        claimedBy: r.claimedBy,
        claimedByName: r.claimedBy === actor.id ? null : r.claimedByName,
      })),
      // پورتِ دکمهٔ «برمی‌دارم» روی ردیفِ صندوق.
      claimable: canClaimTask({
        assignedTo: t.assignedTo,
        roles: taskRolesList.filter((r) => r.roleTagId !== null).map((r) => ({ roleTagId: r.roleTagId!, claimedBy: r.claimedBy })),
        roleHolders: holdersByProject.get(t.projectId) ?? new Map(),
        userId: actor.id,
      }),
    };
  });

  /**
   * ⚠️ **مدیر** سومین دسته را هم دارد: کارهایی که تیم روی پروژه‌های تحتِ
   * مدیریتش «برای بررسی» فرستاده. این‌ها به خودِ او سپرده نشده‌اند، پس در
   * دو دستهٔ بالا نمی‌آمدند و تنها راهِ دیدنشان بازکردنِ تک‌تکِ پروژه‌ها بود.
   * عضوِ ساده این دسته را نمی‌گیرد — کارِ بررسی دستِ او نیست.
   */
  const globalManager = actor.roles.includes('owner') || canManageSection(actor, 'projects');
  const managedIds = globalManager
    ? null
    : [...new Set([
      ...(await pmProjectIds(actor.id)),
      ...(await managedOfficeProjectIds(actor.id)),
    ])];
  const reviewIds = globalManager
    ? (await repo.openProjects(scopes, null)).map((p) => p.id)
    : managedIds!;
  const managerReview = reviewIds.length === 0
    ? []
    : await repo.reviewTasksForProjects(await repo.nonFrozenProjectIds(reviewIds), scopes);
  // آنچه خودش مسئولش است در «در انتظارِ بررسی»ِ خودش می‌ماند، نه اینجا.
  const ownIds = new Set(decorated.map((t) => t.id));
  const othersReview = managerReview.filter((t) => !ownIds.has(t.id));

  /**
   * ⚠️ نقش‌ها برای این دسته هم خوانده می‌شوند (۲.۵۷.۱): مدیر باید بداند **چه
   * کسی** کار را فرستاده. پیش از این خالی بود و تسکِ نقشی (بی‌مسئولِ مستقیم)
   * در ستونِ «مسئول» هیچ نامی نداشت.
   */
  const reviewRoles = await repo.taskRolesFor(othersReview.map((t) => t.id));

  return {
    kind: 'member' as const,
    active: decorated.filter((t) => !t.isReview),
    waiting: decorated.filter((t) => t.isReview),
    review: othersReview.map((t) => ({
      ...t,
      roles: reviewRoles.filter((r) => r.taskId === t.id).map((r) => ({
        roleName: r.roleName,
        claimedBy: r.claimedBy,
        claimedByName: r.claimedBy === actor.id ? null : r.claimedByName,
      })),
      claimable: false,
      mine: t.assignedTo === actor.id,
    })),
  };
}

export interface InboxRole {
  roleName: string | null;
  claimedBy: number | null;
  /** null یعنی ادعانشده یا ادعای خودِ بیننده. */
  claimedByName: string | null;
}

export type InboxTask = Omit<Awaited<ReturnType<typeof repo.openTasksForUser>>[number], 'number'> & {
  /** شمارهٔ تسک (۲.۱۶.۰) — برای کارفرما null. */
  number: number | null;
  roles: InboxRole[];
  claimable: boolean;
  /** مستقیم به نامِ خودِ بیننده — آیتمِ 👤 ِ ردیفِ صندوق. */
  mine: boolean;
};
