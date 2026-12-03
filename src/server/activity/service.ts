import { and, desc, eq, gte, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import { db } from '@/db/client';
import { absences, auditLog, projects, tasks, users } from '@/db/schema';
import { getSystemConfig } from '@/server/settings/system-service';
import { can, canManageSection, type Actor } from '@/domain/access/permissions';
import { canSeeScope, ForbiddenError } from '@/domain/access/guard';
import { stripMoneyKeys } from '@/domain/ai/group-redact';
import { actionLabel } from '@/domain/activity/labels';
import {
  collectRefs, describeChanges, isSingleton, snapshotName, subjectKind, SUBJECT_LABELS,
  type ChangeSet, type SubjectKind,
} from '@/domain/activity/details';
import { currentLocale } from '@/i18n/server';
import { namesOf } from './names';

/**
 * فعالیت و حضور.
 *
 * «فعالیت» از همان `audit_log` خوانده می‌شود که هر سرویس در آن می‌نویسد —
 * یک منبع، نه یک جدولِ موازی که ممکن است از واقعیت عقب بیفتد.
 */

/** ⚠️ «فعالیت» مجوزِ خودش را دارد — دیدنِ کارِ همه، حقِ همه نیست. */
function assertActivity(actor: Actor): void {
  if (!can(actor, 'activity.view')) throw new ForbiddenError('activity.view');
}

/**
 * رویدادهایی که این بیننده نباید ببیند.
 *
 * ⚠️ «فعالیت» همهٔ audit_log را نشان می‌داد: کسی که مجوزِ «فعالیت» داشت ولی
 * پروژهٔ خصوصی را نمی‌دید، عنوان و تغییراتِ آن را از همین‌جا می‌خواند. حالا:
 * - پروژهٔ خصوصی (scope) و تسک‌هایش فقط برای بیننده‌ای که scope ِ خصوصی را می‌بیند؛
 * - تسکِ خصوصی فقط برای سازنده/مسئولش یا مدیرِ بخشِ پروژه‌ها (`canSeePrivateRecord`).
 */
function visibilityWhere(actor: Actor): SQL | undefined {
  const parts: SQL[] = [];
  if (!canSeeScope(actor, 'private')) {
    parts.push(sql`not (${auditLog.objectType} = 'project' and ${auditLog.objectId} in (
      select ${projects.id} from ${projects} where ${projects.scope} = 'private'))`);
    parts.push(sql`not (${auditLog.objectType} = 'task' and ${auditLog.objectId} in (
      select ${tasks.id} from ${tasks} inner join ${projects} on ${projects.id} = ${tasks.projectId}
      where ${projects.scope} = 'private'))`);
  }
  if (!canManageSection(actor, 'projects')) {
    parts.push(sql`not (${auditLog.objectType} = 'task' and ${auditLog.objectId} in (
      select ${tasks.id} from ${tasks} where ${tasks.isPrivate}
        and ${tasks.createdBy} <> ${actor.id}
        and ${tasks.assignedTo} is distinct from ${actor.id}))`);
  }
  return parts.length ? and(...parts) : undefined;
}

/** ⚠️ سقفِ اندازهٔ صفحه — درخواستِ ۱۰٬۰۰۰ ردیف نباید سرور را بخواباند. */
export const ACTIVITY_PER_PAGE = 50;
const MAX_PER_PAGE = 200;

/**
 * یک صفحه از فعالیت.
 *
 * ⚠️ شمارشِ کل جدا برمی‌گردد چون بدونِ آن نمی‌شود گفت «صفحهٔ بعدی هست یا نه»
 * و کاربر عملاً فقط ۵۰ ردیفِ اول را می‌بیند بی‌آنکه بداند بقیه‌ای هم هست.
 */
export interface ActivityFilter {
  /** `yyyy-mm-dd` به وقتِ سامانه — هر دو سر شامل. */
  from?: string;
  to?: string;
  /** جستجوی آزاد: نامِ کننده، نامِ رویداد، نامِ مورد (پروژه، تسک، شخص…). */
  q?: string;
  /**
   * کلیدهای رویدادی که **برچسبشان** با جستجو می‌خواند — صفحه آن را می‌سازد،
   * چون برچسب به زبانِ بیننده ترجمه می‌شود و سرویس زبان را نمی‌داند.
   */
  actions?: string[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * شرطِ فیلترِ رویدادها (۲.۴.۰).
 * ⚠️ تاریخ به **منطقهٔ زمانیِ سامانه** بریده می‌شود، نه UTC: رویدادِ ساعتِ
 * ۰۱:۰۰ ِ تهران مالِ همان روز است، نه دیروز.
 * ⚠️ `%` و `_` ِ کاربر فرار داده می‌شوند — «۱۰۰%» نباید همه‌چیز را بیاورد.
 */
async function activityWhere(filter: ActivityFilter, moneyOk = true): Promise<SQL | undefined> {
  const parts: SQL[] = [];
  const tz = (await getSystemConfig()).timezone || 'UTC';
  const day = sql`(${auditLog.createdAt} at time zone ${tz})::date`;
  if (filter.from && DAY.test(filter.from)) parts.push(sql`${day} >= ${filter.from}::date`);
  if (filter.to && DAY.test(filter.to)) parts.push(sql`${day} <= ${filter.to}::date`);

  const q = filter.q?.trim().slice(0, 100) ?? '';
  if (q !== '') {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const matches: SQL[] = [
      sql`${users.name} ilike ${like}`,
      sql`${auditLog.action} ilike ${like}`,
      // نامِ عکس‌گرفته در خودِ رویداد (عنوانِ پروژهٔ حذف‌شده، نامِ شخص…).
      // ⚠️ برای غیرِ مدیرِ مالی فقط عنوان/نام — جستجو در کلِ JSON با عددِ مبلغ راهِ فرعیِ پی‌بردن به پول بود.
      moneyOk
        ? sql`(coalesce(${auditLog.before}::text, '') || ' ' || coalesce(${auditLog.after}::text, '')) ilike ${like}`
        : sql`concat_ws(' ', ${auditLog.before}->>'title', ${auditLog.before}->>'name', ${auditLog.after}->>'title', ${auditLog.after}->>'name') ilike ${like}`,
      // نامِ **امروزِ** مورد — پروژه یا تسکی که بعد از رویداد تغییرِ نام داده.
      sql`(${auditLog.objectType} = 'project' and ${auditLog.objectId} in (select ${projects.id} from ${projects} where ${projects.title} ilike ${like}))`,
      sql`(${auditLog.objectType} = 'task' and ${auditLog.objectId} in (select ${tasks.id} from ${tasks} where ${tasks.title} ilike ${like}))`,
    ];
    if (filter.actions?.length) matches.push(inArray(auditLog.action, filter.actions));
    if (/^\d+$/.test(q)) matches.push(eq(auditLog.objectId, Number(q)));
    parts.push(or(...matches)!);
  }
  return parts.length ? and(...parts) : undefined;
}

export async function listActivity(
  actor: Actor,
  options: { page?: number; perPage?: number } & ActivityFilter = {},
) {
  assertActivity(actor);

  const perPage = Math.min(Math.max(1, options.perPage ?? ACTIVITY_PER_PAGE), MAX_PER_PAGE);
  const page = Math.max(1, Math.trunc(options.page ?? 1));
  const filterWhere = await activityWhere(options, can(actor, 'finance.manage'));
  const visible = visibilityWhere(actor);
  const where = filterWhere && visible ? and(filterWhere, visible) : filterWhere ?? visible;

  const [rows, totalRows] = await Promise.all([
    db
      .select({
        id: auditLog.id,
        action: auditLog.action,
        objectType: auditLog.objectType,
        objectId: auditLog.objectId,
        createdAt: auditLog.createdAt,
        actorId: auditLog.actorId,
        actorType: auditLog.actorType,
        actorName: users.name,
        // نامِ عکس‌گرفته — برای موردی که بعداً حذف شده و دیگر در جدولش نیست.
        // ⚠️ روی مقدارِ تنها (عدد/فهرست) `->>` بی‌خطا `null` می‌دهد.
        snapshot: sql<string | null>`coalesce(
          ${auditLog.before}->>'title', ${auditLog.before}->>'name',
          ${auditLog.after}->>'title', ${auditLog.after}->>'name')`,
      })
      .from(auditLog)
      .leftJoin(users, eq(users.id, auditLog.actorId))
      .where(where)
      .orderBy(desc(auditLog.id))
      .limit(perPage)
      .offset((page - 1) * perPage),
    // ⚠️ همان join و شرط — شمارِ کل باید با فهرستِ فیلترشده بخواند.
    db.select({ n: sql<number>`count(*)::int` }).from(auditLog)
      .leftJoin(users, eq(users.id, auditLog.actorId))
      .where(where),
  ]);

  const total = totalRows[0]?.n ?? 0;
  const subjects = await subjectsOf(rows);
  return {
    rows: rows.map(({ snapshot: _snapshot, ...r }, i) => ({ ...r, subject: subjects[i]! })),
    page,
    perPage,
    total,
    totalPages: Math.max(1, Math.ceil(total / perPage)),
  };
}

/**
 * «مورد»ِ رویداد به زبانِ آدم — «پروژه: طراحی سایت» به‌جای «project #12».
 * `name: null` یعنی مورد پیدا نشد (حذف شده و نامی هم در رویداد نبود).
 */
export interface EventSubject {
  kind: SubjectKind | null;
  /** برچسبِ نوع («پروژه»)؛ برای نوعِ ناشناخته همان `object_type` ِ خام. */
  kindLabel: string;
  name: string | null;
  id: number | null;
  /** موردی که هنوز وجود دارد — فقط آن پیوند می‌گیرد. */
  live: boolean;
  /** پروژهٔ مادر، برای تسک و کارکرد و … */
  projectId: number | null;
  projectTitle: string | null;
}

async function subjectsOf(rows: Array<{
  action: string; objectType: string; objectId: number | null; snapshot: string | null;
}>): Promise<EventSubject[]> {
  const kinds = rows.map((r) => subjectKind(r.action, r.objectType));
  const names = await namesOf(
    rows.flatMap((r, i) => (kinds[i] && r.objectId ? [{ kind: kinds[i]!, id: r.objectId }] : [])),
    await currentLocale(),
  );
  return rows.map((r, i) => {
    const kind = kinds[i]!;
    const single = kind !== null && isSingleton(kind);
    const found = kind && r.objectId ? names.get(`${kind}:${r.objectId}`) : undefined;
    /**
     * ⚠️ رویدادهای تسک با شناسهٔ **پروژه** ثبت می‌شوند؛ ولی «ویرایشِ تسک — پروژهٔ
     * X» نمی‌گوید کدام تسک. اگر عنوانِ تسک در خودِ رویداد هست، مورد همان تسک است.
     */
    if (kind === 'project' && r.action.startsWith('task.') && r.snapshot) {
      return {
        kind: 'task' as const,
        kindLabel: SUBJECT_LABELS.task,
        name: r.snapshot,
        id: null,
        live: false,
        projectId: found ? r.objectId : null,
        projectTitle: found?.name ?? null,
      };
    }
    return {
      kind,
      kindLabel: kind ? SUBJECT_LABELS[kind] : r.objectType,
      name: single ? null : found?.name || r.snapshot || null,
      id: single ? null : r.objectId,
      live: !!found,
      projectId: kind === 'project' ? (found ? r.objectId : null) : found?.projectId ?? null,
      projectTitle: found?.projectTitle ?? null,
    };
  });
}

/** جزئیاتِ کاملِ یک رویداد — برای دیالوگِ «چه چیزی عوض شد». */
export interface ActivityEventDetail {
  id: number;
  action: string;
  label: string;
  createdAt: Date;
  actorId: number | null;
  actorName: string | null;
  actorType: string;
  subject: EventSubject;
  changes: ChangeSet;
  /** نامِ شناسه‌های داخلِ تغییرات: `user:3` → «سارا». */
  refs: Record<string, string>;
  /**
   * همهٔ رویدادهای همین مورد (تازه‌تر اول، تا ۵۰) — هر کدام با زمانش؛ خودِ
   * این رویداد هم در فهرست است (`current`).
   */
  history: Array<{ id: number; label: string; actorId: number | null; actorName: string | null; createdAt: Date; current: boolean }>;
  /** نوعِ موردی که تاریخچه بر پایهٔ آن است («پروژه»). */
  historyOf: string | null;
}

/** سقفِ تاریخچهٔ یک مورد در دیالوگ. */
const HISTORY_LIMIT = 50;

/**
 * رویدادهای دیگرِ همان مورد.
 *
 * ⚠️ تطبیق روی `object_type` + `object_id` کافی نیست: «ارجاعِ تسک» شناسهٔ تسک
 * را با نوعِ `project` نوشته، پس پروژهٔ ۷ و تسکِ ۷ هم‌کلید می‌شدند. ردیف‌ها
 * با `subjectKind` دوباره صافی می‌شوند و فقط همان نوع می‌ماند.
 */
async function historyOf(row: { id: number; action: string; objectType: string; objectId: number | null }) {
  const kind = subjectKind(row.action, row.objectType);
  if (!kind || row.objectId === null) return { kind: null, rows: [] };
  const rows = await db
    .select({
      id: auditLog.id, action: auditLog.action, createdAt: auditLog.createdAt,
      actorId: auditLog.actorId, actorName: users.name,
    })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.actorId))
    .where(and(eq(auditLog.objectType, row.objectType), eq(auditLog.objectId, row.objectId)))
    .orderBy(desc(auditLog.id))
    // کمی بیشتر از سقف، چون صافیِ نوع ممکن است چند ردیف را کنار بگذارد.
    .limit(HISTORY_LIMIT * 2);
  return {
    kind,
    rows: rows
      .filter((r) => subjectKind(r.action, row.objectType) === kind)
      .slice(0, HISTORY_LIMIT)
      .map((r) => ({
        id: r.id, label: actionLabel(r.action), actorId: r.actorId, actorName: r.actorName, createdAt: r.createdAt,
        current: r.id === row.id,
      })),
  };
}

export async function getActivityEvent(actor: Actor, id: number): Promise<ActivityEventDetail | null> {
  assertActivity(actor);
  const [row] = await db
    .select({
      id: auditLog.id,
      action: auditLog.action,
      objectType: auditLog.objectType,
      objectId: auditLog.objectId,
      before: auditLog.before,
      after: auditLog.after,
      createdAt: auditLog.createdAt,
      actorType: auditLog.actorType,
      actorId: auditLog.actorId,
      actorName: users.name,
    })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.actorId))
    .where(and(eq(auditLog.id, id), visibilityWhere(actor)));
  if (!row) return null;

  /**
   * ⚠️ کلیدهای مالی (مبلغ، نرخ، قیمت، …) در before/after فقط برای مدیرِ مالی.
   * پیش از این هر دارندهٔ «فعالیت» قیمتِ قرارداد و دستمزدِ اعضا را از دیالوگِ
   * جزئیات می‌خواند.
   */
  if (!can(actor, 'finance.manage')) {
    row.before = stripMoneyKeys(row.before);
    row.after = stripMoneyKeys(row.after);
  }

  const [[subject], names, history] = await Promise.all([
    subjectsOf([{ ...row, snapshot: snapshotName(row.before, row.after) }]),
    namesOf(collectRefs(row.action, row.before, row.after), await currentLocale()),
    historyOf(row),
  ]);

  return {
    id: row.id,
    action: row.action,
    label: actionLabel(row.action),
    createdAt: row.createdAt,
    actorId: row.actorId,
    actorName: row.actorName,
    actorType: row.actorType,
    subject: subject!,
    // ⚠️ `describeChanges` رازها را دوباره حذف می‌کند — ردیف‌های پیش از مهاجرتِ ۰۰۳۷ هم امن‌اند.
    changes: describeChanges(row.action, row.before, row.after),
    refs: Object.fromEntries([...names].map(([key, v]) => [key, v.name])),
    history: history.rows,
    historyOf: history.kind ? SUBJECT_LABELS[history.kind] : null,
  };
}

/* ------------------------------------------------------------------ *
 * حضور و مرخصی
 * ------------------------------------------------------------------ */

export async function listAbsences(actor: Actor, input: { from: string; to: string }) {
  // مرخصی زیرِ بخشِ اعضا گارد می‌شود.
  if (!can(actor, 'members.view')) throw new ForbiddenError('members.view');

  return db
    .select({
      id: absences.id,
      userId: absences.userId,
      userName: users.name,
      fromDate: absences.fromDate,
      toDate: absences.toDate,
      note: absences.note,
    })
    .from(absences)
    .leftJoin(users, eq(users.id, absences.userId))
    // بازه‌ای که با پنجرهٔ نمایش **همپوشانی** دارد، نه فقط آن‌که کاملاً داخلش است.
    .where(and(lte(absences.fromDate, input.to), gte(absences.toDate, input.from)))
    .orderBy(absences.fromDate);
}

export async function saveAbsence(
  actor: Actor,
  input: { id: number | null; userId: number; fromDate: string; toDate: string; note: string },
) {
  if (!can(actor, 'members.manage')) throw new ForbiddenError('members.manage');

  // ⚠️ بازهٔ وارونه بی‌صدا ذخیره نمی‌شود؛ جایش می‌کنیم تا مرخصی گم نشود.
  const [fromDate, toDate] = input.fromDate <= input.toDate
    ? [input.fromDate, input.toDate]
    : [input.toDate, input.fromDate];

  const values = { userId: input.userId, fromDate, toDate, note: input.note };

  if (input.id) {
    await db.update(absences).set({ ...values, updatedAt: new Date() })
      .where(eq(absences.id, input.id));
    return input.id;
  }
  const rows = await db.insert(absences).values(values).returning({ id: absences.id });
  return rows[0]!.id;
}

export async function deleteAbsence(actor: Actor, id: number) {
  if (!can(actor, 'members.manage')) throw new ForbiddenError('members.manage');
  await db.delete(absences).where(eq(absences.id, id));
}

export { sql };

export { actionLabel };
