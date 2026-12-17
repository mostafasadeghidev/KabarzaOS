import { uniqueIndex, bigint, boolean, index, integer, text, date, pgTable, primaryKey, check, jsonb, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { pk, fk, ts, stamps, scope } from './_shared';
import { offices } from './base';
import { users } from './access';
import { projects } from './projects';

/** گروه ۵ — ارتباطات. قواعد در rules/MESSAGING.md, MEETINGS.md, NOTIFICATIONS.md */

/**
 * R-MSG-01 — ارسالِ همگانی چند گفتگوی ۱:۱ می‌سازد که با broadcastId گروه می‌شوند.
 * گیرنده هرگز نمی‌فهمد چه کسانِ دیگری پیام را گرفته‌اند.
 */
export const threads = pgTable('threads', {
  id: pk(),
  creatorId: fk('creator_id').notNull().references(() => users.id),
  /** R-MSG-06 — گفتگوی یک‌طرفه (اعلان). */
  allowReply: boolean('allow_reply').notNull().default(true),
  broadcastId: fk('broadcast_id'),
  /**
   * `direct` گفتگوی دونفره/مدیریت؛ `channel` کانالِ تیم؛ `project` گروهِ پروژه.
   * ⚠️ عضویتِ دو نوعِ گروهی از `thread_users` خوانده **نمی‌شود** — زنده از
   * پروژه، نقش و دفتر حساب می‌شود (src/domain/messaging/channels.ts)؛
   * `thread_users` فقط رسیدِ خواندن و بی‌صدا بودنِ هر نفر را نگه می‌دارد.
   */
  kind: text('kind').notNull().default('direct').$type<'direct' | 'channel' | 'project'>(),
  /** نامِ کانالِ تیم؛ گروهِ پروژه نامِ زندهٔ پروژه را نشان می‌دهد. */
  title: text('title').notNull().default(''),
  /** مخاطبِ کانالِ تیم — همه، یک تگِ نقش یا یک دفتر. */
  audience: jsonb('audience').$type<{ type: 'all' } | { type: 'role'; tagId: number } | { type: 'office'; officeId: number }>(),
  /** گروهِ پروژه — یکی به‌ازای هر پروژه. */
  projectId: fk('project_id').references(() => projects.id, { onDelete: 'cascade' }),
  /**
   * گفتگوی خصوصیِ عضو با عضو (۲.۶۵.۰) — فقط همان دو نفر؛ مدیران اضافه نمی‌شوند،
   * نام‌ها ماسک نمی‌شوند و «دیدن به‌جای کاربر» آن را نشان نمی‌دهد.
   */
  peer: boolean('peer').notNull().default(false),
  /**
   * قفلِ دستیِ گروهِ پروژه (۳.۱۰.۰) — فقط‌خواندنی تا وقتی کسی بازش کند. قفلِ خودکار
   * (بایگانی/تکمیل/لغو/توقفِ پروژه) اینجا نیست؛ زنده حساب می‌شود (`projectGroupLock`).
   */
  lockedAt: ts('locked_at'),
  lockedBy: fk('locked_by').references(() => users.id, { onDelete: 'set null' }),
  ...stamps,
}, (t) => [
  index('threads_broadcast_ix').on(t.broadcastId),
  index('threads_creator_ix').on(t.creatorId),
  // صندوق به تازه‌ترین فعالیت مرتب می‌شود (۱.۳۰.۰).
  index('threads_updated_ix').on(t.updatedAt),
  index('threads_kind_ix').on(t.kind),
  uniqueIndex('threads_project_group_uq').on(t.projectId).where(sql`${t.kind} = 'project'`),
  check('threads_kind_ck', sql`${t.kind} in ('direct','channel','project')`),
]);

/**
 * R-MSG-02 — صندوق کاملاً شخصی: کاربر فقط گفتگوهایی را می‌بیند که اینجا ردیف دارد.
 * R-MSG-04 — وقتی همکار به‌نامِ مدیریت می‌فرستد، مالک هم اینجا ردیف می‌گیرد.
 */
export const threadUsers = pgTable('thread_users', {
  id: pk(),
  threadId: fk('thread_id').notNull().references(() => threads.id, { onDelete: 'cascade' }),
  userId: fk('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** R-MSG-07 — رسیدِ خواندن. */
  lastReadMessageId: fk('last_read_message_id'),
  /** گروهِ بی‌صدا برای همین نفر — نه شمارنده، نه اعلانِ گروه؛ منشن همیشه می‌رسد. */
  muted: boolean('muted').notNull().default(false),
  ...stamps,
}, (t) => [
  index('thread_users_user_ix').on(t.userId),
  // ⚠️ یک نفر یک بار در گفتگو — تکراری یعنی ردیف و شمارشِ نخواندهٔ دوبل (مهاجرت ۰۰۲۲).
  uniqueIndex('thread_users_thread_user_uq').on(t.threadId, t.userId),
]);

export const messages = pgTable('messages', {
  id: pk(),
  threadId: fk('thread_id').notNull().references(() => threads.id, { onDelete: 'cascade' }),
  fromUserId: fk('from_user_id').notNull().references(() => users.id),
  body: text('body').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  /**
   * پاسخ به یک پیامِ دیگرِ **همین** گفتگو (۲.۶۵.۰). با حذف یا پاک‌سازیِ آن پیام خالی
   * می‌شود (on delete set null) و نما «پیامِ حذف‌شده» نشان می‌دهد.
   */
  replyToId: fk('reply_to_id').references((): AnyPgColumn => messages.id, { onDelete: 'set null' }),
  /** آخرین ویرایشِ متن (۲.۶۵.۰) — خالی یعنی ویرایش نشده. */
  editedAt: ts('edited_at'),
}, (t) => [index('messages_thread_ix').on(t.threadId, t.id)]);

export const MEETING_SCOPES = ['project', 'general'] as const;

export const meetings = pgTable('meetings', {
  id: pk(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  meetAt: ts('meet_at').notNull(),
  location: text('location').notNull().default(''),
  /** R-MEET-01 — جلسهٔ پروژه‌ای یا عمومی. */
  meetingScope: text('meeting_scope').notNull().default('project').$type<'project' | 'general'>(),
  projectId: fk('project_id').references(() => projects.id, { onDelete: 'cascade' }),
  officeId: fk('office_id').references(() => offices.id),
  createdBy: fk('created_by').notNull().references(() => users.id),
  /** یادآوریِ «یک ساعت مانده» فرستاده شد؟ یک‌بار برای هر جلسه. */
  reminded: boolean('reminded').notNull().default(false),
  scope: scope(),
  ...stamps,
}, (t) => [
  check('meetings_scope_ck', sql`${t.meetingScope} in ('project','general')`),
  check('meetings_data_scope_ck', sql`${t.scope} in ('company','private')`),
  index('meetings_meet_at_ix').on(t.meetAt),
  index('meetings_project_ix').on(t.projectId),
]);

export const meetingAttendees = pgTable('meeting_attendees', {
  id: pk(),
  meetingId: fk('meeting_id').notNull().references(() => meetings.id, { onDelete: 'cascade' }),
  userId: fk('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  ...stamps,
}, (t) => [
  // یک دعوت به‌ازای هر نفر در هر جلسه (مهاجرت ۰۰۲۲).
  uniqueIndex('meeting_attendees_meeting_user_uq').on(t.meetingId, t.userId),
  index('meeting_attendees_user_ix').on(t.userId),
]);

/** R-MEET-05/07 — چند فاصلهٔ زمانی؛ ارسالِ هر کدام یک‌بار. */
export const reminders = pgTable('reminders', {
  id: pk(),
  userId: fk('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  remindAt: ts('remind_at').notNull(),
  body: text('body').notNull(),
  /** آرایهٔ واقعی (در نسخهٔ قبلی CSV بود). */
  leadMinutes: integer('lead_minutes').array(),
  sentOffsets: integer('sent_offsets').array(),
  isSent: boolean('is_sent').notNull().default(false),
  ...stamps,
}, (t) => [
  index('reminders_due_ix').on(t.remindAt, t.isSent),
  index('reminders_user_ix').on(t.userId),
]);

/** R-NOTIF-06 — اعلانِ خوانده‌نشده هرگز پاک نمی‌شود. */
export const notifications = pgTable('notifications', {
  id: pk(),
  userId: fk('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull().default(''),
  url: text('url').notNull().default(''),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: ts('created_at').notNull().defaultNow(),
  /**
   * پیامی که این اعلان از آن آمده (مهاجرتِ ۰۰۹۲) — تا حذفِ پیام اعلانش را هم ببرد و
   * ویرایشش متنِ اعلان را تازه کند. پاک‌سازیِ دوره‌ایِ پیام‌ها فقط خالی‌اش می‌کند.
   */
  messageId: fk('message_id').references(() => messages.id, { onDelete: 'set null' }),
  /**
   * پیامِ تلگرامیِ همین اعلان (۳.۲۷.۰، مهاجرتِ ۰۰۹۰) — حذف یا ویرایشِ پیام نسخهٔ
   * تلگرامی را هم پاک یا تازه می‌کند. خالی = به تلگرام نرفت.
   */
  telegramChatId: text('telegram_chat_id'),
  telegramMessageId: bigint('telegram_message_id', { mode: 'number' }),
}, (t) => [
  index('notifications_user_ix').on(t.userId, t.isRead, t.id),
  index('notifications_message_ix').on(t.messageId).where(sql`${t.messageId} is not null`),
  // پاک‌سازیِ سن‌محور (مهاجرت ۰۰۲۴).
  index('notifications_created_ix').on(t.createdAt),
]);

/**
 * اعلانِ فوری (Web Push، ۲.۵۶.۰) — هر دستگاهِ هر کاربر یک ردیف.
 * ⚠️ `endpoint` یکتاست: اگر دستگاه به حسابِ دیگری برود، ردیف به صاحبِ تازه منتقل می‌شود،
 * نه اینکه اعلانِ دو نفر روی یک گوشی بیاید.
 */
export const pushSubscriptions = pgTable('push_subscriptions', {
  id: pk(),
  userId: fk('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  endpoint: text('endpoint').notNull(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  userAgent: text('user_agent').notNull().default(''),
  createdAt: ts('created_at').notNull().defaultNow(),
  lastUsedAt: ts('last_used_at'),
}, (t) => [
  uniqueIndex('push_subscription_endpoint_ux').on(t.endpoint),
  index('push_subscription_user_ix').on(t.userId),
]);

export const absences = pgTable('absences', {
  id: pk(),
  userId: fk('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  fromDate: date('from_date', { mode: 'string' }).notNull(),
  toDate: date('to_date', { mode: 'string' }).notNull(),
  note: text('note').notNull().default(''),
  ...stamps,
}, (t) => [
  index('absences_user_ix').on(t.userId, t.fromDate),
  // «چه کسی امروز مرخصی است» — بازهٔ تاریخ.
  index('absences_range_ix').on(t.fromDate, t.toDate),
]);

/**
 * کسانی که وارد گروهِ تلگرامِ یک پروژه شده‌اند (۳.۲۷.۰، مهاجرتِ ۰۰۹۰) — با شناسهٔ تلگرامِ
 * همان لحظه. ⚠️ بیرون‌کردن از روی همین است، نه از `users.telegramChatId` ِ امروز: قطعِ
 * اتصال یا وصلِ تلگرامِ دیگر نباید حسابِ قبلی را در گروه جا بگذارد.
 */
export const telegramGroupMembers = pgTable('telegram_group_members', {
  projectId: fk('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  telegramUserId: bigint('telegram_user_id', { mode: 'number' }).notNull(),
  userId: fk('user_id').references(() => users.id, { onDelete: 'set null' }),
  joinedAt: ts('joined_at').notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.projectId, t.telegramUserId] }),
  index('telegram_group_members_user_ix').on(t.userId),
]);

/**
 * کلیدهای یک‌بارمصرفِ کوتاه‌عمرِ ربات (۳.۲۷.۰): `update_id` ِ تلگرام و hash ِ initData ِ
 * مینی‌اپ — تا پس از ری‌استارت یا با چند نمونهٔ سرور هم دو بار پذیرفته نشوند.
 */
export const telegramSeen = pgTable('telegram_seen', {
  key: text('key').primaryKey(),
  expiresAt: ts('expires_at').notNull(),
}, (t) => [index('telegram_seen_expires_ix').on(t.expiresAt)]);
