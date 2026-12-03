import { randomUUID } from 'node:crypto';
import { and, eq, gte, inArray, isNotNull, isNull, lte, lt, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import {
  absences, auditLog, availabilitySlots, meetingAttendees, meetings, projects, reminders, schedulerStamps, timelogs, userRoles, users, workTimers,
} from '@/db/schema';
import { notify, purgeOld } from '@/server/notifications/service';
import { purgeMessages } from '@/server/messaging/service';
import { getSystemConfig } from '@/server/settings/system-service';
import {
  dueNudges, dueOffsets, elapsedFor, localParts, needsTimerReminder,
  previousDay, RETENTION_DAYS, retentionCutoff, shouldRunCleanup,
} from '@/domain/scheduler/tick';
import { runDailyReport } from './daily-report';
import { notifyOverdueOnboarding } from '@/server/onboarding/service';
import { runBackupIfDue } from '@/server/backup/run';
import { formatDateTime } from '@/i18n/datetime';
import { briefDue } from '@/domain/telegram/brief';
import { eveningDue, normalizePrefs, quietEnded, quietLength } from '@/domain/telegram/prefs';
import { weekdayOfDate } from '@/domain/availability/weekly';

/**
 * تیکِ زمان‌بند — پورتِ `Core\.
 *
 * ⚠️ هر کار **خودبسنده و idempotent** است: تیکِ دیر رسیده باز هم تحویل
 * می‌دهد و تیکِ تکراری چیزی را دوباره نمی‌فرستد. زمان‌بند از بیرون تیک می‌خورد، پس
 * یک زمان‌بندِ بیرونی مسیرِ `/api/cron/tick` را صدا می‌زند.
 */

/* ------------------------------------------------------------------ *
 * مهرها
 * ------------------------------------------------------------------ */

async function readStamp(key: string): Promise<string | null> {
  const rows = await db.select({ value: schedulerStamps.value })
    .from(schedulerStamps).where(eq(schedulerStamps.key, key));
  return rows[0]?.value ?? null;
}

async function writeStamp(key: string, value: string): Promise<void> {
  await db.insert(schedulerStamps).values({ key, value })
    .onConflictDoUpdate({
      target: schedulerStamps.key,
      set: { value, updatedAt: new Date() },
    });
}

/**
 * قفلِ تیک (۳.۱۱.۰) — دو تیکِ هم‌زمان نباید با هم کار کنند.
 *
 * ⚠️ چرا: هنگامِ استقرار، تیکِ برنامهٔ قدیمی هنوز در حالِ فرستادن بود که cron ِ کانتینرِ تازه
 * بلافاصله تیکِ دیگری زد؛ هر دو «مهرِ یادآوری» را خالی دیدند و آرورا دو ایمیلِ «ساعتِ امروز را
 * ثبت نکرده‌اید» گرفت (۲۰۲۶-۱۱-۱۷). گرفتنِ قفل یک دستورِ اتمی است: فقط وقتی ردیف نیست یا از
 * ۴ دقیقه کهنه‌تر است (تیکِ قبلی وسطِ کار مُرده) گرفته می‌شود — کمتر از فاصلهٔ ۵ دقیقه‌ایِ cron.
 */
const TICK_LEASE = 'tick:lease';
/**
 * ⚠️ مقدارِ قفل یک نشانِ یکتای همین تیک است (ممیزیِ ۲۰۲۶-۱۲): پیش از این آزادسازی بی‌شرط بود؛
 * تیکی که بیش از ۴ دقیقه طول کشید و قفلش را تیکِ دیگری گرفت، در پایان قفلِ **آن** تیک را پاک
 * می‌کرد و تیکِ سوم هم‌زمان راه می‌افتاد.
 */
async function claimTick(now: Date): Promise<string | null> {
  const token = `${now.toISOString()}#${randomUUID()}`;
  const rows = await db.execute(sql`
    insert into scheduler_stamps (key, value, updated_at) values (${TICK_LEASE}, ${token}, now())
    on conflict (key) do update set value = excluded.value, updated_at = now()
      where scheduler_stamps.updated_at < now() - interval '4 minutes'
    returning key`);
  return (rows as unknown as unknown[]).length > 0 ? token : null;
}
async function releaseTick(token: string): Promise<void> {
  // فقط قفلِ خودِ همین تیک — اگر تیکِ دیگری قفلِ کهنه را گرفته، دست نمی‌خورد.
  await db.delete(schedulerStamps)
    .where(and(eq(schedulerStamps.key, TICK_LEASE), eq(schedulerStamps.value, token)))
    .catch(() => undefined);
}

export interface TickReport {
  /** تیکِ دیگری در جریان بود — این یکی کاری نکرد. */
  skipped?: boolean;
  reminders: number;
  meetings: number;
  timers: number;
  nudges: number;
  cleaned: boolean;
  /** خبرهای ایمیلِ تازه (۲.۶۳.۰). */
  newMail: number;
  /** پروژه‌های دوره‌ای که قیمتشان هم‌گام شد (۳.۲۱.۰) — روزی یک بار. */
  billing: number;
  dailyReport: boolean;
  /** یادآوریِ کارهای آنبوردینگِ عقب‌افتاده — هر کار یک بار. */
  onboarding: number;
  /** پشتیبانِ روزانه شروع شد؟ (کارِ واقعی بی‌انتظار در پس‌زمینه می‌رود.) */
  backup: boolean;
  /** گزارشِ صبحگاهیِ تلگرام — شمارِ فرستاده‌ها (۲.۱۴.۰). */
  briefs: number;
  /** گزارشِ عصرِ تلگرام (۲.۴۱.۰). */
  evenings: number;
  /** خلاصهٔ پایانِ ساعتِ سکوت (۲.۴۱.۰). */
  quietDigests: number;
}

/* ------------------------------------------------------------------ *
 * یادآورهای شخصی
 * ------------------------------------------------------------------ */

/** کلیدِ بدنهٔ یادآور به‌ازای پیش‌آگاهی — هر گزینه کلیدِ خودش را دارد تا ترجمه‌پذیر بماند. */
function reminderBody(lead: number): string {
  // ⚠️ بدونِ شکستِ خط در کلید — استخراج‌گرِ ترجمه «\n» ِ کد را با خطِ واقعی جور نمی‌کند.
  if (lead === 0) return '{body} — موعد: {when}';
  if (lead === 10) return '{body} — موعد: {when} (۱۰ دقیقه قبل)';
  if (lead === 60) return '{body} — موعد: {when} (۱ ساعت قبل)';
  if (lead === 1440) return '{body} — موعد: {when} (۱ روز قبل)';
  return '{body} — موعد: {when} ({n} دقیقه قبل)';
}

async function runReminders(now: Date): Promise<number> {
  const rows = await db
    .select({
      id: reminders.id,
      userId: reminders.userId,
      body: reminders.body,
      remindAt: reminders.remindAt,
      leadMinutes: reminders.leadMinutes,
      sentOffsets: reminders.sentOffsets,
      timezone: users.timezone,
    })
    .from(reminders)
    .leftJoin(users, eq(users.id, reminders.userId))
    .where(eq(reminders.isSent, false));

  let sent = 0;
  for (const row of rows) {
    const due = dueOffsets(row, now);
    if (due.length === 0) continue;

    /*
     * ⚠️ مهر **پیش از** ارسال (ممیزیِ ۲۰۲۶-۱۲) — همان قاعدهٔ تلنگرِ ساعت: ارسال چند ثانیه طول
     * می‌کشد و اگر وسطش خطا می‌داد یا تیکِ دیگری می‌رسید، همان یادآور دوباره فرستاده می‌شد.
     * فهرستِ فرستاده‌شده‌ها در همان پاس به‌روز می‌شود، وگرنه دو فاصله که هم‌زمان سررسیده‌اند در
     * تیکِ بعدی دوباره می‌سوزند.
     */
    const merged = [...new Set([...(row.sentOffsets ?? []), ...due])];
    const allLeads = row.leadMinutes?.length ? row.leadMinutes : [0];
    await db.update(reminders)
      .set({
        sentOffsets: merged,
        isSent: allLeads.every((l) => merged.includes(l)),
        updatedAt: new Date(),
      })
      .where(eq(reminders.id, row.id));

    for (const lead of due) {
      await notify([row.userId], {
        type: 'reminder',
        title: 'یادآور',
        // ⚠️ کلید + پارامتر، نه متنِ آماده — هر گیرنده به زبانِ خودش می‌گیرد.
        // بدنه: متن + «موعد: …» به وقتِ خودِ کاربر + برچسبِ پیش‌آگاهی (پورتِ `reminder_due()`).
        body: reminderBody(lead),
        params: { body: row.body, when: formatDateTime(row.remindAt, row.timezone || undefined), n: lead },
        url: '/meetings?tab=reminders',
      });
      sent += 1;
    }
  }
  return sent;
}

/* ------------------------------------------------------------------ *
 * جلسه‌های نزدیک
 * ------------------------------------------------------------------ */

async function runMeetingSoon(now: Date): Promise<number> {
  const soon = new Date(now.getTime() + 60 * 60_000);
  // ⚠️ ۳۰ دقیقه مهلت زیرِ «اکنون» (پورتِ `due_soon()`): اگر تیکی از دست رفت و
  // شروع کمی گذشت، دعوت‌شده باز هم — کمی دیر — خبردار می‌شود، نه هیچ‌وقت.
  // `reminded` یک‌بار‌بودن را تضمین می‌کند.
  const grace = new Date(now.getTime() - 30 * 60_000);

  const rows = await db
    .select({
      id: meetings.id, title: meetings.title, meetAt: meetings.meetAt,
      location: meetings.location, createdBy: meetings.createdBy,
    })
    .from(meetings)
    // ⚠️ جلسهٔ پروژهٔ حذف‌شده یادآوری نمی‌گیرد (ممیزیِ ۲۰۲۶-۱۲) — جلسهٔ بی‌پروژه می‌ماند.
    .leftJoin(projects, eq(projects.id, meetings.projectId))
    .where(and(
      eq(meetings.reminded, false),
      gte(meetings.meetAt, grace),
      lte(meetings.meetAt, soon),
      isNull(projects.deletedAt),
    ));

  let sent = 0;
  for (const meeting of rows) {
    /*
     * ⚠️ مهر **پیش از** ارسال و به شکلِ «برداشتنِ» اتمی (ممیزیِ ۲۰۲۶-۱۲): فقط اگر هنوز
     * `reminded=false` است؛ اگر اجرای دیگری زودتر برداشته، این یکی نمی‌فرستد. مهر حتی وقتی
     * شرکت‌کننده‌ای نیست هم زده می‌شود، وگرنه هر تیک دوباره همین جلسه را وارسی می‌کند.
     */
    const claimed = await db.update(meetings).set({ reminded: true, updatedAt: new Date() })
      .where(and(eq(meetings.id, meeting.id), eq(meetings.reminded, false)))
      .returning({ id: meetings.id });
    if (claimed.length === 0) continue;

    const attendees = await db.select({ userId: meetingAttendees.userId })
      .from(meetingAttendees).where(eq(meetingAttendees.meetingId, meeting.id));
    // R-MEET-04 — سازنده هم یادآوری می‌گیرد؛ او هم باید حاضر شود.
    const recipients = [...new Set([...attendees.map((a) => a.userId), meeting.createdBy])];

    if (recipients.length > 0) {
      const location = meeting.location.trim();
      await notify(recipients, {
        type: 'meeting_soon',
        title: 'یادآوری جلسه: {title}',
        body: location ? 'زمان: {when} · مکان: {location}' : 'زمان: {when}',
        // ساعت به وقتِ هر گیرنده (`times`)، نه سامانه.
        params: { title: meeting.title, location },
        times: { when: meeting.meetAt },
        url: `/meetings?meeting=${meeting.id}`,
      });
      sent += 1;
    }
  }
  return sent;
}

/* ------------------------------------------------------------------ *
 * تایمرِ رهاشده
 * ------------------------------------------------------------------ */

async function runTimerWatch(now: Date): Promise<number> {
  const rows = await db
    .select({
      userId: workTimers.userId,
      startedAt: workTimers.startedAt,
      remindedAt: workTimers.remindedAt,
    })
    .from(workTimers)
    .where(isNotNull(workTimers.startedAt));

  let sent = 0;
  for (const timer of rows) {
    const minutes = elapsedFor(timer.startedAt!, now);
    if (!needsTimerReminder({ minutes, alreadyReminded: timer.remindedAt !== null })) continue;

    await notify([timer.userId], {
      type: 'timer_running',
      title: 'تایمرِ کار روشن مانده',
      // ساعت **و** دقیقه — پیش از این دقیقه‌ها دور ریخته می‌شد (`hس mد` ِ نسخهٔ قبلی).
      body: 'تایمرتان {h} ساعت و {m} دقیقه است که روشن مانده.',
      params: { h: Math.floor(minutes / 60), m: Math.floor(minutes % 60) },
      url: '/hours',
    });
    await db.update(workTimers).set({ remindedAt: now })
      .where(eq(workTimers.userId, timer.userId));
    sent += 1;
  }
  return sent;
}

/* ------------------------------------------------------------------ *
 * تلنگرِ ثبتِ ساعت
 * ------------------------------------------------------------------ */

async function runTimelogNudges(now: Date): Promise<number> {
  /*
   * ⚠️ عضوِ بی منطقهٔ زمانیِ شخصی ← منطقهٔ زمانیِ برنامه (۳.۱۱.۱)، مثلِ گزارشِ صبح/عصر. پیش از این
   * به UTC می‌افتاد: با برنامهٔ «برلین»، یادآورِ «ساعتِ امروز» ساعتِ ۲۳ می‌رسید، نه ۲۲.
   */
  const systemTz = (await getSystemConfig()).timezone;
  // ⚠️ فقط اعضای **فعال** — عضوِ سابق هرگز تلنگرِ ثبتِ ساعت نمی‌گیرد.
  const members = await db
    .selectDistinct({
      id: users.id,
      timezone: users.timezone,
      memberState: users.memberState,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .where(eq(userRoles.role, 'member'));

  let sent = 0;
  for (const member of members) {
    // ⚠️ «فعال» — نه «می‌تواند وارد شود»: عضوِ «فقط مالی» وارد می‌شود ولی دیگر
    // ساعت نمی‌زند، پس «ساعتِ امروز را ثبت نکرده‌اید» برای او بی‌معناست.
    if (member.memberState !== 'active' || member.deletedAt !== null) continue;

    const slots = await db.selectDistinct({ weekday: availabilitySlots.weekday })
      .from(availabilitySlots).where(eq(availabilitySlots.userId, member.id));
    // بدونِ برنامهٔ هفتگی معیاری برای «در دسترس بودن» نیست.
    if (slots.length === 0) continue;

    const local = localParts(now, member.timezone || systemTz);
    const yesterday = previousDay(local.date);

    const [stampToday, stampYesterday, absent, logged] = await Promise.all([
      readStamp(`nudge:today:${member.id}`),
      readStamp(`nudge:yesterday:${member.id}`),
      db.select({ from: absences.fromDate, to: absences.toDate }).from(absences)
        .where(and(
          eq(absences.userId, member.id),
          lte(absences.fromDate, local.date),
          gte(absences.toDate, yesterday),
        )),
      db.selectDistinct({ logDate: timelogs.logDate }).from(timelogs)
        .where(and(
          eq(timelogs.userId, member.id),
          inArray(timelogs.logDate, [local.date, yesterday]),
        )),
    ]);

    const absentDates = [local.date, yesterday]
      .filter((d) => absent.some((a) => a.from <= d && a.to >= d));

    const due = dueNudges({
      local,
      availableWeekdays: slots.map((s) => s.weekday),
      lastTodayStamp: stampToday,
      lastYesterdayStamp: stampYesterday,
      absentDates,
      loggedDates: logged.map((l) => l.logDate),
    });

    for (const kind of due) {
      const date = kind === 'today' ? local.date : yesterday;
      /*
       * ⚠️ مهر **پیش از** فرستادن (۳.۱۱.۰): فرستادنِ ایمیل چند ثانیه طول می‌کشد و تا وقتی مهر
       * ثبت نشده بود، هر اجرای دیگری همان یادآوری را دوباره می‌فرستاد. اگر ارسال نصفه بماند،
       * بدترین حالت یک یادآورِ کمتر است، نه دوتا.
       */
      await writeStamp(`nudge:${kind}:${member.id}`, date);
      await notify([member.id], {
        type: 'no_timelog',
        title: kind === 'today' ? 'ساعتِ امروز را ثبت نکرده‌اید' : 'ساعتِ دیروز ثبت نشد',
        body: 'برای {date} ساعتی ثبت نشده است.',
        params: { date },
        url: '/hours',
      });
      sent += 1;
    }
  }
  return sent;
}

/* ------------------------------------------------------------------ *
 * پاک‌سازیِ روزانه
 * ------------------------------------------------------------------ */

async function runCleanup(now: Date): Promise<boolean> {
  // ⚠️ «امروز» ِ برنامه، نه UTC (ممیزیِ ۲۰۲۶-۱۲) — مرزِ روز با نیمه‌شبِ منطقهٔ سامانه.
  const today = localParts(now, (await getSystemConfig()).timezone).date;
  if (!shouldRunCleanup(await readStamp('cleanup'), today)) return false;

  // ⚠️ مهر **پیش از** اجرا زده می‌شود تا خطای وسطِ کار حلقه نسازد.
  await writeStamp('cleanup', today);

  /**
   * یادآور یک هفته پس از موعد پاک می‌شود، فرستاده‌شده یا نه — پورتِ
   * `Reminders::purge_old`. ⚠️ پیش از این فقط فرستاده‌ها پاک می‌شدند و یادآوری
   * که هرگز فرستاده نشد (مثلاً چون زمان‌بند خاموش بود) تا ابد در فهرست می‌ماند.
   */
  await db.delete(reminders).where(
    lt(reminders.remindAt, new Date(`${retentionCutoff(now, RETENTION_DAYS.reminders)}T00:00:00Z`)),
  );
  // ⚠️ جلسه‌ها دیگر پاک نمی‌شوند (ممیزیِ ۲۰۲۶-۱۲) — تاریخچهٔ تبِ «جلسه‌ها» ی پروژه؛ ببینید RETENTION_DAYS.
  await db.delete(absences).where(
    lt(absences.toDate, retentionCutoff(now, RETENTION_DAYS.absences)),
  );
  await purgeOld(RETENTION_DAYS.notifications);

  /**
   * لاگِ ممیزیِ کهنه.(90)`.
   *
   * ⚠️ این تا امروز **جا افتاده بود**: ثابتِ `RETENTION_DAYS.activity` تعریف
   * شده بود ولی هیچ‌کس مصرفش نمی‌کرد، پس جدول بی‌مرز رشد می‌کرد. یک ثابتِ
   * مرده بدتر از نبودنش است: خواننده فکر می‌کند کار انجام می‌شود.
   *
   * ⚠️ فقط `audit_log` — دادهٔ مالی و پروژه دست نمی‌خورد.
   */
  await db.delete(auditLog).where(
    lt(auditLog.createdAt, new Date(`${retentionCutoff(now, RETENTION_DAYS.activity)}T00:00:00Z`)),
  );

  // ⚠️ پنجرهٔ پیام‌ها **پیکربندی‌پذیر** است و پیش‌فرضش «هرگز»؛ برخلافِ
  // بقیه که ثابت‌اند. مالک باید آگاهانه انتخابش کند.
  const { msgPurgeDays } = await getSystemConfig();
  await purgeMessages(msgPurgeDays);

  // آپلودهای تکه‌ایِ رهاشده (۳.۱۰.۰، بیش از ۴۸ ساعت بی‌حرکت) — تکه‌های موقت در Nextcloud/S3 هم.
  // ⚠️ import ِ پویا: chunked → سرویسِ فایل → … → زمان‌بند حلقه می‌ساخت و در Turbopack تابع‌ها undefined می‌شدند.
  await import('@/server/files/chunked')
    .then(({ purgeStaleUploads }) => purgeStaleUploads(now))
    .catch((error) => console.error('[scheduler] uploads purge', error));

  return true;
}

/* ------------------------------------------------------------------ *
 * گزارشِ صبحگاهیِ تلگرام (۲.۱۴.۰)
 * ------------------------------------------------------------------ */

/**
 * ⚠️ «مزاحم نشدن» در `briefDue`: یک بار در روز، بعد از ساعتِ خودِ کاربر و پیش
 * از ظهر، فقط روزِ کاریِ او و نه در مرخصی. گزارشِ خالی هم فرستاده نمی‌شود
 * (`sendMorningBrief`) ولی مهرِ روز می‌خورد تا تا فردا دوباره سنجیده نشود.
 */
async function runMorningBriefs(now: Date): Promise<number> {
  const { telegramEnabled } = await import('@/server/settings/telegram-service');
  if (!(await telegramEnabled())) return 0;
  const rows = await db.select({
    id: users.id, timezone: users.timezone, briefAt: users.briefAt, muted: users.telegramMuted,
    memberState: users.memberState, deletedAt: users.deletedAt,
  }).from(users).where(and(sql`${users.telegramChatId} <> ''`, eq(users.telegramOff, false)));
  const systemTz = (await getSystemConfig()).timezone;
  let sent = 0;
  for (const u of rows) {
    if (u.memberState !== 'active' || u.deletedAt !== null || (u.muted ?? []).includes('brief')) continue;
    const local = localParts(now, u.timezone || systemTz);
    const key = `brief:${u.id}`;
    const [stamp, slots, absent] = await Promise.all([
      readStamp(key),
      db.selectDistinct({ weekday: availabilitySlots.weekday }).from(availabilitySlots).where(eq(availabilitySlots.userId, u.id)),
      db.select({ id: absences.id }).from(absences)
        .where(and(eq(absences.userId, u.id), lte(absences.fromDate, local.date), gte(absences.toDate, local.date))),
    ]);
    const due = briefDue({
      briefAt: u.briefAt, local, lastSent: stamp, workDays: slots.map((s) => s.weekday),
      weekday: weekdayOfDate(local.date) ?? 0, onLeave: absent.length > 0,
    });
    if (!due) continue;
    // ⚠️ مهر پیش از ارسال: خطای وسطِ کار حلقهٔ «هر تیک یک پیام» نمی‌سازد.
    await writeStamp(key, local.date);
    const { sendMorningBrief } = await import('@/server/telegram/bot');
    if (await sendMorningBrief(u.id).catch(() => false)) sent += 1;
  }
  return sent;
}

/* ------------------------------------------------------------------ *
 * گزارشِ عصر و خلاصهٔ پایانِ سکوت (۲.۴۱.۰)
 * ------------------------------------------------------------------ */

const hhmm = (p: { hour: number; minute: number }) => `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;

async function telegramUsers() {
  const { telegramEnabled } = await import('@/server/settings/telegram-service');
  if (!(await telegramEnabled())) return [];
  return db.select({
    id: users.id, timezone: users.timezone, prefs: users.telegramPrefs,
    memberState: users.memberState, deletedAt: users.deletedAt,
  }).from(users).where(and(sql`${users.telegramChatId} <> ''`, eq(users.telegramOff, false)));
}

/** گزارشِ عصر — همان قاعده‌های «مزاحم نشدن» ِ گزارشِ صبح: یک بار، روزِ کاری، نه در مرخصی. */
async function runEveningReports(now: Date): Promise<number> {
  const systemTz = (await getSystemConfig()).timezone;
  let sent = 0;
  for (const u of await telegramUsers()) {
    if (u.memberState !== 'active' || u.deletedAt !== null) continue;
    const prefs = normalizePrefs(u.prefs);
    if (!prefs.evening) continue;
    const local = localParts(now, u.timezone || systemTz);
    const key = `evening:${u.id}`;
    const [stamp, slots, absent] = await Promise.all([
      readStamp(key),
      db.selectDistinct({ weekday: availabilitySlots.weekday }).from(availabilitySlots).where(eq(availabilitySlots.userId, u.id)),
      db.select({ id: absences.id }).from(absences)
        .where(and(eq(absences.userId, u.id), lte(absences.fromDate, local.date), gte(absences.toDate, local.date))),
    ]);
    if (!eveningDue({
      at: prefs.evening, local: { date: local.date, time: hhmm(local) }, lastSent: stamp,
      workDays: slots.map((s) => s.weekday), weekday: weekdayOfDate(local.date) ?? 0, onLeave: absent.length > 0,
    })) continue;
    // ⚠️ مهر پیش از ارسال — همان قاعدهٔ گزارشِ صبح.
    await writeStamp(key, local.date);
    const { sendEveningReport } = await import('@/server/telegram/bot');
    if (await sendEveningReport(u.id).catch(() => false)) sent += 1;
  }
  return sent;
}

/** پایانِ ساعتِ سکوت ← یک پیام با اعلان‌هایی که در این بازه به تلگرام نرفتند. */
async function runQuietDigests(now: Date): Promise<number> {
  const systemTz = (await getSystemConfig()).timezone;
  let sent = 0;
  for (const u of await telegramUsers()) {
    if (u.memberState !== 'active' || u.deletedAt !== null) continue;
    const prefs = normalizePrefs(u.prefs);
    if (!prefs.quiet) continue;
    const local = localParts(now, u.timezone || systemTz);
    const key = `quiet:${u.id}`;
    if (!quietEnded(hhmm(local), local.date, prefs.quiet, await readStamp(key))) continue;
    await writeStamp(key, local.date);
    // بازه: از آغازِ سکوت تا الان (پایانِ سکوت + چند دقیقهٔ تیک).
    const since = new Date(now.getTime() - (quietLength(prefs.quiet) + 125) * 60_000);
    const { sendQuietDigest } = await import('@/server/telegram/bot');
    if (await sendQuietDigest(u.id, since, prefs.off).catch(() => false)) sent += 1;
  }
  return sent;
}

/* ------------------------------------------------------------------ *
 * تیک
 * ------------------------------------------------------------------ */

/** یک تیکِ کامل. هر کار مستقل است؛ خطای یکی بقیه را نمی‌خواباند. */
export async function runTick(now = new Date()): Promise<TickReport> {
  const report: TickReport = {
    reminders: 0, meetings: 0, timers: 0, nudges: 0, cleaned: false, dailyReport: false, onboarding: 0, backup: false, briefs: 0,
    evenings: 0, quietDigests: 0, newMail: 0, billing: 0,
  };
  // تیکِ دیگری در جریان است (مثلاً لحظهٔ استقرار) ← هیچ کاری نکن؛ تیکِ بعدی ۵ دقیقهٔ دیگر.
  const lease = await claimTick(now);
  if (!lease) return { ...report, skipped: true };
  try {

    const jobs: Array<[keyof TickReport, () => Promise<number | boolean>]> = [
      ['reminders', () => runReminders(now)],
      ['meetings', () => runMeetingSoon(now)],
      ['timers', () => runTimerWatch(now)],
      ['nudges', () => runTimelogNudges(now)],
      ['dailyReport', () => runDailyReport(now)],
      ['onboarding', () => notifyOverdueOnboarding(now)],
      ['backup', () => runBackupIfDue(now)],
      ['briefs', () => runMorningBriefs(now)],
      ['evenings', () => runEveningReports(now)],
      ['quietDigests', () => runQuietDigests(now)],
      ['newMail', () => runNewMail(now)],
      ['billing', () => runRecurringBilling(now)],
      ['cleaned', () => runCleanup(now)],
    ];

    for (const [key, job] of jobs) {
      try {
        // @ts-expect-error — هر کار نوعِ خودش را برمی‌گرداند (شمارش یا پرچم).
        report[key] = await job();
      } catch (error) {
        // ⚠️ شکستِ یک کار نباید بقیه را از تیک بیندازد.
        console.error(`[cron] ${key}`, error);
      }
    }

    await writeStamp('last_tick', now.toISOString());
    return report;
  } finally {
    await releaseTick(lease);
  }
}

/**
 * پرداختِ دوره‌ای (۳.۲۱.۰) — روزی یک بار قیمتِ پروژه‌های دوره‌ای را با دوره‌هایی که
 * تا امروز شروع شده‌اند هم‌گام می‌کند؛ ماهِ تازه بی‌آنکه کسی صفحهٔ پروژه را باز کند
 * در داشبورد و گزارش‌ها دیده می‌شود. ⚠️ مهرِ روز: تیکِ ۵ دقیقه‌ای فقط یک بار کار می‌کند.
 */
async function runRecurringBilling(now: Date): Promise<number> {
  // «امروز» در منطقهٔ سامانه — همان قاعدهٔ پاک‌سازی.
  const day = localParts(now, (await getSystemConfig()).timezone).date;
  if (await readStamp('billing:sync') === day) return 0;
  const { syncAllRecurringPrices } = await import('@/server/projects/billing');
  const count = await syncAllRecurringPrices();
  await writeStamp('billing:sync', day);
  return count;
}

/**
 * خبرِ ایمیلِ تازهٔ صندوقِ شرکتی (۲.۶۳.۰) — هر تیک (۵ دقیقه).
 * ⚠️ کانالِ ایمیل بسته است؛ برنامه، Push و تلگرام (با خاموش‌کردنِ دستهٔ «ایمیلِ تازه»).
 */
async function runNewMail(now: Date): Promise<number> {
  const { notifyNewMail } = await import('@/server/corp-mail/mailbox');
  return notifyNewMail(now, async (userId, mail, inboxId) => {
    const folder = inboxId ? `?folder=${encodeURIComponent(inboxId)}` : '';
    if ('count' in mail) {
      await notify([userId], {
        type: 'mail.new', title: '{n} ایمیلِ تازه', params: { n: mail.count },
        url: `/mail${folder}`, channels: { email: false },
      });
      return;
    }
    await notify([userId], {
      type: 'mail.new',
      title: 'ایمیلِ تازه از {from}',
      body: '{subject}',
      params: { from: mail.from || '—', subject: mail.subject || '—' },
      url: `/mail/${encodeURIComponent(mail.id)}${folder}`,
      channels: { email: false },
    });
  });
}

/** آخرین تیکِ موفق — نشانگرِ سلامتِ زمان‌بند. */
export async function lastTickAt(): Promise<string | null> {
  return readStamp('last_tick');
}

export { sql };
