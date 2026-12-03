import { and, desc, eq, gte, inArray, isNull, sql, ilike, lte, or, SQL } from 'drizzle-orm';
import { assertNotFrozen } from '@/server/projects/authority';
import { db } from '@/db/client';
import {
  auditLog, projectMembers, projects, timelogs, unitEntries, users, workTimers, tags, userOffices,
} from '@/db/schema';
import { entryLabel } from '@/domain/projects/unit-entry-name';
import { canManageSection, canViewSection, type Actor } from '@/domain/access/permissions';
import { ForbiddenError, visibleScopes } from '@/domain/access/guard';
import {
  DAY_MINUTES, elapsedMinutes, isEditable, logInputError, mergeDescriptions, planStop, resumeStartedAt,
  toDateString, type PendingTimer, type RunningTimer,
} from '@/domain/timelogs/timer';
import { getSystemConfig } from '@/server/settings/system-service';

/**
 * منطقهٔ زمانیِ ثبتِ ساعتِ این کاربر (۳.۲۵.۱) — همان قاعدهٔ نمایشِ تاریخ در کلِ برنامه
 * (`app/layout.tsx`) و ربات: منطقهٔ **خودِ کاربر** اگر انتخاب کرده، وگرنه منطقهٔ تنظیماتِ
 * برنامه (مدیرِ کل)، وگرنه UTC.
 *
 * ⚠️ نه ساعتِ پردازه (روی سرور UTC) و نه فقط منطقهٔ سامانه: عضوی در آلمان که منطقه‌اش را
 * گذاشته، کارِ ساعتِ ۲۳ ِ خودش را روی «فردا» ِ تهران ثبت می‌کرد.
 */
export async function logZoneFor(actor: Actor): Promise<string> {
  const [row] = await db.select({ tz: users.timezone }).from(users).where(eq(users.id, actor.id));
  return row?.tz || (await getSystemConfig()).timezone || 'UTC';
}

/** «امروز» ِ همین کاربر — برای صفحه‌ها، فرم‌ها و سنجشِ «تاریخِ آینده». */
export async function todayForLogs(actor: Actor, now = new Date()): Promise<string> {
  return toDateString(now, await logZoneFor(actor));
}

/**
 * گاردهای ثبت پیش از دست‌زدن به تایمر (۳.۲۵.۰): اگر ثبت شدنی نیست، تایمر نباید پاک شود —
 * پیش از این اول تایمر پاک می‌شد و بعد ثبت خطا می‌داد و کلِ زمانِ شمرده‌شده از دست می‌رفت.
 */
async function assertCanLog(actor: Actor, projectId: number | null): Promise<void> {
  if (!await canLogTime(actor, projectId)) throw new ForbiddenError('timelog.forbidden');
  if (projectId) await assertNotFrozen(projectId, actor);
}
import { isFrozenProject } from '@/domain/projects/lifecycle';
import { monthRange, weekRange } from '@/domain/reports/filters';
import { buildWeek, weekDates } from '@/domain/timelogs/week';
import { clampPage, HOURS_PER_PAGE } from '@/domain/timelogs/hours-filter';

/**
 * تایمرِ کار و ثبتِ ساعت.
 * ⚠️ همهٔ گاردها اینجا هستند، نه در صفحه (R-ARCH-01).
 */

export class TimerError extends Error {
  constructor(public readonly code: 'already_running' | 'not_running' | 'nothing_pending') {
    super(code);
    this.name = 'TimerError';
  }
}

async function audit(actor: Actor, action: string, objectId: number, after?: unknown) {
  await db.insert(auditLog).values({
    actorType: 'user',
    actorId: actor.id,
    action,
    objectType: 'timelog',
    objectId,
    after: after ?? null,
  });
}

/* ------------------------------------------------------------------ *
 * چه کسی روی چه چیزی ساعت ثبت می‌کند
 * ------------------------------------------------------------------ */

/**
 * ساعتِ **عمومی** (بی‌پروژه) را چه کسی می‌زند.
 *
 * ⚠️ مدیرِ کل **خودش** ساعت ثبت نمی‌کند: ساعتِ کاری ابزارِ سنجشِ کارِ تیم و
 * مبنای پرداخت است، و مالک نه عضوِ قراردادی است نه کسی که کارکردش جایی
 * حساب شود. اگر مالک واقعاً عضوِ تیم هم باشد، نقشِ `member` را دارد و از
 * همان راه ساعت می‌زند. همکارِ ادمین و مالی هم چون کارِ اداریِ بی‌پروژه
 * دارند، این بخش را نگه می‌دارند.
 */
export function canLogGeneral(actor: Actor): boolean {
  if (actor.roles.includes('member')) return true;
  if (actor.roles.includes('owner')) return false;
  return canManageSection(actor, 'projects') || canViewSection(actor, 'finance');
}

/** دفترهای تحتِ مدیریتِ کاربر — همان `managed_office_ids`. */
async function managedOffices(userId: number): Promise<number[]> {
  const rows = await db.select({ officeId: userOffices.officeId }).from(userOffices)
    .where(and(eq(userOffices.userId, userId), eq(userOffices.manages, true)));
  return rows.map((r) => r.officeId);
}

/**
 * پورتِ `can_log_time()`: روی پروژه → عضوِ امضاشده، **مدیرِ دفترِ پروژه** (بی‌نیاز از
 * امضا)، یا مالک/مدیرِ پروژه‌ها؛ بی‌پروژه → `canLogGeneral`. پروژهٔ منجمد
 * (بایگانی/لغو/توقف) ساعتِ تازه نمی‌پذیرد. پروژهٔ خصوصی پشتِ گاردِ scope می‌ماند.
 */
export async function canLogTime(actor: Actor, projectId: number | null): Promise<boolean> {
  if (projectId === null) return canLogGeneral(actor);

  const rows = await db
    .select({ scope: projects.scope, isArchived: projects.isArchived, officeId: projects.officeId, statusGroup: tags.statusGroup })
    .from(projects)
    .leftJoin(tags, eq(tags.id, projects.statusTagId))
    .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)));
  const project = rows[0];
  if (!project) return false;
  if (!visibleScopes(actor).includes(project.scope)) return false;
  if (isFrozenProject(project)) return false;

  // ⚠️ همان قاعده روی پروژه: مالک ساعتِ خودش را ثبت نمی‌کند مگر عضوِ تیم باشد.
  if (actor.roles.includes('owner') && !actor.roles.includes('member')) return false;
  if (actor.roles.includes('owner') || canManageSection(actor, 'projects')) return true;

  // ⚠️ عضویتِ «قطع‌دسترسی» (access_blocked) حقِ ثبت نمی‌دهد — همان قاعدهٔ دیدنِ پروژه.
  const member = await db.select({ id: projectMembers.id }).from(projectMembers)
    .where(and(
      eq(projectMembers.projectId, projectId),
      eq(projectMembers.userId, actor.id),
      eq(projectMembers.accessBlocked, false),
    ));
  if (member.length > 0) return true;

  return project.officeId !== null && (await managedOffices(actor.id)).includes(project.officeId);
}

/** آیا این کاربر بخشِ «ساعت کاری» را دارد؟ پورتِ افزونه: هر که ساعتِ عمومی یا پروژه‌ای می‌تواند بزند. */
export async function canUseTimesheet(actor: Actor): Promise<boolean> {
  if (canLogGeneral(actor)) return true;
  return (await loggableProjects(actor)).length > 0;
}

/**
 * پروژه‌هایی که این کاربر می‌تواند رویشان ساعت ثبت کند — پورتِ افزونه:
 * پروژه‌های عضویت ∪ پروژه‌های دفترهای تحتِ مدیریت (مالک/مدیرِ پروژه‌ها: همه)،
 * فقط **باز** و **غیرمنجمد** — پیش از این بسته/لغو/توقف در فهرست بود و ثبت
 * با خطای عمومی می‌شکست.
 */
export async function loggableProjects(actor: Actor) {
  const scopes = visibleScopes(actor);
  if (actor.roles.includes('owner') && !actor.roles.includes('member')) return [];
  const global = actor.roles.includes('owner') || canManageSection(actor, 'projects');
  const offices = global ? [] : await managedOffices(actor.id);

  return db
    .selectDistinct({ id: projects.id, title: projects.title })
    .from(projects)
    .leftJoin(tags, eq(tags.id, projects.statusTagId))
    // ⚠️ عضویتِ قطع‌دسترسی حساب نیست؛ وگرنه نامِ پروژه در فهرستِ ثبت (و دکمه‌های ربات) لو می‌رفت.
    .leftJoin(projectMembers, and(
      eq(projectMembers.projectId, projects.id),
      eq(projectMembers.userId, actor.id),
      eq(projectMembers.accessBlocked, false),
    ))
    .where(and(
      isNull(projects.deletedAt),
      eq(projects.isArchived, false),
      inArray(projects.scope, scopes),
      sql`coalesce(${tags.isClosed}, false) = false`,
      sql`coalesce(${tags.statusGroup}, '') not in ('cancelled', 'on_hold')`,
      global ? sql`true` : or(
        sql`${projectMembers.id} is not null`,
        offices.length > 0 ? inArray(projects.officeId, offices) : sql`false`,
      ),
    ))
    .orderBy(projects.title);
}

/**
 * ردیف‌های کارکردِ نام‌دارِ **خودِ کاربر** روی پروژه‌های قابلِ ثبت (۲.۲۱.۰) — برای
 * گزینه‌های «نامِ پروژه - نامِ ردیف» در ثبتِ ساعت. ردیفِ دیگران پیشنهاد نمی‌شود:
 * ساعت را کسی می‌زند که کار را انجام داده.
 */
export async function loggableUnitEntries(actor: Actor) {
  const projectsOk = await loggableProjects(actor);
  if (projectsOk.length === 0) return [];
  const rows = await db
    .select({ id: unitEntries.id, projectId: unitEntries.projectId, name: unitEntries.name, projectTitle: projects.title })
    .from(unitEntries)
    .innerJoin(projects, eq(projects.id, unitEntries.projectId))
    .leftJoin(tags, eq(tags.id, unitEntries.workStatusTagId))
    .where(and(
      eq(unitEntries.userId, actor.id),
      sql`${unitEntries.name} <> ''`,
      inArray(unitEntries.projectId, projectsOk.map((p) => p.id)),
      // ⚠️ ردیفِ تمام‌شده/لغو/متوقف مثلِ پروژهٔ بسته از گزینه‌ها بیرون است (۲.۲۲.۰).
      sql`coalesce(${tags.isClosed}, false) = false`,
      sql`coalesce(${tags.statusGroup}, '') not in ('cancelled', 'on_hold')`,
    ))
    .orderBy(projects.title, unitEntries.name);
  return rows.map((r) => ({ id: r.id, projectId: r.projectId, name: r.name, label: entryLabel(r.projectTitle, r.name) }));
}

/**
 * گزینه‌های انتخابگرِ «پروژه» در ثبتِ ساعت و تایمر (۲.۲۱.۰): هر پروژه، و زیرِ آن
 * ردیف‌های نام‌دارِ خودِ کاربر با برچسبِ «پروژه - نامِ ردیف». `unitEntryId` خالی
 * یعنی ساعتِ کلِ پروژه. مقدارِ فرم `57` یا `57:12` است (`parseHoursTarget`).
 */
export async function loggableTargets(actor: Actor) {
  const [projectRows, entries] = await Promise.all([loggableProjects(actor), loggableUnitEntries(actor)]);
  return projectRows.flatMap((p) => [
    { id: p.id, title: p.title, unitEntryId: undefined as number | undefined },
    ...entries.filter((e) => e.projectId === p.id).map((e) => ({ id: p.id, title: e.label, unitEntryId: e.id as number | undefined })),
  ]);
}

/**
 * ردیفی که ساعت رویش ثبت می‌شود را می‌سنجد (۲.۲۱.۰): باید مالِ همین پروژه و
 * **مالِ خودِ کاربر** باشد. `null` یعنی ساعتِ کلِ پروژه.
 */
async function resolveEntry(actor: Actor, projectId: number | null, unitEntryId: number | null | undefined): Promise<number | null> {
  if (unitEntryId === null || unitEntryId === undefined) return null;
  if (projectId === null) throw new ForbiddenError('timelog.entry');
  const rows = await db.select({ id: unitEntries.id, projectId: unitEntries.projectId, userId: unitEntries.userId })
    .from(unitEntries).where(eq(unitEntries.id, unitEntryId));
  const entry = rows[0];
  if (!entry || entry.projectId !== projectId || entry.userId !== actor.id) throw new ForbiddenError('timelog.entry');
  return entry.id;
}

/* ------------------------------------------------------------------ *
 * تایمر
 * ------------------------------------------------------------------ */

export interface TimerState {
  /** ⚠️ `projectTitle` همان برچسبِ نمایشی است: «پروژه» یا «پروژه - نامِ ردیف». */
  running: (RunningTimer & { projectTitle: string | null; minutes: number; unitEntryId: number | null }) | null;
  pending: (PendingTimer & { projectTitle: string | null; unitEntryId: number | null }) | null;
}

/** وضعیتِ فعلیِ تایمرِ کاربر — برای نوارِ بالای صفحه. */
export async function timerState(actor: Actor, now = new Date()): Promise<TimerState> {
  const rows = await db
    .select({
      projectId: workTimers.projectId,
      startedAt: workTimers.startedAt,
      pendingMinutes: workTimers.pendingMinutes,
      pendingLogDate: workTimers.pendingLogDate,
      unitEntryId: workTimers.unitEntryId,
      projectTitle: projects.title,
      entryName: unitEntries.name,
    })
    .from(workTimers)
    .leftJoin(projects, eq(projects.id, workTimers.projectId))
    .leftJoin(unitEntries, eq(unitEntries.id, workTimers.unitEntryId))
    .where(eq(workTimers.userId, actor.id));

  const row = rows[0];
  if (!row) return { running: null, pending: null };
  const label = row.projectTitle === null ? null : entryLabel(row.projectTitle, row.entryName);

  if (row.startedAt) {
    return {
      running: {
        projectId: row.projectId,
        startedAt: row.startedAt,
        projectTitle: label,
        minutes: elapsedMinutes(row.startedAt, now),
        unitEntryId: row.unitEntryId,
      },
      pending: null,
    };
  }

  return {
    running: null,
    pending: {
      projectId: row.projectId,
      minutes: row.pendingMinutes!,
      logDate: row.pendingLogDate!,
      projectTitle: label,
      unitEntryId: row.unitEntryId,
    },
  };
}

/** شروعِ تایمر — اگر یکی در حالِ اجراست، کاری نمی‌کند (مثلِ نسخهٔ قبلی). */
export async function startTimer(actor: Actor, projectId: number | null, now = new Date(), unitEntryId: number | null = null) {
  if (!await canLogTime(actor, projectId)) throw new ForbiddenError('timelog.forbidden');
  // ⚠️ تایمر هم روی پروژهٔ منجمد شروع نمی‌شود (`handle_timer_start`).
  if (projectId) await assertNotFrozen(projectId, actor);
  const entryId = await resolveEntry(actor, projectId, unitEntryId);

  const state = await timerState(actor, now);
  if (state.running) throw new TimerError('already_running');
  // تایمرِ پارک‌شده باید اول تعیینِ تکلیف شود، وگرنه گم می‌شود.
  if (state.pending) throw new TimerError('already_running');

  await db.insert(workTimers)
    .values({ userId: actor.id, projectId, unitEntryId: entryId, startedAt: now })
    .onConflictDoUpdate({
      target: workTimers.userId,
      set: { projectId, unitEntryId: entryId, startedAt: now, pendingMinutes: null, pendingLogDate: null },
    });
}

/**
 * توقفِ تایمر.
 * ⚠️ زیرِ سقف ثبت می‌شود؛ بالای سقف **هیچ چیز ذخیره نمی‌شود** و پارک می‌گردد.
 */
export async function stopTimer(actor: Actor, description: string, now = new Date()) {
  const state = await timerState(actor, now);
  if (!state.running) throw new TimerError('not_running');

  const outcome = planStop(
    { projectId: state.running.projectId, startedAt: state.running.startedAt },
    now,
    await logZoneFor(actor),
  );

  if (outcome.action === 'park') {
    await db.update(workTimers).set({
      startedAt: null,
      pendingMinutes: outcome.minutes,
      pendingLogDate: outcome.logDate,
      updatedAt: now,
    }).where(eq(workTimers.userId, actor.id));
    return { parked: true, minutes: outcome.minutes };
  }

  if (outcome.minutes > 0) await assertCanLog(actor, outcome.projectId);
  /**
   * ⚠️ فقط همان تایمری که خواندیم (`startedAt`) و فقط یک بار: «توقف» ِ هم‌زمان از وب و ربات
   * هر دو تایمرِ روشن را می‌خواندند و دقیقه‌ها دوبار ثبت می‌شد.
   */
  const removed = await db.delete(workTimers)
    .where(and(eq(workTimers.userId, actor.id), eq(workTimers.startedAt, state.running.startedAt)))
    .returning({ id: workTimers.userId });
  if (removed.length === 0) throw new TimerError('not_running');
  if (outcome.minutes > 0) {
    await addOrMerge(actor, {
      projectId: outcome.projectId,
      unitEntryId: state.running.unitEntryId,
      logDate: outcome.logDate,
      minutes: outcome.minutes,
      description,
    });
  }
  return { parked: false, minutes: outcome.minutes };
}

/** تأییدِ تایمرِ پارک‌شده با دقیقهٔ اصلاح‌شدهٔ کاربر. */
export async function confirmPending(actor: Actor, minutes: number, now = new Date()) {
  const state = await timerState(actor, now);
  if (!state.pending) throw new TimerError('nothing_pending');
  // ⚠️ تأیید با صفر تایمر را دور می‌انداخت و باز «ساعت ثبت شد» می‌گفت؛ دور انداختن دکمهٔ خودش را دارد.
  if (!Number.isInteger(minutes) || minutes <= 0) throw new ForbiddenError('timelog.minutes');
  if (minutes > DAY_MINUTES) throw new ForbiddenError('timelog.too_long');
  await assertCanLog(actor, state.pending.projectId);

  const removed = await db.delete(workTimers)
    .where(and(eq(workTimers.userId, actor.id), isNull(workTimers.startedAt)))
    .returning({ id: workTimers.userId });
  if (removed.length === 0) throw new TimerError('nothing_pending');
  if (minutes > 0) {
    await addOrMerge(actor, {
      projectId: state.pending.projectId,
      unitEntryId: state.pending.unitEntryId,
      logDate: state.pending.logDate,
      minutes,
      description: '',
    });
  }
}

/** ازسرگیریِ تایمرِ پارک‌شده — زمانِ شمرده‌شده از دست نمی‌رود. */
export async function resumePending(actor: Actor, now = new Date()) {
  const state = await timerState(actor, now);
  if (!state.pending) throw new TimerError('nothing_pending');

  await db.update(workTimers).set({
    startedAt: resumeStartedAt(state.pending, now),
    pendingMinutes: null,
    pendingLogDate: null,
    // ⚠️ تایمرِ ازسرگرفته دوباره یادآورِ «روشن مانده» بگیرد.
    remindedAt: null,
    updatedAt: now,
  }).where(eq(workTimers.userId, actor.id));
}

/** دور انداختنِ تایمرِ پارک‌شده بدونِ ثبت. */
export async function discardPending(actor: Actor) {
  await db.delete(workTimers).where(eq(workTimers.userId, actor.id));
}

/* ------------------------------------------------------------------ *
 * ثبتِ ساعت
 * ------------------------------------------------------------------ */

export interface LogInput {
  projectId: number | null;
  /** ردیفِ کارکرد (۲.۲۱.۰) — نیامده/null = ساعتِ کلِ پروژه. */
  unitEntryId?: number | null;
  logDate: string;
  minutes: number;
  description: string;
}

/**
 * افزودن یا **ادغام** با ثبتِ همان روز و همان پروژه.
 *
 * ⚠️ یک روز + یک پروژه (+ یک ردیفِ کارکرد) = یک ردیف. وگرنه «چقدر امروز روی
 * پروژهٔ X» به چند ردیفِ تکه‌تکه تبدیل می‌شود و گزارش خواندنی نمی‌ماند.
 */
export async function addOrMerge(actor: Actor, input: LogInput, now = new Date()): Promise<number> {
  // مدت و تاریخ (۳.۲۵.۰): بی سقف ۹۹۹ ساعت و تاریخِ آینده/خالی پذیرفته می‌شد.
  const inputError = logInputError(input.minutes, input.logDate, await todayForLogs(actor, now));
  if (inputError) throw new ForbiddenError(`timelog.${inputError}`);
  if (!await canLogTime(actor, input.projectId)) throw new ForbiddenError('timelog.forbidden');
  // ⚠️ پروژهٔ منجمد ساعتِ تازه نمی‌پذیرد (`handle_log_time` → `block_if_frozen`).
  if (input.projectId) await assertNotFrozen(input.projectId, actor);
  const entryId = await resolveEntry(actor, input.projectId, input.unitEntryId);

  const existing = await db
    .select({ id: timelogs.id, minutes: timelogs.minutes, description: timelogs.description, createdAt: timelogs.createdAt })
    .from(timelogs)
    .where(and(
      eq(timelogs.userId, actor.id),
      input.projectId === null ? isNull(timelogs.projectId) : eq(timelogs.projectId, input.projectId),
      entryId === null ? isNull(timelogs.unitEntryId) : eq(timelogs.unitEntryId, entryId),
      eq(timelogs.logDate, input.logDate),
    ))
    .orderBy(timelogs.id)
    .limit(1);

  /**
   * ⚠️ ردیفِ قفل‌شده (بیرون از پنجرهٔ دوهفته‌ای) ادغام نمی‌شود: ثبتِ تازه روی همان تاریخ قفل را
   * دور می‌زد و به ردیفی که دیگر ویرایش‌پذیر نیست دقیقه اضافه می‌کرد. ردیفِ جدا ساخته می‌شود.
   */
  const row = existing[0] && isEditable(existing[0].createdAt, now) ? existing[0] : undefined;
  if (row && row.minutes + input.minutes > DAY_MINUTES) throw new ForbiddenError('timelog.day_cap');
  if (!row) {
    const inserted = await db.insert(timelogs).values({
      projectId: input.projectId,
      unitEntryId: entryId,
      userId: actor.id,
      logDate: input.logDate,
      minutes: input.minutes,
      description: input.description.trim(),
    }).returning({ id: timelogs.id });

    await audit(actor, 'timelog.add', inserted[0]!.id, input);
    return inserted[0]!.id;
  }

  await db.update(timelogs).set({
    minutes: row.minutes + input.minutes,
    description: mergeDescriptions(row.description, input.description),
    updatedAt: new Date(),
  }).where(eq(timelogs.id, row.id));

  await audit(actor, 'timelog.merge', row.id, input);
  return row.id;
}

export interface HoursListFilter {
  from?: string | null;
  to?: string | null;
  /** نامِ پروژه (شامل) — ساعتِ عمومی عنوان ندارد، پس با فیلترِ نام بیرون می‌ماند. */
  project?: string | null;
  page?: number;
  perPage?: number;
}

/**
 * ساعت‌های خودِ کاربر — پورتِ `view_hours()`: بازه/نامِ پروژه، صفحه‌بندیِ ۱۵تایی،
 * جمعِ دقیقه‌های بازه. تازه‌ترین اول.
 */
export async function myLogs(actor: Actor, filter: HoursListFilter = {}, now = new Date()) {
  const perPage = filter.perPage ?? HOURS_PER_PAGE;
  const conds: SQL[] = [eq(timelogs.userId, actor.id)];
  if (filter.from) conds.push(gte(timelogs.logDate, filter.from));
  if (filter.to) conds.push(lte(timelogs.logDate, filter.to));
  if (filter.project) {
    // نامِ پروژه یا نامِ ردیفِ کارکرد (۲.۲۱.۰).
    const like = `%${filter.project.replace(/[%_\\]/g, '')}%`;
    conds.push(or(ilike(projects.title, like), ilike(unitEntries.name, like))!);
  }
  const where = and(...conds);

  const [summary] = await db
    .select({ n: sql<number>`count(*)::int`, minutes: sql<number>`coalesce(sum(${timelogs.minutes}), 0)::int` })
    .from(timelogs)
    .leftJoin(projects, eq(projects.id, timelogs.projectId))
    .leftJoin(unitEntries, eq(unitEntries.id, timelogs.unitEntryId))
    .where(where);
  const total = summary?.n ?? 0;
  const { page, pages } = clampPage(filter.page ?? 1, total, perPage);

  const rows = await db
    .select({
      id: timelogs.id,
      projectId: timelogs.projectId,
      unitEntryId: timelogs.unitEntryId,
      projectTitle: projects.title,
      entryName: unitEntries.name,
      logDate: timelogs.logDate,
      minutes: timelogs.minutes,
      description: timelogs.description,
      createdAt: timelogs.createdAt,
    })
    .from(timelogs)
    .leftJoin(projects, eq(projects.id, timelogs.projectId))
    .leftJoin(unitEntries, eq(unitEntries.id, timelogs.unitEntryId))
    .where(where)
    .orderBy(desc(timelogs.logDate), desc(timelogs.id))
    .limit(perPage)
    .offset((page - 1) * perPage);

  return {
    // ⚠️ `projectTitle` همان برچسبِ نمایشی است: «پروژه» یا «پروژه - نامِ ردیف» (۲.۲۱.۰).
    rows: rows.map(({ entryName, ...r }) => ({
      ...r,
      projectTitle: r.projectTitle === null ? null : entryLabel(r.projectTitle, entryName),
      editable: isEditable(r.createdAt, now),
    })),
    total,
    page,
    pages,
    rangeMinutes: summary?.minutes ?? 0,
  };
}

/** عنوانِ پروژه‌هایی که کاربر رویشان ساعت زده — پیشنهادِ فیلترِ نام (پورتِ `project_ids_for_user`). */
export async function loggedProjectTitles(actor: Actor): Promise<string[]> {
  const rows = await db
    .selectDistinct({ title: projects.title })
    .from(timelogs)
    .innerJoin(projects, eq(projects.id, timelogs.projectId))
    .where(eq(timelogs.userId, actor.id))
    .orderBy(projects.title);
  return rows.map((r) => r.title);
}

/**
 * جمعِ ساعتِ «این هفته» (هفتهٔ تقویمی از روزِ شروعِ تنظیمات) و «این ماه» — پورتِ
 * افزونه. ⚠️ پیش از این «هفته» هفت روزِ گذشته بود و با گزارش‌ها نمی‌خواند.
 */
export async function myTotals(actor: Actor, now = new Date(), weekStart = 0) {
  const today = await todayForLogs(actor, now);
  const week = weekRange(today, weekStart);
  const month = monthRange(today);
  const rows = await db
    .select({
      week: sql<number>`coalesce(sum(case when ${timelogs.logDate} >= ${week.from} and ${timelogs.logDate} <= ${week.to} then ${timelogs.minutes} else 0 end), 0)::int`,
      month: sql<number>`coalesce(sum(case when ${timelogs.logDate} >= ${month.from} and ${timelogs.logDate} <= ${month.to} then ${timelogs.minutes} else 0 end), 0)::int`,
      total: sql<number>`coalesce(sum(${timelogs.minutes}), 0)::int`,
    })
    .from(timelogs)
    .where(eq(timelogs.userId, actor.id));

  return { week: rows[0]?.week ?? 0, month: rows[0]?.month ?? 0, total: rows[0]?.total ?? 0 };
}

/**
 * «هفتهٔ من» (۳.۹.۰) — دقیقه‌های هر روزِ هفتهٔ جاریِ **خودِ** کاربر، برای کادرِ کنارِ «ثبتِ ساعت»
 * در داشبورد. فقط ردیف‌های خودش (userId)؛ یک پرس‌وجوی گروه‌بندی‌شده.
 */
export async function myWeek(actor: Actor, now = new Date(), weekStart = 0) {
  const today = await todayForLogs(actor, now);
  const dates = weekDates(today, weekStart);
  const rows = await db
    .select({ date: timelogs.logDate, minutes: sql<number>`coalesce(sum(${timelogs.minutes}), 0)::int` })
    .from(timelogs)
    .where(and(eq(timelogs.userId, actor.id), gte(timelogs.logDate, dates[0]!), lte(timelogs.logDate, dates[6]!)))
    .groupBy(timelogs.logDate);
  return buildWeek(today, weekStart, new Map(rows.map((r) => [r.date, r.minutes])));
}

/** ویرایشِ یک ثبت — فقط صاحبش و فقط داخلِ پنجرهٔ ویرایش. */
export async function updateLog(
  actor: Actor,
  logId: number,
  input: { minutes: number; description: string; logDate?: string; projectId?: number | null; unitEntryId?: number | null },
  now = new Date(),
) {
  const rows = await db.select().from(timelogs).where(eq(timelogs.id, logId));
  const row = rows[0];
  if (!row) throw new ForbiddenError('timelog.not_found');

  // ⚠️ مدیر هم ثبتِ دیگری را ویرایش نمی‌کند — این عددِ حقوقِ اوست.
  if (row.userId !== actor.id) throw new ForbiddenError('timelog.not_yours');
  if (!isEditable(row.createdAt, now)) throw new ForbiddenError('timelog.window_closed');
  // ⚠️ همان قاعدهٔ ثبت (`total > 0`): ویرایش پیش از این صفر یا منفی را هم می‌پذیرفت.
  if (!Number.isInteger(input.minutes) || input.minutes <= 0) throw new ForbiddenError('timelog.minutes');
  if (input.minutes > DAY_MINUTES) throw new ForbiddenError('timelog.too_long');
  if (input.logDate && input.logDate > await todayForLogs(actor, now)) throw new ForbiddenError('timelog.future');
  // ⚠️ همان قفلی که ثبت، حذف و تایمر دارند — ویرایش نداشت (`block_if_frozen`).
  if (row.projectId) await assertNotFrozen(row.projectId, actor);

  // پورتِ افزونه: تاریخ و پروژه هم ویرایش‌پذیرند (ثبتِ روزِ اشتباه را نباید حذف و دوباره ساخت).
  const nextProject = input.projectId === undefined ? row.projectId : input.projectId;
  if (input.projectId !== undefined && input.projectId !== row.projectId) {
    if (!await canLogTime(actor, input.projectId)) throw new ForbiddenError('timelog.forbidden');
  }
  const nextDate = input.logDate && /^\d{4}-\d{2}-\d{2}$/.test(input.logDate) ? input.logDate : row.logDate;
  // ردیفِ کارکرد (۲.۲۱.۰): با عوض‌شدنِ پروژه، ردیفِ پروژهٔ قبلی دیگر معنا ندارد.
  const projectChanged = nextProject !== row.projectId;
  const nextEntry = await resolveEntry(
    actor, nextProject,
    input.unitEntryId !== undefined ? input.unitEntryId : (projectChanged ? null : row.unitEntryId),
  );

  await db.update(timelogs).set({
    minutes: input.minutes,
    description: input.description.trim(),
    logDate: nextDate,
    projectId: nextProject,
    unitEntryId: nextEntry,
    updatedAt: now,
  }).where(eq(timelogs.id, logId));

  await audit(actor, 'timelog.update', logId, input);
}

export async function deleteLog(actor: Actor, logId: number, now = new Date()) {
  const rows = await db.select().from(timelogs).where(eq(timelogs.id, logId));
  const row = rows[0];
  if (!row) return;

  if (row.userId !== actor.id) throw new ForbiddenError('timelog.not_yours');
  if (!isEditable(row.createdAt, now)) throw new ForbiddenError('timelog.window_closed');
  if (row.projectId) await assertNotFrozen(row.projectId, actor);

  await db.delete(timelogs).where(eq(timelogs.id, logId));
  await audit(actor, 'timelog.delete', logId, row);
}

export { canViewSection, users, gte };
