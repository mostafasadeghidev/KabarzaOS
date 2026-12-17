import { and, asc, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { FileRejected, rejectMessage } from '@/domain/files/upload';
import { format as formatMoney } from '@/domain/money/money';
import { payoutLevel } from '@/server/finance/payouts';
import { parseTaskRef, taskRefGlobal, type ParsedTaskRef } from '@/domain/projects/task-ref';
import { findTaskByRef } from '@/server/projects/task-numbers';
import { taskCard } from '@/server/telegram/task-card';
import { db } from '@/db/client';
import { auditLog, notifications, projects, tags, tasks, timelogs, users } from '@/db/schema';
import { tagName } from '@/db/tag-name';
import { categoryOf } from '@/domain/notifications/gateway';
import {
  BRIEF_CHOICES, EVENING_CHOICES, QUIET_PRESETS, TG_CATEGORIES, TG_CATEGORY_LABELS, nextChoice, normalizePrefs, sameQuiet,
  type TelegramPrefs, type TgCategory,
} from '@/domain/telegram/prefs';
import type { Actor } from '@/domain/access/permissions';
import { isLocale, LOCALES, LOCALE_NAMES, type Locale } from '@/i18n/config';
import { createTranslator, type Translator } from '@/i18n/translate';
import { loadMessages } from '@/i18n/server';
import { loadActor } from '@/server/auth';
import { linkTelegramChat, peekTelegramLink } from '@/server/people/profile-service';
import { addComment, getTaskDetail, listProjects, myTasks } from '@/server/projects/service';
import { reply as replyInThread } from '@/server/messaging/service';
import { addAttachment, type UploadBlob } from '@/server/files/service';
import { addTaskNote } from '@/server/projects/service';
import { hasTeamScope, teamTasks } from '@/server/team/service';
import { runningTimers } from '@/server/availability/service';
import { listAbsences as listTeamAbsences } from '@/server/activity/service';
import { decideRequest, listRequests } from '@/server/finance/payouts';
import { canManageSection, canViewSection } from '@/domain/access/permissions';
import { MUTABLE_REMINDERS } from '@/server/notifications/service';
import { groupLocale, groupNamer, linkProjectGroup, openButton } from './group';
import { answerJoinRequest, botLostAdmin, checkMemberChange, forgetGroup, migrateGroup, projectOfGroup, setupGroup } from './group-members';
import { canViewProject, isClientOnly } from '@/server/projects/authority';
import { listMeetings, listReminders } from '@/server/meetings/service';
import { getSystemConfig } from '@/server/settings/system-service';
import { telegramCredentials } from '@/server/settings/telegram-service';
import {
  addOrMerge, canLogGeneral, canLogTime, loggableProjects, myLogs, myTotals, startTimer, stopTimer, timerState, TimerError,
} from '@/server/timelogs/service';
import { loadAiSecret, loadAiSecrets as loadAllAiSecrets, type AiConnectionView } from '@/server/ai/connections';
import { PROVIDERS, type ProviderId } from '@/domain/ai/providers';
import {
  aiRateFull, askAgent, forgetConversation, pendingOwner, resolveChoice, resolvePending,
  type AgentResult, type GroupScope, type MediaItem,
} from '@/server/ai/agent';
import { MAX_MEDIA_AUDIO_BYTES, transcribe, transcriptionModel } from '@/server/ai/transcribe';
import type { ContentPart } from '@/domain/ai/chat';
import { clock, imageMessage, parseLoomUrl, quotedVoiceMessage, videoMessage, withoutLoomUrl, type Segment } from '@/domain/ai/media';
import { stripMetadata } from '@/server/files/preview';
import { downloadSmall, extractVideo, extractVideoBytes, loomVideo, withVideoSlot, type ExtractedVideo } from '@/server/ai/media';
import {
  bold, bullet, bulletHtml, clip, code, dueHtml, esc, heading, hint, hm, HTML, isParseError, mdToHtml,
  moreHtml, NL, splitHtml, stripHtml, subline, truncateHtml, whenHtml, wrapLongLines,
} from './format';

/**
 * ربات تلگرام (۲.۹.۰) — دستورها و دکمه‌ها، و «مغزِ» هوشمند برای متنِ آزاد.
 *
 * ⚠️ قاعده‌ها:
 *  1. چتِ خصوصی؛ در گروه فقط **گروهِ وصل‌شدهٔ یک پروژه** و فقط وقتی کسی ربات را
 *     صدا بزند (۲.۳۴.۰: `/ask`، منشن یا پاسخ به ربات) — با ابزارهای همان پروژه و
 *     بی هیچ دادهٔ شخصی، چون جواب را همهٔ گروه می‌بینند.
 *  2. کاربر از روی `users.telegram_chat_id` شناخته می‌شود (اتصال از پروفایل)
 *     و هر کار با **دسترسیِ خودِ او** و سرویس‌های موجود انجام می‌شود.
 *  3. عضوِ سابق یا قطع‌شده هیچ کاری نمی‌تواند (همان گاردِ MCP).
 *  4. متنِ آزاد فقط وقتی به هوشِ مصنوعی می‌رود که کاربر خودش ارائه‌دهنده‌اش
 *     را وصل کرده باشد؛ وگرنه، یا وقتی سهمیه‌اش تمام شد، دکمه‌های ثابت.
 */

/* ---------------- رابطِ تلگرام ---------------- */

export interface TgUser { id: number; is_bot?: boolean; username?: string }
export interface TgChat { id: number; type?: string }
export interface TgVoice { file_id: string; duration?: number; file_size?: number; mime_type?: string }
export interface TgFile { file_id: string; file_size?: number; file_name?: string; mime_type?: string }
export interface TgMessage {
  message_id: number; text?: string; chat: TgChat; from?: TgUser; voice?: TgVoice; audio?: TgVoice;
  /** عکس (چند اندازه؛ آخری بزرگ‌ترین) و فایل (۲.۱۴.۰). */
  photo?: TgFile[]; document?: TgFile; caption?: string;
  /** ویدیو و ویدیوی گرد (۲.۳۴.۰). */
  video?: TgVideo; video_note?: TgVideo;
  /** پیامی که این پیام پاسخِ آن است — «این ویدیو را بازبینی کن» زیرِ ویدیوی قبلی. */
  reply_to_message?: TgMessage;
  /** گروهِ عادی سوپرگروه شد — شناسهٔ تازه (۲.۳۶.۰). */
  migrate_to_chat_id?: number;
}
export interface TgVideo extends TgFile { duration?: number }
export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: { id: string; data?: string; from: TgUser; message?: TgMessage };
  /** وضعیتِ خودِ ربات در یک گروه عوض شد (۲.۳۶.۰). */
  my_chat_member?: { chat: TgChat; new_chat_member?: { status?: string } };
  /** درخواستِ عضویت با لینکِ گروه (۲.۳۶.۰). */
  chat_join_request?: { chat: TgChat; from: TgUser; user_chat_id?: number };
  /** کسی واردِ گروه شد یا رفت — هر راهی، نه فقط لینکِ ربات (۳.۲۷.۰). */
  chat_member?: { chat: TgChat; new_chat_member?: { status?: string; is_member?: boolean; user?: TgUser & { is_bot?: boolean } } };
}

type Api = (method: string, payload: Record<string, unknown>) => Promise<unknown>;

async function callTelegram(method: string, payload: Record<string, unknown>): Promise<unknown> {
  const { token } = await telegramCredentials();
  if (!token) return null;
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  return res ? res.json().catch(() => null) : null;
}

let api: Api = callTelegram;

/** فقط برای تست: جایگزینیِ تماس با تلگرام. */
export function setTelegramApi(fn: Api | null) {
  api = fn ?? callTelegram;
}

export { webhookSecret } from './secret';

/* ---------------- کمکی‌ها ---------------- */

interface Button { text: string; callback_data?: string; url?: string; web_app?: { url: string } }
type Keyboard = Button[][];

/** نشانهٔ راست‌به‌چپ — خطی که با حرفِ لاتین شروع می‌شود در فارسی چپ‌چین نشود. */
const RLM = '‏';
const RTL_LOCALES = new Set(['fa', 'ar', 'ckb']);

/** قالبِ فهرست — ثابتِ جدا، چون `gateway.test` هر «type: '…'» را نوعِ اعلان می‌شمارد. */
const CONJUNCTION = 'conjunction' as const;
const LIST_STYLE: Intl.ListFormatOptions = { style: 'long', type: CONJUNCTION };

/** فهرستِ نام‌ها به قاعدهٔ زبانِ کاربر («الف، ب و ج» / «A, B and C»). */
function joinList(who: Who, items: string[]): string {
  const list = items.filter(Boolean);
  try {
    return new Intl.ListFormat(who.locale, LIST_STYLE).format(list);
  } catch {
    return list.join(', ');
  }
}

/** مبلغ با جداکنندهٔ هزارگان و کدِ ارز. */
function moneyText(amount: string | number, code?: string | null): string {
  return `${formatMoney(String(amount))}${code ? ` ${code}` : ''}`;
}

/** مبلغ به‌صورتِ HTML ِ امن. */
const moneyHtml = (amount: string | number, currency?: string | null) => esc(moneyText(amount, currency));

/** خطِ آماری: «📋 تسکِ باز: <b>۵</b>» — عدد پررنگ تا با یک نگاه دیده شود. */
function stat(icon: string, label: string, valueHtml: string | number, extra = ''): string {
  return `${icon} ${esc(label)}: <b>${valueHtml}</b>${extra}`;
}

/** خط‌ها ← متن: خطِ خالیِ پشتِ‌هم یکی و خطِ خالیِ سر و ته حذف می‌شود. */
function tidy(lines: string[]): string {
  const out: string[] = [];
  for (const line of lines) {
    if (line === '' && (out.length === 0 || out.at(-1) === '')) continue;
    out.push(line);
  }
  while (out.at(-1) === '') out.pop();
  return out.join(NL);
}

interface TaskRefRow { title: string; number: number | null; projectId: number; projectCode: string }

/**
 * «عنوان · <code>ALZ-325</code>» (۲.۲۳.۰) — شماره با یک ضربه کپی می‌شود و
 * فرستادنش کارتِ تسک را باز می‌کند. ⚠️ ردیفِ بی‌شماره (کارفرمای خالص — سرویس
 * شماره را برایش خالی می‌گذارد) فقط عنوان دارد.
 */
function taskHead(t: TaskRefRow): string {
  const title = esc(clip(t.title, 90));
  return t.number ? `${title} · ${code(taskRefGlobal({ id: t.projectId, code: t.projectCode }, t.number))}` : title;
}

function todayIn(tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC' }).format(new Date());
}

/** سقفِ امنِ متنِ یک پیام (تلگرام ۴۰۹۶ نویسه می‌پذیرد). */
const MAX_TEXT = 3900;

/**
 * فرستادن/ویرایش با `parse_mode: HTML` (۲.۲۳.۰). ⚠️ اگر تلگرام قالب را نفهمید
 * (تگِ ناجور در متنی که نباید باشد)، همان متن بی‌قالب دوباره می‌رود — کاربر
 * هرگز به‌خاطرِ یک «<» بی‌پاسخ نمی‌ماند.
 */
async function postHtml(method: 'sendMessage' | 'editMessageText', payload: Record<string, unknown>) {
  const res = await api(method, { ...payload, parse_mode: HTML });
  if (isParseError(res)) return api(method, { ...payload, text: stripHtml(String(payload.text ?? '')) });
  return res;
}

/**
 * متنِ بلند ← چند تکه از مرزِ خط (۲.۱۶.۲؛ ۲.۲۳.۰: بی‌شکستنِ تگ‌ها). ⚠️ پیش از
 * این پیامِ بیش از ۴۰۹۶ نویسه بی‌صدا رد می‌شد و کاربر هیچ نمی‌دید.
 */
async function send(chatId: number, text: string, keyboard?: Keyboard, replyTo?: number) {
  const parts = splitHtml(text, MAX_TEXT);
  for (const [i, part] of parts.entries()) {
    const last = i === parts.length - 1;
    await postHtml('sendMessage', {
      chat_id: chatId,
      text: part,
      disable_web_page_preview: true,
      // در گروه جواب زیرِ همان پیامِ پرسش (۲.۳۴.۰) — معلوم باشد جوابِ کیست.
      ...(replyTo && i === 0 ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
      // دکمه‌ها زیرِ تکهٔ آخر.
      ...(keyboard && last ? { reply_markup: { inline_keyboard: keyboard } } : {}),
    });
  }
}

async function edit(chatId: number, messageId: number, text: string, keyboard?: Keyboard) {
  await postHtml('editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text: truncateHtml(text, MAX_TEXT),
    disable_web_page_preview: true,
    reply_markup: { inline_keyboard: keyboard ?? [] },
  });
}

/** فرستادن و گرفتنِ شناسهٔ پیام — برای «در حالِ دیدنِ ویدیو…» که بعد عوض می‌شود. */
async function sendStatus(chatId: number, text: string, replyTo?: number): Promise<number | null> {
  const res = await postHtml('sendMessage', {
    chat_id: chatId, text, disable_web_page_preview: true,
    ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
  }) as { result?: { message_id?: number } } | null;
  return res?.result?.message_id ?? null;
}

/** پیام را تازه کن (دکمهٔ زیرِ همان پیام) یا پیامِ نو بفرست. */
async function show(chatId: number, text: string, keyboard: Keyboard, messageId?: number) {
  if (messageId) await edit(chatId, messageId, text, keyboard);
  else await send(chatId, text, keyboard);
}

interface Who {
  actor: Actor;
  /** مدیرِ تیم/پروژه‌ها؟ دکمهٔ «👥 تیم من» (۲.۱۴.۰). */
  manager: boolean;
  /** مدیرِ کل یا مالی؟ دکمهٔ «📊 وضعیتِ شرکت». */
  /** مالک (مدیرِ کل) — ساعت نمی‌زند؛ تایمر و ساعت برایش نیست (۲.۱۵.۱). */
  owner: boolean;
  /** «📊 وضعیتِ شرکت» — مالک یا بینندهٔ بخشِ مالی (۲.۱۶.۲: جدا از `owner`). */
  company: boolean;
  /** انواعِ بی‌صداشده در تلگرام. */
  muted: string[];
  /** اجازهٔ کارهای حساس به ربات (۲.۱۳.۰). */
  aiSensitive: boolean;
  name: string;
  tr: Translator;
  locale: Locale;
  tz: string;
  weekStart: number;
}

const translators = new Map<Locale, Translator>();
async function translatorFor(locale: Locale): Promise<Translator> {
  let tr = translators.get(locale);
  if (!tr) {
    tr = createTranslator(await loadMessages(locale), locale);
    translators.set(locale, tr);
  }
  return tr;
}

async function systemLocale(): Promise<{ locale: Locale; tz: string; weekStart: number }> {
  const system = await getSystemConfig();
  const locale = isLocale(system.defaultLocale) ? system.defaultLocale : 'fa';
  return { locale, tz: system.timezone || 'UTC', weekStart: system.weekStart };
}

/** چت ← کاربر. ⚠️ فقط عضوِ فعال؛ «فقط مالی» و قطع‌شده نه. */
async function whoIs(chatId: number): Promise<Who | null> {
  const [row] = await db.select({ id: users.id }).from(users).where(eq(users.telegramChatId, String(chatId)));
  if (!row) return null;
  return whoById(row.id);
}

async function whoById(userId: number): Promise<Who | null> {
  const loaded = await loadActor(userId);
  if (!loaded || loaded.user.memberState !== 'active') return null;
  const sys = await systemLocale();
  const locale = loaded.user.locale && isLocale(loaded.user.locale) ? loaded.user.locale : sys.locale;
  const actor = loaded.actor;
  return {
    actor, aiSensitive: loaded.user.aiSensitive, name: loaded.user.name, tr: await translatorFor(locale),
    // ⚠️ وقتِ خودِ کاربر (پروفایل)، وگرنه سامانه — «امروز» برای هر کس روزِ خودش.
    locale, tz: loaded.user.timezone || sys.tz, weekStart: sys.weekStart,
    manager: actor.roles.includes('owner') || canManageSection(actor, 'projects') || await hasTeamScope(actor),
    // ⚠️ دو پرچمِ جدا: حسابدار ساعت می‌زند ولی «وضعیتِ شرکت» را هم می‌بیند.
    owner: actor.roles.includes('owner'),
    company: actor.roles.includes('owner') || canViewSection(actor, 'finance'),
    muted: loaded.user.telegramMuted ?? [],
  };
}

async function audit(who: Who, action: string, detail: Record<string, unknown>) {
  await db.insert(auditLog).values({
    actorType: 'user', actorId: who.actor.id, action: 'telegram.bot_call',
    objectType: 'user', objectId: who.actor.id, after: { action, ...detail },
  });
}

/**
 * نشانیِ مینی‌اپ (۲.۱۰.۰) — فقط وقتی `APP_URL` ِ HTTPS هست؛ تلگرام مینی‌اپِ
 * بی‌HTTPS را باز نمی‌کند. `next` مسیرِ داخلی بعد از ورود است.
 */
export function miniAppUrl(next = '/'): string | null {
  const base = (process.env.APP_URL ?? '').trim().replace(/\/$/, '');
  if (!base.startsWith('https://')) return null;
  return `${base}/tg?next=${encodeURIComponent(next)}`;
}

/** دکمهٔ بازکردنِ برنامه داخلِ تلگرام؛ بی HTTPS ← هیچ. */
function appButton(tr: Translator, next = '/', label = 'باز کردنِ برنامه'): Button | null {
  const url = miniAppUrl(next);
  return url ? { text: `📱 ${tr(label)}`, web_app: { url } } : null;
}

/** وضعیتِ تایمر برای منو — روشن (با پروژه و مدت)، منتظرِ تأیید، یا خاموش. */
interface TimerView {
  running: { title: string; minutes: number } | null;
  pending: boolean;
}

/**
 * منوی اصلی (۲.۱۲.۰: وابسته به وضعیت). ⚠️ فقط دکمه‌ای که الان معنا دارد: تایمرِ
 * خاموش «شروع» دارد، تایمرِ روشن «توقف» با پروژه و مدت؛ پیش از این هر دو همیشه
 * بودند و «توقف» بی‌تایمر فقط می‌گفت «تایمری روشن نیست».
 * بی `timer` (مثلاً پیامِ جانبی) فقط «شروع» می‌آید.
 */
function menu(tr: Translator, timer?: TimerView, roles?: { manager: boolean; owner: boolean; company: boolean }): Keyboard {
  const app = appButton(tr);
  const timerButton: Button = timer?.running
    ? { text: `⏹ ${tr('توقفِ تایمر')} · ${hm(timer.running.minutes)}`, callback_data: 't:x' }
    : timer?.pending
      ? { text: `⏳ ${tr('تایمرِ منتظرِ تأیید')}`, callback_data: 't:p' }
      : { text: `▶️ ${tr('شروعِ تایمر')}`, callback_data: 't:p' };
  // ⚠️ مالک (مدیرِ کل) ساعت نمی‌زند: «ساعت‌های من»، تایمر و «ثبتِ ساعت» برایش نیست (۲.۱۵.۱).
  const work: Keyboard = roles?.owner
    ? [[{ text: `📋 ${tr('تسک‌های من')}`, callback_data: 'm:tasks' }]]
    : [
      [{ text: `📋 ${tr('تسک‌های من')}`, callback_data: 'm:tasks' }, { text: `🕒 ${tr('ساعت‌های من')}`, callback_data: 'm:hours' }],
      [timerButton, { text: `➕ ${tr('ثبتِ ساعت')}`, callback_data: 'l:p' }],
    ];
  return [
    ...work,
    [{ text: `📅 ${tr('جلسه‌ها و یادآورها')}`, callback_data: 'm:meet' }, { text: `🤖 ${tr('هوشِ مصنوعی')}`, callback_data: 'm:ai' }],
    // ۲.۴۱.۰ — چه بیاید، ساعتِ سکوت، گزارش‌ها و زبان، همه از داخلِ ربات.
    [{ text: `⚙️ ${tr('تنظیماتِ ربات')}`, callback_data: 'm:set' }],
    ...(app ? [[app]] : []),
    ...(roles?.manager || roles?.company
      ? [[
        ...(roles.manager ? [{ text: `👥 ${tr('تیم من')}`, callback_data: 'm:team' }] : []),
        ...(roles.company ? [{ text: `📊 ${tr('وضعیتِ شرکت')}`, callback_data: 'm:co' }] : []),
      ]]
      : []),
  ];
}

async function timerView(who: Who): Promise<TimerView> {
  const state = await timerState(who.actor);
  return {
    running: state.running ? { title: state.running.projectTitle ?? who.tr('کارِ عمومی'), minutes: state.running.minutes } : null,
    pending: Boolean(state.pending),
  };
}

/** منوی اصلی با وضعیتِ همین لحظهٔ تایمرِ کاربر. */
async function menuFor(who: Who): Promise<Keyboard> {
  return menu(who.tr, await timerView(who), who);
}

/* ---------------- صفحه‌کلیدِ ثابت (۲.۱۴.۰) ---------------- */

/**
 * دکمه‌های میان‌بر **پایینِ صفحه** (جای صفحه‌کلیدِ گوشی) — همیشه در دسترس، حتی
 * وقتی پیامِ منو بالا رفته. متنِ هر دکمه همان چیزی است که ربات می‌گیرد؛ پس به
 * زبانِ خودِ کاربر ساخته و با همان مقایسه می‌شود.
 */
function shortcuts(who: Who) {
  const tr = who.tr;
  return {
    tasks: `📋 ${tr('تسک‌های من')}`,
    hours: `🕒 ${tr('ساعت‌های من')}`,
    timer: `⏱ ${tr('تایمر')}`,
    meetings: `📅 ${tr('جلسه‌ها')}`,
    menu: `🏠 ${tr('منوی اصلی')}`,
    team: `👥 ${tr('تیم من')}`,
    company: `📊 ${tr('وضعیتِ شرکت')}`,
  };
}

function replyKeyboard(who: Who) {
  const k = shortcuts(who);
  // مالک ساعت و تایمر ندارد — همان قاعدهٔ منوی اصلی.
  const rows = who.owner
    ? [[{ text: k.tasks }, { text: k.meetings }, { text: k.menu }]]
    : [[{ text: k.tasks }, { text: k.hours }], [{ text: k.timer }, { text: k.meetings }, { text: k.menu }]];
  const admin = [...(who.manager ? [{ text: k.team }] : []), ...(who.company ? [{ text: k.company }] : [])];
  if (admin.length > 0) rows.push(admin);
  return { keyboard: rows, resize_keyboard: true, is_persistent: true };
}

async function sendShortcuts(chatId: number, who: Who) {
  await postHtml('sendMessage', { chat_id: chatId, text: `⌨️ ${esc(who.tr('میان‌برها پایینِ صفحه‌اند.'))}`, reply_markup: replyKeyboard(who) });
}

/* ---------------- مدیرِ تیم / پروژه (۲.۱۴.۰) ---------------- */

/** «👥 تیم من»: بازبینی‌های منتظر، دیرکردهای تیم، کارِ همین حالا، مرخصیِ امروز. */
async function showTeam(chatId: number, who: Who, messageId?: number) {
  if (!who.manager) return;
  const today = todayIn(who.tz);
  const [inbox, overdue, running, away] = await Promise.all([
    myTasks(who.actor),
    teamTasks(who.actor, { due: 'overdue' }).catch(() => ({ rows: [] as Array<{ title: string; projectTitle?: string | null; assigneeName?: string | null }> })),
    runningTimers(who.actor).catch(() => []),
    listTeamAbsences(who.actor, { from: today, to: today }).catch(() => []),
  ]);
  type OverdueRow = TaskRefRow & { assigneeName?: string | null; dueDate?: string | null };
  const overdueRows = ((overdue as { rows?: unknown[] }).rows ?? (Array.isArray(overdue) ? overdue : [])) as OverdueRow[];
  // ⚠️ `teamTasks` صفحه‌بندی دارد؛ شمارِ واقعی `total` است، نه طولِ همین صفحه.
  const overdueTotal = (overdue as { total?: number }).total ?? overdueRows.length;
  const lines = [heading('👥', who.tr('تیم من')), ''];
  lines.push(heading('🔍', who.tr('در انتظارِ بازبینیِ شما'), inbox.review.length));
  for (const t of inbox.review.slice(0, 6)) lines.push(bulletHtml(taskHead(t), esc(t.projectTitle ?? '')));
  lines.push(moreHtml(inbox.review.length, 6, who.tr));
  lines.push('', heading('⚠️', who.tr('دیرکردهای تیم'), overdueTotal));
  for (const t of overdueRows.slice(0, 6)) lines.push(bulletHtml(taskHead(t), esc(t.assigneeName ?? ''), t.dueDate ? esc(t.dueDate) : ''));
  lines.push(moreHtml(overdueTotal, Math.min(6, overdueRows.length), who.tr));
  lines.push('', heading('⏱', who.tr('الان مشغولِ کار'), running.length));
  for (const r of running.slice(0, 8)) lines.push(bullet(r.name, r.project, hm(r.minutes)));
  lines.push(moreHtml(running.length, 8, who.tr));
  const awayList = (away as Array<{ userName?: string; name?: string }>);
  if (awayList.length > 0) {
    lines.push('', `${heading('🌴', who.tr('مرخصیِ امروز'))}: ${esc(joinList(who, awayList.map((a) => a.userName ?? a.name ?? '')))}`);
  }
  const open = appButton(who.tr, '/team', 'باز کردن در برنامه');
  const keyboard: Keyboard = [...(open ? [[open]] : []), backRow(who.tr)];
  await show(chatId, tidy(lines), keyboard, messageId);
}

/** «📊 وضعیتِ شرکت»: پروژه‌های باز، درخواست‌های پرداختِ منتظر با «تأیید/رد». */
async function showCompany(chatId: number, who: Who, messageId?: number) {
  if (!who.company) return;
  // ⚠️ درخواستِ «منتظر» را فقط سطحِ کاملِ مالی می‌بیند؛ حسابدار همیشه «۰» می‌دید.
  const seesPending = payoutLevel(who.actor) === 'full';
  const [projectsList, pending, running] = await Promise.all([
    listProjects(who.actor).catch(() => []),
    seesPending ? listRequests(who.actor, 'pending').catch(() => []) : Promise.resolve([]),
    runningTimers(who.actor).catch(() => []),
  ]);
  const open = projectsList.filter((p) => !p.isArchived && p.isClosed !== true);
  const overdueProjects = open.filter((p) => p.deadline && p.deadline < todayIn(who.tz));
  const lines = [
    heading('📊', who.tr('وضعیتِ شرکت')), '',
    stat('📁', who.tr('پروژه‌های باز'), open.length, overdueProjects.length > 0 ? ` · ⚠️ ${esc(who.tr('{n} دیرکرد', { n: overdueProjects.length }))}` : ''),
    stat('⏱', who.tr('الان مشغولِ کار'), running.length),
    ...(seesPending ? ['', heading('💳', who.tr('درخواست‌های پرداختِ منتظر'), pending.length)] : []),
  ];
  const keyboard: Keyboard = [];
  for (const r of pending.slice(0, 5)) {
    const amount = moneyText(r.amount, r.currencyCode);
    lines.push(bulletHtml(esc(r.userName ?? '—'), `<b>${esc(amount)}</b>`, esc(r.projectTitle ?? '')));
    // ⚠️ تأیید/رد فقط کارِ مالک است (همان گاردِ سرویس)؛ هر کدام یک پرسشِ دوباره دارد.
    // مبلغ روی دکمه — دو درخواستِ یک نفر از هم جدا شوند.
    if (who.actor.roles.includes('owner')) {
      keyboard.push([
        { text: `✅ ${r.userName} · ${amount}`.slice(0, 60), callback_data: `pr:a:${r.id}` },
        { text: `✖️ ${r.userName} · ${amount}`.slice(0, 60), callback_data: `pr:r:${r.id}` },
      ]);
    }
  }
  lines.push(moreHtml(pending.length, 5, who.tr));
  const app = appButton(who.tr, '/finance', 'باز کردن در برنامه');
  if (app) keyboard.push([app]);
  keyboard.push(backRow(who.tr));
  await show(chatId, tidy(lines), keyboard, messageId);
}

/* ---------------- پاسخ از زیرِ اعلان (۲.۱۴.۰) ---------------- */

type ReplyTarget = { thread: number } | { projectId: number; commentId: number };
/** پاسخِ در انتظار به‌ازای چت — ۱۰ دقیقه. */
const pendingReplies = new Map<number, { target: ReplyTarget; at: number }>();

/* ---------------- فایل به ربات (۲.۱۴.۰) ---------------- */

const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** فایلِ فرستاده‌شده تا کاربر بگوید کجا برود — ۱۰ دقیقه، فقط در حافظه. */
const pendingFiles = new Map<number, { file: TgFile; name: string; mime: string; caption: string; messageId: number; at: number }>();

/** تصویری که مدل می‌تواند ببیند. */
const VISION_MIME = /^image\/(jpeg|png|webp)$/;

/**
 * کلیدهای هوشِ مصنوعیِ کاربر برای ربات — اگر مالک دستیار را خاموش کرده باشد هیچ (۳.۲۷.۰).
 * ⚠️ همهٔ مسیرهای ربات (متن، ویس، عکس، ویدیو، گروه) از همین می‌گذرند؛ `loadAllAiSecrets`
 * را مستقیم صدا نزنید.
 */
async function loadAiSecrets(userId: number) {
  const sys = await getSystemConfig();
  return sys.aiBotEnabled ? loadAllAiSecrets(userId) : [];
}

/** کاربر هوشِ مصنوعیِ آماده دارد؟ */
async function hasAi(who: Who): Promise<boolean> {
  return (await loadAiSecrets(who.actor.id)).some((x) => x.model);
}

async function downloadTelegramFile(fileId: string): Promise<Uint8Array | null> {
  const info = await api('getFile', { file_id: fileId }) as { ok?: boolean; result?: { file_path?: string; file_size?: number } } | null;
  const path = info?.result?.file_path;
  if (!info?.ok || !path || (info.result?.file_size ?? 0) > MAX_FILE_BYTES) return null;
  const { token } = await telegramCredentials();
  if (!token) return null;
  const res = await fetch(`https://api.telegram.org/file/bot${token}/${path}`, { signal: AbortSignal.timeout(60_000) }).catch(() => null);
  if (!res?.ok) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  return bytes.length > 0 && bytes.length <= MAX_FILE_BYTES ? bytes : null;
}

async function onFile(chatId: number, who: Who, msg: TgMessage) {
  const photo = msg.photo?.at(-1);
  const file = photo ?? msg.document;
  if (!file) return;
  if ((file.file_size ?? 0) > MAX_FILE_BYTES) {
    await send(chatId, `⚠️ ${esc(who.tr('فایل بزرگ‌تر از ۲۰ مگابایت است؛ از خودِ برنامه بارگذاری کنید.'))}`);
    return;
  }
  const name = msg.document?.file_name || (photo ? `photo-${msg.message_id}.jpg` : 'file');
  const mime = msg.document?.mime_type || (photo ? 'image/jpeg' : 'application/octet-stream');
  const caption = (msg.caption ?? '').trim();
  const vision = VISION_MIME.test(mime) && await hasAi(who);
  // ۲.۳۴.۰: عکس با توضیح ← مستقیم به هوشِ مصنوعی؛ توضیح همان دستور است
  // («این را به بازبینیِ X اضافه کن»). بی توضیح، همان پرسشِ «کجا برود؟» با دکمهٔ 🤖.
  if (vision && caption) {
    await onImage(chatId, who, { file, name, mime, messageId: msg.message_id }, caption);
    return;
  }
  pendingFiles.set(chatId, { file, name, mime, caption, messageId: msg.message_id, at: Date.now() });
  // نامِ فایل زیرِ پرسش — کاربر ببیند دربارهٔ کدام فایل می‌پرسیم.
  await send(chatId, [heading('📎', who.tr('این فایل کجا برود؟')), `📄 ${esc(clip(name, 80))}`].join(NL), [
    ...(vision ? [[{ text: `🤖 ${who.tr('دستیار ببیند')}`, callback_data: 'f:a' }]] : []),
    [{ text: `📁 ${who.tr('فایل‌های پروژه')}`, callback_data: 'f:p' }, { text: `📌 ${who.tr('پیوست به تسک')}`, callback_data: 'f:t' }],
    [{ text: `✖️ ${who.tr('لغو')}`, callback_data: 'f:x' }],
  ]);
}

/** پروژه‌های بازِ قابلِ‌دیدِ کاربر — برای فایل. */
async function fileProjects(who: Who) {
  return (await listProjects(who.actor)).filter((p) => !p.isArchived && p.isClosed !== true).slice(0, 12);
}

async function finishFile(chatId: number, who: Who, messageId: number, where: { projectId: number } | { taskId: number }) {
  const pending = pendingFiles.get(chatId);
  // ⚠️ همان لحظه برداشته می‌شود (۳.۲۷.۰) — پیش از این تا پایانِ دانلود می‌ماند و دو لمسِ
  // پشتِ‌هم فایل را دو بار ذخیره می‌کرد.
  pendingFiles.delete(chatId);
  if (!pending || Date.now() - pending.at > 10 * 60_000) {
    await edit(chatId, messageId, `⚠️ ${esc(who.tr('این درخواست منقضی شده است؛ دوباره بپرسید.'))}`);
    return;
  }
  await edit(chatId, messageId, `⏳ ${esc(who.tr('در حالِ انجام…'))}`);
  // ⚠️ هر نتیجه همان پیامِ «⏳» را عوض می‌کند؛ پیش از این خطا ⏳ را آویزان می‌گذاشت.
  const bytes = await downloadTelegramFile(pending.file.file_id);
  if (!bytes) {
    // فایل گرفته نشد ← درخواست برمی‌گردد تا با همان دکمه دوباره امتحان شود.
    if (!pendingFiles.has(chatId)) pendingFiles.set(chatId, pending);
    await edit(chatId, messageId, `⚠️ ${esc(who.tr('فایل از تلگرام گرفته نشد؛ دوباره بفرستید.'))}`);
    return;
  }
  const blob: UploadBlob = { name: pending.name, mime: pending.mime, bytes };
  // ⚠️ گاردِ پروژه/تسک و نوع و اندازهٔ مجازِ فایل همان سرویسِ برنامه است.
  try {
    // نتیجه می‌گوید **کجا** رفت؛ نام‌ها با همان گاردِ دیدن (`projectTitle`/`taskTitle`).
    if ('projectId' in where) {
      await addAttachment(who.actor, where.projectId, blob, pending.caption);
      await audit(who, 'file.add', { projectId: where.projectId });
      await edit(chatId, messageId, [
        `✅ <b>${esc(who.tr('فایل به پروژه اضافه شد.'))}</b>`,
        `📄 ${esc(clip(pending.name, 80))}`,
        `📁 ${esc(await projectTitle(who.actor, where.projectId))}`,
      ].join(NL), [backRow(who.tr)]);
    } else {
      await addTaskNote(who.actor, where.taskId, pending.caption || '📎', [blob]);
      await audit(who, 'task.note', { taskId: where.taskId });
      await edit(chatId, messageId, [
        `✅ <b>${esc(who.tr('فایل به تسک پیوست شد.'))}</b>`,
        `📄 ${esc(clip(pending.name, 80))}`,
        `📌 ${esc(await taskTitle(who.actor, where.taskId))}`,
      ].join(NL), [backRow(who.tr)]);
    }
  } catch (error) {
    // نوع یا اندازهٔ نامجاز دلیلِ دقیقِ خودش را دارد؛ «شاید دسترسی ندارید» گمراه‌کننده بود.
    const reason = error instanceof FileRejected ? rejectMessage(error.reason) : null;
    await edit(chatId, messageId, `⚠️ ${esc(who.tr(reason ?? 'این کار انجام نشد؛ شاید دسترسی ندارید.'))}`);
  }
}

/**
 * نوعِ دکمهٔ منوی تلگرام. ⚠️ ثابتِ جدا، نه رشتهٔ لفظی کنارِ کلیدِ type: تستِ
 * نگاشتِ اعلان (`gateway.test`) هر `type: '…'` ِ کد را نوعِ اعلان حساب می‌کند.
 */
const WEB_APP = 'web_app' as const;

/**
 * جلسه‌های پیشِ‌رو و یادآورهای خودِ کاربر (۲.۱۲.۰) — همان فهرستِ صفحهٔ جلسات،
 * با همان ماسکِ نام برای کارفرما. زمان در منطقهٔ زمانیِ خودِ کاربر.
 */
async function showMeetings(chatId: number, who: Who, messageId?: number) {
  const [row] = await db.select({ tz: users.timezone }).from(users).where(eq(users.id, who.actor.id));
  const tz = row?.tz || who.tz;
  const [{ meetings }, reminders] = await Promise.all([listMeetings(who.actor), listReminders(who.actor)]);
  const today = todayIn(tz);
  const lines: string[] = [];
  if (meetings.length > 0) {
    lines.push(heading('📅', who.tr('جلسه‌های پیشِ‌رو'), meetings.length));
    for (const m of meetings.slice(0, 10)) {
      lines.push(bulletHtml(`<b>${whenHtml(m.meetAt, tz, today, who.tr)}</b>`, esc(m.title), esc(m.projectTitle ?? ''), m.location ? `📍 ${esc(m.location)}` : ''));
    }
    lines.push(moreHtml(meetings.length, 10, who.tr));
  } else {
    lines.push(`📅 ${esc(who.tr('جلسهٔ پیشِ‌رویی ندارید.'))}`);
  }
  const open = reminders.filter((r) => !r.isSent);
  lines.push('');
  if (open.length > 0) {
    lines.push(heading('⏰', who.tr('یادآورهای من'), open.length));
    for (const r of open.slice(0, 10)) lines.push(bulletHtml(`<b>${whenHtml(r.remindAt, tz, today, who.tr)}</b>`, esc(clip(r.body, 120))));
    lines.push(moreHtml(open.length, 10, who.tr));
  } else {
    lines.push(`⏰ ${esc(who.tr('یادآوری ندارید.'))}`);
  }
  if (await loadAiSecret(who.actor.id)) {
    lines.push('', hint(who.tr('برای یادآورِ تازه بنویسید، مثلاً «فردا ساعت ۱۰ یادم بنداز فاکتور را بفرستم».')));
  }
  const appBtn = appButton(who.tr, '/meetings', 'باز کردن در برنامه');
  const keyboard: Keyboard = [...(appBtn ? [[appBtn]] : []), backRow(who.tr)];
  await show(chatId, tidy(lines), keyboard, messageId);
}

/** «DeepSeek — deepseek-chat» برای پیام‌ها. */
function aiLabel(provider: ProviderId, model: string): string {
  return `${PROVIDERS[provider]?.label ?? provider}${model ? ` — ${model}` : ''}`;
}

/** خطِ وضعیتِ هوشِ مصنوعی در منو (۲.۱۰.۰) — همیشه معلوم باشد وصل است یا نه. */
async function aiStatusLine(who: Who): Promise<string> {
  const secrets = await loadAiSecrets(who.actor.id);
  const secret = secrets[0];
  const backups = secrets.length > 1 ? ` ${who.tr('(+{n} جایگزین)', { n: secrets.length - 1 })}` : '';
  return secret
    ? `🤖 ${esc(who.tr('هوشِ مصنوعی: {name}', { name: aiLabel(secret.provider, secret.model) }))}${esc(backups)}${NL}${hint(who.tr('می‌توانید سؤالتان را هم آزاد بنویسید؛ هوشِ مصنوعیِ شما جواب می‌دهد. /new گفت‌وگو را از نو شروع می‌کند.'))}`
    : `🤖 ${esc(who.tr('هوشِ مصنوعی وصل نیست.'))}${NL}${hint(who.tr('با وصل‌کردنش می‌توانید آزاد بپرسید، مثلاً «امروز چه تسکی دارم؟». دکمهٔ «هوشِ مصنوعی» را بزنید.'))}`;
}

/** صفحهٔ «هوشِ مصنوعی» در ربات: وضعیت + راهِ وصل/عوض‌کردن. */
async function showAi(chatId: number, who: Who, messageId?: number) {
  const secrets = await loadAiSecrets(who.actor.id);
  const secret = secrets[0];
  const lines = secret
    ? [
      heading('🤖', who.tr('هوشِ مصنوعی')),
      '',
      `✅ ${esc(who.tr('هوشِ مصنوعیِ شما وصل است: {name}', { name: aiLabel(secret.provider, secret.model) }))}`,
      // ترتیبِ جایگزین‌ها — اگر اولی به سقف خورد، ربات سراغِ بعدی می‌رود.
      ...(secrets.length > 1
        ? ['', `<b>${esc(who.tr('ترتیبِ امتحان:'))}</b>`, ...secrets.map((x, i) => `${i + 1}. ${esc(aiLabel(x.provider, x.model))}`)]
        : []),
      '',
      esc(who.tr('سؤالتان را آزاد بنویسید؛ مثلاً «امروز چه تسکی دارم؟» یا «۲ ساعت روی پروژهٔ آلفا ثبت کن». هر تغییری پیش از انجام از شما تأیید می‌گیرد.')),
      hint(who.tr('برای عوض‌کردنِ مدل یا ارائه‌دهنده به پروفایل ← «دستیارِ هوشِ مصنوعی» بروید.')),
    ]
    : [
      heading('🤖', who.tr('هوشِ مصنوعی')),
      '',
      `➕ ${esc(who.tr('هنوز هوشِ مصنوعی وصل نکرده‌اید.'))}`,
      '',
      esc(who.tr('با وصل‌کردنِ هوشِ مصنوعیِ خودتان، ربات متنِ آزاد را می‌فهمد. راهِ رایگان: «ورود با OpenRouter» در پروفایل ← «دستیارِ هوشِ مصنوعی». DeepSeek، ChatGPT، Claude، Gemini و … هم با کلیدِ خودتان وصل می‌شوند.')),
    ];
  const open = appButton(who.tr, '/profile?tab=mcp', secret ? 'تنظیمِ هوشِ مصنوعی' : 'وصل‌کردنِ هوشِ مصنوعی');
  const keyboard: Keyboard = [...(open ? [[open]] : []), backRow(who.tr)];
  await show(chatId, tidy(lines), keyboard, messageId);
}

/**
 * خبرِ وصل/قطع‌شدنِ هوشِ مصنوعی به تلگرامِ خودِ کاربر (۲.۱۰.۰) — تا در ربات هم
 * معلوم باشد چه چیزی وصل است. بی‌اتصالِ تلگرام کاری نمی‌کند؛ خطای تلگرام هم
 * ذخیرهٔ پروفایل را نمی‌شکند.
 */
export async function notifyAiChange(userId: number, connection: AiConnectionView | null): Promise<void> {
  try {
    const [row] = await db.select({ chatId: users.telegramChatId, locale: users.locale }).from(users).where(eq(users.id, userId));
    if (!row?.chatId) return;
    const sys = await systemLocale();
    const tr = await translatorFor(row.locale && isLocale(row.locale) ? row.locale : sys.locale);
    const text = connection
      ? `✅ <b>${esc(tr('هوشِ مصنوعیِ شما وصل است: {name}', { name: aiLabel(connection.provider, connection.model) }))}</b>${NL}${esc(tr('حالا می‌توانید سؤالتان را همین‌جا آزاد بنویسید.'))}`
      : `🤖 <b>${esc(tr('هوشِ مصنوعیِ ربات قطع شد؛ دکمه‌ها مثلِ قبل کار می‌کنند.'))}</b>`;
    // ⚠️ منو با نقشِ همین نفر — پیش از این مالک دوباره دکمهٔ ساعت و تایمر می‌دید.
    const who = await whoById(userId);
    await postHtml('sendMessage', { chat_id: Number(row.chatId), text, reply_markup: { inline_keyboard: who ? await menuFor(who) : menu(tr) } });
  } catch {
    // اعلانِ جانبی است.
  }
}

/* ---------------- دستورها ---------------- */

/**
 * ردیفِ «بازگشت» (۲.۹.۲) — هر زیرمنو یکی دارد؛ پیش از این از فهرستِ پروژه یا
 * مدت راهی به عقب نبود و باید دستور را دوباره تایپ می‌کردی.
 * پیش‌فرض: منوی اصلی؛ انتخابِ مدت به فهرستِ پروژه برمی‌گردد.
 */
function backRow(tr: Translator, data = 'm:menu'): Button[] {
  return [{ text: `↩️ ${tr('بازگشت')}`, callback_data: data }];
}

/**
 * صفحهٔ اصلی (۲.۱۲.۰): به‌جای فهرستِ دستورها، خلاصهٔ همین لحظه — تایمر، ساعتِ
 * امروز، تسک‌های باز و دیرکرد، و هوشِ مصنوعی. فهرستِ دستورها در /help است.
 */
async function showMenu(chatId: number, who: Who, messageId?: number) {
  const today = todayIn(who.tz);
  const [timer, todayLogs, inbox] = await Promise.all([
    timerView(who),
    myLogs(who.actor, { from: today, to: today, perPage: 1 }),
    myTasks(who.actor),
  ]);
  const overdue = inbox.active.filter((t) => t.dueDate && t.dueDate < today).length;
  const lines = [
    `👋 <b>${esc(who.tr('سلام {name}!', { name: who.name }))}</b>`,
    '',
    // مالک ساعت نمی‌زند: خطِ تایمر و «امروز» برایش نیست (مگر تایمری واقعاً از وب روشن باشد).
    ...(who.owner && !timer.running && !timer.pending ? [] : [
      timer.running
        ? stat('⏱', who.tr('تایمر روشن است'), esc(timer.running.title), ` · ${hm(timer.running.minutes)}`)
        : timer.pending
          ? `⏳ ${esc(who.tr('یک تایمرِ طولانی منتظرِ تأییدِ شماست.'))}`
          : `⏱ ${esc(who.tr('تایمر خاموش است'))}`,
      stat('🕒', who.tr('امروز'), hm(todayLogs.rangeMinutes)),
    ]),
    stat('📋', who.tr('تسکِ باز'), inbox.active.length, overdue > 0 ? ` · ⚠️ ${esc(who.tr('{n} دیرکرد', { n: overdue }))}` : ''),
    ...(inbox.review.length > 0 ? [stat('🔍', who.tr('در انتظارِ بازبینیِ شما'), inbox.review.length)] : []),
    '',
    await aiStatusLine(who),
  ];
  const keyboard = menu(who.tr, timer, who);
  await show(chatId, tidy(lines), keyboard, messageId);
}

/** /help — دستورها و چند نمونه. */
async function showHelp(chatId: number, who: Who) {
  // ⚠️ خطی که با «/menu» شروع شود در زبانِ راست‌به‌چپ چپ‌چین می‌شد؛ نشانهٔ RLM جهت را نگه می‌دارد.
  const lead = RTL_LOCALES.has(who.locale) ? RLM : '';
  // همان فهرستِ منوی «/» ِ همین نفر (نقش‌محور) + «لغو».
  const lines = [
    heading('ℹ️', who.tr('راهنما')),
    '',
    ...[...commandList(who.tr, who), { command: 'cancel', description: who.tr('لغو') }]
      .filter((c) => c.command !== 'help')
      .map((c) => `${lead}/${c.command} — ${esc(c.description)}`),
    '',
    // ۲.۲۳.۰: راهِ بازکردنِ کارتِ تسک با شماره جایی گفته نشده بود.
    hint(who.tr('شمارهٔ تسک (مثلاً ALZ-325) را بفرستید تا کارتش باز شود.')),
    // ۲.۳۴.۰
    hint(who.tr('ویدیو، لینکِ Loom، عکس یا پیامِ صوتی هم بفرستید و بنویسید چه کنم؛ دستیار می‌بیند و می‌شنود و مثلاً موردهای بازبینی و تسک می‌سازد.')),
  ];
  await send(chatId, tidy(lines), await menuFor(who));
}

async function showTasks(chatId: number, who: Who) {
  const today = todayIn(who.tz);
  const inbox = await myTasks(who.actor);
  // دیرکردها اول، بعد به ترتیبِ ددلاین؛ بی‌ددلاین‌ها ته.
  const byDue = <T extends { dueDate: string | null }>(xs: T[]) =>
    [...xs].sort((a, b) => (a.dueDate ?? '9999') .localeCompare(b.dueDate ?? '9999'));
  // دو خط برای هر تسک: «• عنوان · <code>ALZ-325</code>» و زیرش «📁 پروژه · 📅 ددلاین».
  // ⚠️ همیشه «•» — پیش از این تسکِ بی‌شماره «1.» می‌گرفت و فهرست دو شکل داشت.
  const card = (x: TaskRefRow & { projectTitle: string | null; dueDate: string | null }) =>
    [bulletHtml(taskHead(x)), subline(`📁 ${esc(x.projectTitle ?? '—')}`, dueHtml(x.dueDate, today, who.tr))].join(NL);
  const parts: string[] = [];
  if (inbox.active.length > 0) {
    parts.push(heading('📋', who.tr('تسک‌های باز'), inbox.active.length), '', ...byDue(inbox.active).slice(0, 15).map(card));
    parts.push(moreHtml(inbox.active.length, 15, who.tr));
  }
  if (inbox.review.length > 0) {
    parts.push('', heading('🔍', who.tr('در انتظارِ بازبینیِ شما'), inbox.review.length), '', ...byDue(inbox.review).slice(0, 10).map(card));
    parts.push(moreHtml(inbox.review.length, 10, who.tr));
  }
  if (inbox.waiting.length > 0) {
    parts.push('', stat('⏳', who.tr('قابلِ برداشتن'), inbox.waiting.length));
  }
  // راهنمای کارت فقط وقتی شماره‌ای در فهرست هست (کارفرمای خالص شماره ندارد).
  if ([...inbox.active, ...inbox.review].some((t) => t.number)) {
    parts.push('', hint(who.tr('برای دیدنِ کارتِ هر تسک، شماره‌اش را بفرستید.')));
  }
  const open = appButton(who.tr, '/tasks', 'باز کردن در برنامه');
  const keyboard: Keyboard = [...(open ? [[open]] : []), backRow(who.tr)];
  await send(chatId, parts.length > 0 ? tidy(parts) : `🎉 ${esc(who.tr('تسکِ بازی ندارید.'))}`, keyboard);
}

/**
 * کارتِ یک تسک از روی شماره (۲.۱۶.۰). «ALZ-325» مستقیم؛ «#325» بینِ تسک‌های
 * خودِ کاربر (صندوق) — چون بی‌کدِ پروژه معلوم نیست کدام پروژه. ⚠️ گاردِ دیدن
 * در `findTaskByRef`/`myTasks` است؛ ناپیدا و ممنوع یک جواب دارند.
 */
async function showTaskRef(chatId: number, who: Who, ref: ParsedTaskRef) {
  let found: { taskId: number; ref: string } | null = null;
  if (ref.kind === 'global') {
    const t = await findTaskByRef(who.actor, ref);
    if (t) found = { taskId: t.taskId, ref: t.ref };
  } else {
    const inbox = await myTasks(who.actor);
    const hits = [...inbox.active, ...inbox.waiting, ...inbox.review].filter((t) => t.number === ref.number);
    const unique = [...new Map(hits.map((t) => [t.id, t])).values()];
    if (unique.length > 1) {
      // چند پروژه تسکِ همین شماره را دارند ← کدِ کامل را نشان بده.
      const lines = unique.slice(0, 8).map((t) => bulletHtml(taskHead(t), esc(t.projectTitle ?? '')));
      await send(chatId, [heading('🔢', who.tr('چند تسک با این شماره دارید؛ کدِ کامل را بفرستید:')), '', ...lines].join(NL));
      return;
    }
    const one = unique[0];
    if (one) found = { taskId: one.id, ref: taskRefGlobal({ id: one.projectId, code: one.projectCode }, ref.number) };
  }
  if (!found) {
    await send(chatId, `🔎 ${esc(who.tr('تسکی با این شماره پیدا نشد. اگر در کارهای شما نیست، کدِ کاملش را بفرستید؛ مثلاً ALZ-325.'))}`);
    return;
  }
  const card = await taskCard(found.taskId, who.locale, who.tr, who.actor.id);
  const open = appButton(who.tr, `/t/${found.ref}`, 'باز کردن در برنامه');
  // ۲.۲۳.۰: از کارت یک ضربه تا فهرستِ تسک‌ها.
  const keyboard: Keyboard = [[...(open ? [open] : []), { text: `📋 ${who.tr('تسک‌های من')}`, callback_data: 'm:tasks' }]];
  await send(chatId, (card?.lines ?? [code(found.ref)]).join(NL), keyboard);
}

async function showHours(chatId: number, who: Who) {
  const today = todayIn(who.tz);
  const [totals, todayLogs, timer] = await Promise.all([
    myTotals(who.actor, new Date(), who.weekStart),
    myLogs(who.actor, { from: today, to: today, perPage: 20 }),
    timerView(who),
  ]);
  const lines = [
    heading('🕒', who.tr('ساعت‌های من')),
    '',
    stat('📅', who.tr('امروز'), hm(todayLogs.rangeMinutes)),
    stat('🗓', who.tr('این هفته'), hm(totals.week)),
    stat('📆', who.tr('این ماه'), hm(totals.month)),
  ];
  if (todayLogs.rows.length > 0) {
    lines.push('', heading('📝', who.tr('ثبت‌های امروز'), todayLogs.rows.length));
    for (const r of todayLogs.rows.slice(0, 8)) {
      lines.push(bulletHtml(`<b>${hm(r.minutes)}</b>`, esc(r.projectTitle ?? who.tr('کارِ عمومی')), r.description ? esc(clip(r.description, 60)) : ''));
    }
    lines.push(moreHtml(todayLogs.rows.length, 8, who.tr));
  }
  if (timer.running) lines.push('', stat('⏱', who.tr('تایمر روشن است'), esc(timer.running.title), ` · ${hm(timer.running.minutes)}`));
  await send(chatId, tidy(lines), menu(who.tr, timer, who));
}

/** پروژه‌های قابلِ ثبت: اخیراً کارشده‌ها اول. */
async function projectChoices(who: Who, limit = 12) {
  const all = await loggableProjects(who.actor);
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const recent = await myLogs(who.actor, { from: since, to: todayIn(who.tz), perPage: 200 });
  const order = new Map<number, number>();
  recent.rows.forEach((r, i) => { if (r.projectId && !order.has(r.projectId)) order.set(r.projectId, i); });
  return [...all]
    .sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9))
    .slice(0, limit);
}

async function pickProject(chatId: number, who: Who, prefix: 't:s' | 'l:j', title: string, messageId?: number) {
  const list = await projectChoices(who);
  const keyboard: Keyboard = list.map((p) => [{ text: p.title.slice(0, 60), callback_data: `${prefix}:${p.id}` }]);
  if (canLogGeneral(who.actor)) keyboard.push([{ text: who.tr('کارِ عمومی (بدونِ پروژه)'), callback_data: `${prefix}:0` }]);
  if (keyboard.length === 0) {
    await send(chatId, `ℹ️ ${esc(who.tr('پروژه‌ای برای ثبتِ ساعت ندارید.'))}`, await menuFor(who));
    return;
  }
  keyboard.push(backRow(who.tr));
  await show(chatId, title, keyboard, messageId);
}

async function timerStart(chatId: number, who: Who, messageId?: number) {
  const state = await timerState(who.actor);
  if (state.running) {
    await send(chatId, [
      heading('⏱', who.tr('تایمر روشن است')),
      `📁 ${esc(state.running.projectTitle ?? who.tr('کارِ عمومی'))} · <b>${hm(state.running.minutes)}</b>`,
    ].join(NL), [[{ text: `⏹ ${who.tr('توقفِ تایمر')}`, callback_data: 't:x' }], backRow(who.tr)]);
    return;
  }
  if (state.pending) {
    await send(chatId, `⏳ ${esc(who.tr('یک تایمرِ طولانی منتظرِ تأییدِ شماست؛ آن را در برنامه، صفحهٔ ساعت‌های کاری، تأیید کنید.'))}`, await menuFor(who));
    return;
  }
  await pickProject(chatId, who, 't:s', heading('▶️', who.tr('تایمر روی کدام پروژه شروع شود؟')), messageId);
}

async function timerStop(chatId: number, who: Who) {
  try {
    const before = await timerView(who);
    const result = await stopTimer(who.actor, '');
    await audit(who, 'timer.stop', { minutes: result.minutes });
    await send(chatId, result.parked
      ? `⏳ ${esc(who.tr('تایمر بیش از حد طولانی بود؛ مدتِ آن را در برنامه، صفحهٔ ساعت‌های کاری، تأیید کنید.'))}`
      : [
        heading('⏹', who.tr('تایمر متوقف شد')),
        `📁 ${esc(before.running?.title ?? who.tr('کارِ عمومی'))}`,
        `⏱ ${esc(who.tr('{time} ثبت شد', { time: hm(result.minutes) }))}`,
      ].join(NL), await menuFor(who));
  } catch (error) {
    if (error instanceof TimerError) {
      await send(chatId, `⏱ ${esc(who.tr('تایمری روشن نیست.'))}`, await menuFor(who));
      return;
    }
    throw error;
  }
}

/**
 * شناسهٔ پروژه از دادهٔ دکمه: `0` = کارِ عمومی (null)، عددِ مثبت = پروژه،
 * هر چیزِ دیگر (متن، منفی، اعشار) = undefined و **هیچ کاری**. ⚠️ دادهٔ دکمه را
 * هر کسی می‌تواند دستی بسازد؛ پیش از این `t:s:abc` به «کارِ عمومی» می‌افتاد.
 */
function projectArg(raw: string | undefined): number | null | undefined {
  if (!raw || !/^\d{1,10}$/.test(raw)) return undefined;
  const id = Number(raw);
  return id === 0 ? null : id;
}

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240, 300, 360, 420, 480];

/* ---------------- دکمه‌ها ---------------- */

/** «بله، وصل کن» / «نه» زیرِ پرسشِ اتصال. پیامِ پرسش جایش را به نتیجه می‌دهد. */
async function answerLink(chatId: number, messageId: number, data: string) {
  const tr = await translatorFor((await systemLocale()).locale);
  if (data === 'lkx') {
    await edit(chatId, messageId, `✖️ ${esc(tr('وصل نشد. اگر خودتان می‌خواهید وصل کنید، از پروفایلِ خودتان در برنامه «اتصال» را بزنید.'))}`);
    return;
  }
  const result = await linkTelegramChat(data.slice(3), String(chatId));
  if (result !== 'ok') {
    await edit(chatId, messageId, result === 'taken'
      ? `⚠️ ${esc(tr('این حسابِ تلگرام به کاربرِ دیگری وصل است.'))}`
      : `⚠️ ${esc(tr('این لینک معتبر نیست یا قبلاً استفاده شده؛ از پروفایل دوباره «اتصال» را بزنید.'))}`);
    return;
  }
  const who = await whoIs(chatId);
  if (!who) {
    // ⚠️ وصل شد ولی حساب فعال نیست (مثلاً «فقط مالی») — بی‌جواب نماند.
    await sendNotLinked(chatId);
    return;
  }
  await edit(chatId, messageId, `✅ <b>${esc(who.tr('تلگرامِ شما وصل شد. از این به بعد اعلان‌ها هم اینجا می‌آیند.'))}</b>`);
  await localizeChatMenu(chatId, who);
  // صفحه‌کلیدِ پایین با پیامِ خودش می‌آید — `editMessageText` آن را نمی‌پذیرد.
  await postHtml('sendMessage', { chat_id: chatId, text: `👋 ${esc(who.tr('خوش آمدید!'))}`, reply_markup: replyKeyboard(who) });
  await showMenu(chatId, who);
}

async function onCallback(update: NonNullable<TgUpdate['callback_query']>) {
  const msg = update.message;
  if (msg && (msg.chat.type === 'group' || msg.chat.type === 'supergroup')) return await onGroupCallback(update, msg);
  await api('answerCallbackQuery', { callback_query_id: update.id });
  if (!msg || (msg.chat.type && msg.chat.type !== 'private')) return;
  const chatId = msg.chat.id;
  // 🔗 تأییدِ اتصال (۳.۲۷.۰) — پیش از `whoIs`، چون هنوز وصل نیست.
  if (update.data === 'lkx' || update.data?.startsWith('lk:')) return await answerLink(chatId, msg.message_id, update.data);
  const who = await whoIs(chatId);
  if (!who) { await sendNotLinked(chatId); return; }
  const data = update.data ?? '';
  const [kind, op, a, b] = data.split(':');

  try {
    if (kind === 'm' && op === 'menu') return await showMenu(chatId, who, msg.message_id);
    if (kind === 'm' && op === 'team') return await showTeam(chatId, who, msg.message_id);
    if (kind === 'm' && op === 'co') return await showCompany(chatId, who, msg.message_id);
    // 🔕 / بازگرداندن — فقط انواعِ یادآورِ خودکار و گزارشِ صبحگاهی.
    if ((kind === 'q' || kind === 'u') && op && [...MUTABLE_REMINDERS, 'brief'].includes(op)) {
      const next = kind === 'q' ? [...new Set([...who.muted, op])] : who.muted.filter((m) => m !== op);
      await db.update(users).set({ telegramMuted: next, updatedAt: new Date() }).where(eq(users.id, who.actor.id));
      await audit(who, kind === 'q' ? 'telegram.mute' : 'telegram.unmute', { type: op });
      await send(chatId, kind === 'q'
        ? `🔕 ${esc(who.tr('باشد؛ این یادآوری دیگر در تلگرام نمی‌آید. (در برنامه می‌ماند.)'))}`
        : `🔔 ${esc(who.tr('این یادآوری دوباره در تلگرام می‌آید.'))}`,
      kind === 'q' ? [[{ text: `↩️ ${who.tr('بازگرداندن')}`, callback_data: `u:${op}` }]] : undefined);
      return;
    }
    // ↩️ پاسخ از زیرِ اعلان: پرسشِ «پاسخ‌تان را بنویسید» با ForceReply.
    if (kind === 'r' && (op === 'm' || op === 'c')) {
      const target: ReplyTarget | null = op === 'm' && /^\d+$/.test(a ?? '')
        ? { thread: Number(a) }
        : op === 'c' && /^\d+$/.test(a ?? '') && /^\d+$/.test(b ?? '') ? { projectId: Number(a), commentId: Number(b) } : null;
      if (!target) return;
      pendingReplies.set(chatId, { target, at: Date.now() });
      await postHtml('sendMessage', {
        chat_id: chatId, text: `✍️ ${esc(who.tr('پاسخ‌تان را بنویسید (برای لغو: /cancel):'))}`,
        reply_markup: { force_reply: true, input_field_placeholder: who.tr('پاسخ') },
      });
      return;
    }
    // درخواستِ پرداخت: دکمهٔ اول فقط می‌پرسد؛ «A»/«R» ِ بزرگ یعنی تأییدِ دوم.
    if (kind === 'pr' && op && a && /^\d+$/.test(a) && who.actor.roles.includes('owner')) {
      const req = (await listRequests(who.actor, 'pending').catch(() => [])).find((r) => r.id === Number(a));
      // ۲.۲۳.۰: پرسش و نتیجه هر دو می‌گویند **کدام** درخواست (نام، مبلغ، پروژه، یادداشت).
      const what = req
        ? [
          bulletHtml(esc(req.userName ?? '—'), `<b>${moneyHtml(req.amount, req.currencyCode)}</b>`, esc(req.projectTitle ?? '')),
          ...(req.note?.trim() ? [subline(`📝 ${esc(clip(req.note, 200))}`)] : []),
        ]
        : [];
      if (op === 'a' || op === 'r') {
        await send(chatId, [heading('❓', op === 'a' ? who.tr('این درخواستِ پرداخت تأیید شود؟') : who.tr('این درخواستِ پرداخت رد شود؟')), ...what].join(NL), [[
          { text: `✅ ${who.tr('بله')}`, callback_data: `pr:${op === 'a' ? 'A' : 'R'}:${a}` },
          { text: `✖️ ${who.tr('خیر')}`, callback_data: 'm:co' },
        ]]);
        return;
      }
      if (op === 'A' || op === 'R') {
        // ⚠️ نتیجه می‌گوید **کدام** درخواست — نه فقط «تأیید شد».
        await decideRequest(who.actor, Number(a), op === 'A' ? 'approved' : 'rejected', '');
        await audit(who, 'payment.decide', { requestId: Number(a), decision: op });
        await edit(chatId, msg.message_id, [op === 'A' ? heading('✅', who.tr('تأیید شد.')) : heading('✖️', who.tr('رد شد.')), ...what].join(NL));
        return await showCompany(chatId, who);
      }
    }
    // 📎 فایل: کجا برود؟
    if (kind === 'f') {
      if (op === 'x') { pendingFiles.delete(chatId); await edit(chatId, msg.message_id, `✖️ ${esc(who.tr('لغو شد.'))}`); return; }
      // 🤖 دستیار عکس را ببیند (۲.۳۴.۰).
      if (op === 'a') {
        const item = pendingFiles.get(chatId);
        pendingFiles.delete(chatId);
        if (!item || Date.now() - item.at > 10 * 60_000) {
          await edit(chatId, msg.message_id, `⚠️ ${esc(who.tr('این درخواست منقضی شده است؛ دوباره بپرسید.'))}`);
          return;
        }
        await edit(chatId, msg.message_id, `🤖 ${esc(who.tr('دستیار دارد عکس را می‌بیند…'))}`);
        return await onImage(chatId, who, item, item.caption);
      }
      if (op === 'p' || op === 't') {
        const list = await fileProjects(who);
        const rows: Keyboard = list.map((pr) => [{ text: pr.title.slice(0, 60), callback_data: `f:${op === 'p' ? 'pp' : 'tp'}:${pr.id}` }]);
        rows.push([{ text: `✖️ ${who.tr('لغو')}`, callback_data: 'f:x' }]);
        await edit(chatId, msg.message_id, heading('📁', who.tr('کدام پروژه؟')), rows);
        return;
      }
      const id = projectArg(a);
      if (!id) return;
      if (op === 'pp') return await finishFile(chatId, who, msg.message_id, { projectId: id });
      if (op === 'tp') {
        // ⚠️ فقط تسک‌هایی که خودِ کاربر در صندوقش دارد؛ نه تسکِ دیگران.
        const inbox = await myTasks(who.actor);
        const tasksOf = [...inbox.active, ...inbox.review].filter((t) => t.projectId === id).slice(0, 12);
        if (tasksOf.length === 0) {
          await edit(chatId, msg.message_id, `ℹ️ ${esc(who.tr('در این پروژه تسکِ بازی ندارید.'))}`, [
            [{ text: `📁 ${who.tr('فایل‌های پروژه')}`, callback_data: `f:pp:${id}` }],
            [{ text: `✖️ ${who.tr('لغو')}`, callback_data: 'f:x' }],
          ]);
          return;
        }
        await edit(chatId, msg.message_id, heading('📌', who.tr('کدام تسک؟')), [
          ...tasksOf.map((t) => [{ text: t.title.slice(0, 60), callback_data: `f:tt:${t.id}` }]),
          [{ text: `✖️ ${who.tr('لغو')}`, callback_data: 'f:x' }],
        ]);
        return;
      }
      if (op === 'tt') return await finishFile(chatId, who, msg.message_id, { taskId: id });
    }
    if (kind === 'm' && op === 'ai') return await showAi(chatId, who, msg.message_id);
    if (kind === 'm' && op === 'meet') return await showMeetings(chatId, who, msg.message_id);
    if (kind === 'm' && op === 'set') return await showSettings(chatId, who, msg.message_id);
    if (kind === 's') return await onSettingsButton(chatId, who, msg.message_id, op ?? '', a ?? '');
    if (kind === 'm' && op === 'tasks') return await showTasks(chatId, who);
    if (kind === 'm' && op === 'hours') return await showHours(chatId, who);
    if (kind === 't' && op === 'p') return await timerStart(chatId, who, msg.message_id);
    if (kind === 't' && op === 'x') return await timerStop(chatId, who);
    if (kind === 't' && op === 's') {
      const projectId = projectArg(a);
      if (projectId === undefined) return;
      await startTimer(who.actor, projectId);
      await audit(who, 'timer.start', { projectId });
      const title = projectId ? (await projectTitle(who.actor, projectId)) : who.tr('کارِ عمومی');
      const at = new Intl.DateTimeFormat('en-GB', { timeZone: who.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
      await edit(chatId, msg.message_id, [heading('▶️', who.tr('تایمر روشن شد')), `📁 ${esc(title)}`, `🕐 ${esc(who.tr('شروع'))}: <b>${at}</b>`].join(NL),
        [[{ text: `⏹ ${who.tr('توقفِ تایمر')}`, callback_data: 't:x' }], backRow(who.tr)]);
      return;
    }
    if (kind === 'l' && op === 'p') return await pickProject(chatId, who, 'l:j', heading('➕', who.tr('ساعت روی کدام پروژه ثبت شود؟')), msg.message_id);
    if (kind === 'l' && op === 'j') {
      const parsed = projectArg(a);
      if (parsed === undefined) return;
      // ⚠️ دکمهٔ دست‌ساز برای پروژهٔ ممنوع حتی صفحهٔ انتخابِ مدت را هم نمی‌گیرد.
      if (!(await canLogTime(who.actor, parsed))) return;
      const pid = parsed ?? 0;
      const rows: Keyboard = [];
      for (let i = 0; i < DURATIONS.length; i += 4) {
        rows.push(DURATIONS.slice(i, i + 4).map((m) => ({ text: hm(m), callback_data: `l:m:${pid}:${m}` })));
      }
      rows.push(backRow(who.tr, 'l:p'));
      const title = parsed === null ? who.tr('کارِ عمومی') : await projectTitle(who.actor, parsed);
      await edit(chatId, msg.message_id, [heading('➕', who.tr('امروز چقدر کار کردید؟')), `📁 ${esc(title)}`].join(NL), rows);
      return;
    }
    if (kind === 'l' && op === 'm') {
      const projectId = projectArg(a);
      const minutes = Number(b);
      if (projectId === undefined || !/^\d+$/.test(b ?? '') || !DURATIONS.includes(minutes)) return;
      const date = todayIn(who.tz);
      await addOrMerge(who.actor, { projectId, logDate: date, minutes, description: '' });
      await audit(who, 'timelog.add', { projectId, minutes, date });
      const title = projectId ? (await projectTitle(who.actor, projectId)) : who.tr('کارِ عمومی');
      await edit(chatId, msg.message_id, [heading('✅', who.tr('ساعت ثبت شد')), `📁 ${esc(title)}`, `⏱ <b>${hm(minutes)}</b> · 📅 ${esc(who.tr('امروز'))}`].join(NL), await menuFor(who));
      return;
    }
    if (kind === 'p' && op && a) {
      const choice = projectArg(a);
      if (choice === undefined) return;
      const picked = choice === null ? null : await projectTitle(who.actor, choice);
      await edit(chatId, msg.message_id, picked ? `📁 <b>${esc(picked)}</b>` : `✖️ ${esc(who.tr('هیچ‌کدام'))}`);
      await api('sendChatAction', { chat_id: chatId, action: 'typing' });
      const result = await resolveChoice(who.actor.id, op, choice ?? 0);
      if (!result) {
        await send(chatId, `⚠️ ${esc(who.tr('این درخواست منقضی شده است؛ دوباره بپرسید.'))}`);
        return;
      }
      await deliver(chatId, who, result);
      return;
    }
    if (kind === 'a' && (op === 'y' || op === 'n') && a) return await answerConfirm(chatId, who, msg.message_id, a, op === 'y');
  } catch (error) {
    await send(chatId, explainError(who.tr, error), await menuFor(who));
  }
}

/** «بله/خیر» ِ کارِ هوشِ مصنوعی — چتِ خصوصی و گروه. */
async function answerConfirm(chatId: number, who: Who, messageId: number, id: string, approve: boolean, scope?: GroupScope) {
  await edit(chatId, messageId, approve ? `⏳ ${esc(who.tr('در حالِ انجام…'))}` : `✖️ ${esc(who.tr('لغو شد.'))}`);
  await api('sendChatAction', { chat_id: chatId, action: 'typing' });
  const result = await resolvePending(who.actor.id, id, approve);
  if (!result) {
    await edit(chatId, messageId, `⚠️ ${esc(who.tr('این درخواست منقضی شده است؛ دوباره بپرسید.'))}`);
    return;
  }
  // ⚠️ «⏳ در حالِ انجام…» آویزان نماند — همان پیام نتیجه می‌شود.
  // ⚠️ ۲.۳۷.۱: «✅» فقط وقتی سرور واقعاً انجام داد؛ پیش از این ردِ سرور هم «انجام شد» بود.
  if (approve) {
    const failed = result.done?.failed ?? 0;
    const total = result.done?.total ?? 1;
    await edit(chatId, messageId, failed === 0
      ? `✅ ${esc(who.tr('انجام شد'))}`
      : failed < total
        ? `⚠️ ${esc(who.tr('بخشی انجام نشد'))}`
        : `⚠️ ${esc(who.tr('انجام نشد'))}`);
    await deliver(chatId, who, result, { scope, replyTo: scope ? messageId : undefined });
  }
}

/**
 * دکمه در گروهِ پروژه (۲.۳۴.۰). ⚠️ فقط «بله/خیر» ِ دستیار، و فقط کسی که پرسیده —
 * بقیهٔ اعضا با یک هشدارِ کوتاه کنار می‌روند و کاری به نامِ دیگری انجام نمی‌شود.
 */
async function onGroupCallback(update: NonNullable<TgUpdate['callback_query']>, msg: TgMessage) {
  const [kind, op, id] = (update.data ?? '').split(':');
  if (kind !== 'a' || (op !== 'y' && op !== 'n') || !id) {
    await api('answerCallbackQuery', { callback_query_id: update.id });
    return;
  }
  const owner = pendingOwner(id);
  const who = await whoIs(update.from.id);
  if (!who || owner !== who.actor.id) {
    const tr = who?.tr ?? await translatorFor((await systemLocale()).locale);
    await api('answerCallbackQuery', {
      callback_query_id: update.id, show_alert: true,
      text: owner === null ? tr('این درخواست منقضی شده است؛ دوباره بپرسید.') : tr('فقط کسی که پرسیده می‌تواند تأیید کند.'),
    });
    return;
  }
  await api('answerCallbackQuery', { callback_query_id: update.id });
  const scope = await groupScope(msg.chat.id);
  if (!scope) return;
  try {
    await answerConfirm(msg.chat.id, await inGroup(who), msg.message_id, id, op === 'y', scope);
  } catch (error) {
    await send(msg.chat.id, explainError(who.tr, error), undefined, msg.message_id);
  }
}

/**
 * نامِ پروژه برای پیام — ⚠️ فقط اگر کاربر آن پروژه را در برنامه می‌بیند؛ وگرنه
 * `#id`. شناسه از دکمهٔ دست‌ساز یا از مدلِ هوشِ مصنوعی می‌آید و نباید نامِ
 * پروژهٔ دیگران را لو بدهد (یافتهٔ ممیزیِ ۲.۱۲.۰).
 */
async function projectTitle(actor: Actor, id: number): Promise<string> {
  if (!(await canViewProject(actor, id))) return `#${id}`;
  const [row] = await db.select({ title: projects.title }).from(projects).where(eq(projects.id, id));
  return row?.title ?? `#${id}`;
}

/**
 * نامِ تسک با همان گاردِ برنامه (`getTaskDetail`): پروژه دیده شود، تسکِ خصوصی
 * فقط برای سازنده/مسئول/مدیرِ همان پروژه، و تسکِ «پنهان از کارفرما» نه برای
 * کارفرما. ⚠️ نسخهٔ دست‌سازِ قبلی `clientHidden` را نمی‌سنجید و تسک‌های حذف‌شده
 * را هم نام می‌برد.
 */
async function taskTitle(actor: Actor, id: number): Promise<string> {
  try {
    return (await getTaskDetail(actor, id)).task.title;
  } catch {
    // «ممنوع» و «یافت نشد» یکی‌اند — وجودِ تسکِ پنهان لو نمی‌رود.
    return `#${id}`;
  }
}

function explainError(tr: Translator, error: unknown): string {
  if (error instanceof TimerError) {
    return `⏱ ${esc(error.code === 'already_running' ? tr('یک تایمر از قبل روشن است.') : tr('تایمری روشن نیست.'))}`;
  }
  return `⚠️ ${esc(tr('این کار انجام نشد؛ شاید دسترسی ندارید.'))}`;
}

/* ---------------- هوشِ مصنوعی ---------------- */

/** نامِ خوانای ابزارِ نوشتنی برای پیامِ تأیید. */
const WRITE_TITLES: Record<string, string> = {
  log_hours: 'ثبتِ ساعتِ کار',
  start_timer: 'شروعِ تایمر',
  stop_timer: 'توقفِ تایمر',
  create_task: 'ساختنِ تسک',
  set_task_status: 'تغییرِ وضعیتِ تسک',
  add_comment: 'نوشتنِ کامنت در پروژه',
  send_message: 'فرستادنِ پیامِ مستقیم',
  message_management: 'پیام به مدیریت',
  create_reminder: 'ساختنِ یادآور',
  delete_reminder: 'حذفِ یادآور',
  // ۲.۱۳.۰ — همهٔ کارهای سایت
  update_task: 'ویرایشِ تسک',
  refer_task: 'ارجاعِ تسک',
  claim_task: 'برداشتنِ تسک',
  add_task_note: 'یادداشت روی تسک',
  toggle_comment_done: 'انجام/باز کردنِ کامنت',
  apply_qa: 'اعمالِ چک‌لیستِ QA',
  toggle_qa_item: 'تیکِ آیتمِ QA',
  create_review: 'ساختنِ بازبینی',
  update_review: 'ویرایشِ بازبینی',
  add_review_item: 'افزودنِ مورد به بازبینی',
  add_project_link: 'افزودنِ پیوند به پروژه',
  pin_file: 'سنجاقِ فایل',
  reply_message: 'پاسخ در گفتگو',
  mute_conversation: 'بی‌صدا کردنِ گفتگو',
  create_channel: 'ساختنِ کانال',
  create_project_group: 'گروهِ گفتگوی پروژه',
  mark_notification_read: 'خوانده‌شدنِ اعلان',
  create_meeting: 'ساختنِ جلسه',
  update_meeting: 'ویرایشِ جلسه',
  record_leave: 'ثبتِ مرخصی',
  set_weekly_schedule: 'برنامهٔ هفتگی',
  onboarding_toggle: 'تیکِ آنبوردینگ',
  onboarding_start: 'شروعِ آنبوردینگ',
  onboarding_add_task: 'افزودنِ کارِ آنبوردینگ',
  update_time_log: 'ویرایشِ ساعتِ ثبت‌شده',
  resolve_long_timer: 'تکلیفِ تایمرِ طولانی',
  update_my_profile: 'ویرایشِ پروفایلِ من',
  set_my_timezone: 'منطقهٔ زمانیِ من',
  set_notification_prefs: 'تنظیمِ اعلان‌ها',
  delete_task: 'حذفِ تسک',
  delete_comment: 'حذفِ کامنت',
  delete_project_file: 'حذفِ فایلِ پروژه',
  delete_review: 'حذفِ بازبینی',
  delete_meeting: 'حذفِ جلسه',
  delete_conversation: 'حذفِ گفتگو',
  leave_conversation: 'خروج از گفتگو',
  delete_group_message: 'حذفِ پیامِ گروه',
  delete_leave: 'حذفِ مرخصی',
  delete_time_log: 'حذفِ ساعتِ ثبت‌شده',
  delete_onboarding_task: 'حذفِ کارِ آنبوردینگ',
  delete_qa_item: 'حذفِ آیتمِ QA',
  create_project: 'ساختنِ پروژه',
  update_project: 'ویرایشِ پروژه',
  set_project_status: 'تغییرِ وضعیتِ پروژه',
  archive_project: 'بایگانیِ پروژه',
  delete_project: 'حذفِ پروژه',
  add_project_member: 'افزودنِ عضو به پروژه',
  remove_project_member: 'برداشتنِ عضو از پروژه',
  set_project_access: 'قطع/وصلِ دسترسی به پروژه',
  set_project_clients: 'کارفرمایانِ پروژه',
  remove_qa_role: 'برداشتنِ نقشِ QA',
  tender_bid: 'پیشنهادِ مناقصه',
  project_units: 'کارکردِ تعدادی',
  my_payment_request: 'درخواستِ پرداختِ من',
  create_ledger_entry: 'ثبتِ درآمد یا هزینه',
  update_ledger_entry: 'ویرایشِ ردیفِ دفتر',
  delete_ledger_entry: 'حذفِ ردیفِ دفتر',
  transfer_money: 'انتقالِ پول بینِ حساب‌ها',
  decide_payment_request: 'تأیید/ردِ درخواستِ پرداخت',
  pay: 'پرداخت',
  recurring_payment: 'پرداختِ دوره‌ای',
  finance_account: 'حسابِ مالی',
  fiscal_period: 'بستن/بازکردنِ دورهٔ مالی',
  create_person: 'افزودنِ عضو یا کارفرما',
  update_person: 'ویرایشِ عضو یا کارفرما',
  set_member_state: 'وضعیتِ عضو (فعال/سابق/قفل)',
  remove_person: 'حذفِ عضو یا کارفرما',
  staff_access: 'دسترسیِ همکارِ ادمین',
  access_register: 'دفترِ دسترسی‌ها',
  settings_catalog: 'تنظیماتِ پایه (ارز، تگ، دفتر، …)',
  system_settings: 'تنظیماتِ سامانه',
  company_info: 'مشخصاتِ شرکت',
  daily_report: 'گزارشِ روزانه',
};

/** نامِ خوانای آرگومان‌ها در پیامِ تأیید (۲.۱۱.۰) — به‌جای کلیدِ انگلیسیِ خام. */
const ARG_LABELS: Record<string, string> = {
  text: 'متن', title: 'عنوان', description: 'توضیح', hours: 'ساعت', minutes: 'دقیقه',
  date: 'تاریخ', due_date: 'مهلت', status: 'وضعیت', at: 'زمان', reminder_id: 'یادآور',
  amount: 'مبلغ', direction: 'نوع', account_id: 'حساب', user_id: 'شخص', state: 'وضعیت', role: 'نقش', note: 'یادداشت', name: 'نام', decision: 'تصمیم', confirm_title: 'تأییدِ نام', action: 'کار', archived: 'بایگانی', blocked: 'قطعِ دسترسی',
  // ۲.۳۴.۰ — بازبینی از ویدیو
  start_seconds: 'لحظهٔ ویدیو', end_seconds: 'تا لحظهٔ', video_url: 'لینکِ ویدیو', source: 'منبع', attach: 'پیوست', area: 'بخش',
};

/**
 * ابزارهای پیام: متنِ پیام در تأیید **کامل** نشان داده می‌شود — کاربر باید دقیقاً همان چیزی
 * را تأیید کند که فرستاده می‌شود (تا ۵۰۰۰ نویسه؛ `send` متنِ بلند را چند تکه می‌کند).
 */
const FULL_TEXT_TOOLS = new Set(['send_message', 'reply_message', 'message_management']);

/**
 * متن‌هایی که منتشر می‌شوند (کامنت، توضیحِ تسک و بازبینی، یادداشت) در تأیید **کامل** می‌آیند
 * (۳.۲۷.۰، ممیزیِ ربات). پیش از این از ۳۰۰ نویسه بریده می‌شد و هرچه مدل پس از آن نوشته بود
 * — مثلاً اطلاعاتِ خصوصیِ کسِ دیگر — بی‌آنکه کسی ببیند با «بله» منتشر می‌شد.
 */
const PUBLISHED_KEYS = new Set(['text', 'title', 'description', 'notes', 'note', 'body', 'content', 'message', 'summary']);

/** نامِ شخص در پیامِ تأیید — در گروهِ پروژه با دیدِ کارفرما ماسک می‌شود (۳.۲۶.۰). */
type Namer = (userId: number | null, name: string | null) => string;

async function describeArgs(actor: Actor, tr: Translator, args: Record<string, unknown>, fullText = false, namer?: Namer): Promise<string[]> {
  const lines: string[] = [];
  const pid = typeof args.project_id === 'number' ? args.project_id : null;
  // «• برچسب: <b>مقدار</b>» — مقدار پررنگ تا پیش از «بله» با یک نگاه دیده شود.
  const row = (label: string, value: string) => `• ${esc(label)}: <b>${esc(value)}</b>`;
  if (pid) lines.push(row(tr('پروژه'), await projectTitle(actor, pid)));
  if (typeof args.task_id === 'number') lines.push(row(tr('تسک'), await taskTitle(actor, args.task_id)));
  // ⚠️ گیرنده‌ها با نام، نه شناسه — کاربر باید بداند پیام به دستِ چه کسی می‌رسد.
  const ids = Array.isArray(args.recipient_user_ids) ? args.recipient_user_ids.filter((x): x is number => typeof x === 'number') : [];
  if (ids.length > 0) {
    const rows = await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ids));
    lines.push(row(tr('به'), ids.map((id) => {
      const name = rows.find((r) => r.id === id)?.name ?? null;
      return (namer ? namer(id, name) : name) || `#${id}`;
    }).join(tr('، '))));
  }
  if (typeof args.assignee_user_id === 'number') {
    const [u] = await db.select({ name: users.name }).from(users).where(eq(users.id, args.assignee_user_id));
    // ⚠️ پیامِ «بله» در گروه برای همه دیده می‌شود: نامِ واقعیِ مسئول نه، نقش/برچسبِ ماسک‌شده.
    const name = u?.name ?? null;
    lines.push(row(tr('مسئول'), (namer ? namer(args.assignee_user_id, name) : name) || `#${args.assignee_user_id}`));
  }
  const skip = new Set(['project_id', 'task_id', 'recipient_user_ids', 'assignee_user_id']);
  for (const [k, v] of Object.entries(args)) {
    if (skip.has(k) || v === '' || v === null || v === undefined || v === 0) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    const label = ARG_LABELS[k] ? tr(ARG_LABELS[k]!) : k;
    // ثانیهٔ ویدیو ← «۱:۲۴»، نه «84».
    const value = k.endsWith('_seconds') && typeof v === 'number' ? clock(v) : String(typeof v === 'object' ? JSON.stringify(v) : v);
    lines.push(row(label, (fullText && k === 'text') || PUBLISHED_KEYS.has(k) ? wrapLongLines(value) : clip(value, 300)));
  }
  return lines;
}

/**
 * چند کار در یک تأیید (۲.۳۴.۰): هر کار با شماره و **همهٔ** آرگومان‌هایش؛ پروژهٔ مشترک
 * یک بار بالای فهرست.
 * ⚠️ ۳.۲۷.۰ (ممیزیِ ربات): پیش از این فقط عنوانِ هر کار می‌آمد و توضیح، مسئول، مهلت و
 * پیوست‌ها دیده نمی‌شد — «بله» چیزی را تأیید می‌کرد که کاربر ندیده بود.
 */
async function describeBatch(who: Who, items: ReadonlyArray<{ tool: string; args: Record<string, unknown> }>, scope?: GroupScope): Promise<string[]> {
  const namer = scope ? await groupNamer(scope.projectId, who.tr, who.locale) : undefined;
  if (items.length === 1) {
    const [only] = items;
    return [`🛠 ${esc(who.tr(WRITE_TITLES[only!.tool] ?? only!.tool))}`, ...(await describeArgs(who.actor, who.tr, only!.args, FULL_TEXT_TOOLS.has(only!.tool), namer))];
  }
  const lines: string[] = [];
  const pid = items[0]!.args.project_id;
  if (typeof pid === 'number' && items.every((i) => i.args.project_id === pid)) {
    lines.push(`• ${esc(who.tr('پروژه'))}: <b>${esc(await projectTitle(who.actor, pid))}</b>`);
  }
  const shared = typeof pid === 'number' && items.every((i) => i.args.project_id === pid);
  for (const [i, item] of items.entries()) {
    if (i > 0) lines.push('');
    lines.push(`<b>${i + 1}.</b> ${esc(who.tr(WRITE_TITLES[item.tool] ?? item.tool))}`);
    const args = shared ? Object.fromEntries(Object.entries(item.args).filter(([k]) => k !== 'project_id')) : item.args;
    lines.push(...(await describeArgs(who.actor, who.tr, args, FULL_TEXT_TOOLS.has(item.tool), namer)));
  }
  return lines;
}

const LANGUAGE_EN: Record<Locale, string> = {
  fa: 'Persian', en: 'English', ar: 'Arabic', ckb: 'Central Kurdish (Sorani)', de: 'German',
  es: 'Spanish', fr: 'French', pt: 'Portuguese', tr: 'Turkish',
};

interface AiOpts {
  /** گروهِ پروژه (۲.۳۴.۰) — جواب زیرِ پیامِ پرسش و بی منوی شخصی. */
  scope?: GroupScope;
  replyTo?: number;
  media?: MediaItem[];
}

async function deliver(chatId: number, who: Who, result: AgentResult, opts: AiOpts = {}) {
  const { replyTo } = opts;
  // ⚠️ منوی شخصی (تسک‌ها، ساعت، …) در گروه نه.
  const menu = async () => (opts.scope ? undefined : await menuFor(who));
  // مدلِ وصل‌شده تصویر نمی‌بیند — کاربر بداند جواب فقط از صدا/متن است.
  const blind = 'noVision' in result && result.noVision
    ? `${NL}${NL}${hint(`🙈 ${who.tr('مدلِ هوشِ مصنوعیِ شما تصویر نمی‌بیند؛ فقط صدا و متن دیده شد. برای دیدنِ تصویر Gemini (رایگان) یا ChatGPT را وصل کنید.')}`)}`
    : '';
  switch (result.kind) {
    case 'reply':
      // ⚠️ وقتی اولی جواب نداد، کاربر ببیند کدام جایگزین جواب داد.
      // ⚠️ جوابِ خالی ← کاربر پس از «در حالِ نوشتن…» بی‌پاسخ نماند.
      if (!result.text?.trim()) { await send(chatId, `⚠️ ${esc(who.tr('هوشِ مصنوعی جوابی نداد؛ دوباره بپرسید.'))}`, undefined, replyTo); return; }
      // ⚠️ جوابِ مدل Markdown است؛ mdToHtml اول همه چیز را escape می‌کند و بعد فقط
      // پررنگ/کد/فهرست/پیوندِ https را به تگِ تلگرام برمی‌گرداند.
      await send(chatId, `${result.via ? `${mdToHtml(result.text)}${NL}${NL}${hint(`↪️ ${who.tr('با {name}', { name: result.via })}`)}` : mdToHtml(result.text)}${blind}`, undefined, replyTo);
      return;
    case 'confirm': {
      const lines = [
        ...(result.note ? [mdToHtml(result.note), ''] : []),
        // ⚠️ کارِ حساس (پول، حذف، دسترسی، تنظیمات) پیش از پرسش هشدارِ جدا می‌گیرد.
        ...(result.sensitive ? [heading('⚠️', who.tr('کارِ حساس — پیش از «بله» دقیق بخوانید.')), ''] : []),
        heading('❓', result.items.length > 1
          ? who.tr('این {count} کار انجام شود؟', { count: result.items.length })
          : who.tr('این کار انجام شود؟')),
        ...(await describeBatch(who, result.items, opts.scope)),
      ];
      await send(chatId, `${lines.join(NL)}${blind}`, [[
        { text: `✅ ${who.tr('بله')}`, callback_data: `a:y:${result.id}` },
        { text: `✖️ ${who.tr('خیر')}`, callback_data: `a:n:${result.id}` },
      ]], replyTo);
      return;
    }
    case 'choose': {
      // ⚠️ دکمه‌ها همان پروژه‌هایی‌اند که کاربر در برنامه می‌بیند؛ سرور دوباره می‌سنجد.
      const rows: Keyboard = result.options.map((o) => [{ text: o.title.slice(0, 60), callback_data: `p:${result.id}:${o.id}` }]);
      rows.push([{ text: `✖️ ${who.tr('هیچ‌کدام')}`, callback_data: `p:${result.id}:0` }]);
      await send(chatId, heading('📁', result.question || who.tr('کدام پروژه؟')), rows, replyTo);
      return;
    }
    case 'quota':
      await send(chatId, `⏳ ${esc(who.tr('سهمیهٔ هوشِ مصنوعیِ شما فعلاً تمام شده است؛ تا آن موقع از دکمه‌ها استفاده کنید.'))}`, await menu(), replyTo);
      return;
    case 'auth':
      await send(chatId, `🔑 ${esc(who.tr('کلیدِ هوشِ مصنوعیِ شما دیگر کار نمی‌کند؛ در پروفایل دوباره وصلش کنید.'))}`, await menu(), replyTo);
      return;
    case 'busy':
      await send(chatId, `⏳ ${esc(who.tr('پیام‌ها زیاد شد؛ چند دقیقه صبر کنید. تا آن موقع دکمه‌ها کار می‌کنند.'))}`, await menu(), replyTo);
      return;
    default: {
      // ⚠️ متنِ خطای ارائه‌دهنده (۲.۳۲.۰) — مثلاً «این مدل max_tokens را نمی‌پذیرد» یا «مدل پیدا نشد».
      // پیش از این فقط «جواب نداد» می‌آمد و علت حدس‌زدنی بود. کلید هرگز در این متن نیست.
      // ⚠️ ۳.۲۷.۰: فقط در چتِ خصوصی — متنِ خطا نامِ مدل/ارائه‌دهندهٔ شخصی را به همهٔ گروه نشان می‌داد.
      const detail = result.kind === 'error' && result.detail && !opts.scope ? `
<code>${esc(result.detail)}</code>` : '';
      await send(chatId, `⚠️ ${esc(who.tr('هوشِ مصنوعی جواب نداد؛ کمی بعد دوباره امتحان کنید یا از دکمه‌ها استفاده کنید.'))}${detail}`, await menu(), replyTo);
    }
  }
}

async function askAi(chatId: number, who: Who, input: string | ContentPart[], opts: AiOpts = {}): Promise<boolean> {
  const secrets = (await loadAiSecrets(who.actor.id)).filter((x) => x.model);
  if (secrets.length === 0) return false;
  await api('sendChatAction', { chat_id: chatId, action: 'typing' });
  const result = await askAgent({
    actor: who.actor, userName: who.name, secrets, sensitive: who.aiSensitive, scope: opts.scope,
    // نامِ انگلیسی کنارِ نامِ بومی (۲.۳۷.۱) — مدلِ ضعیف با «فارسی» ِ تنها کلمهٔ چینی وسطِ جواب گذاشت.
    language: `${LANGUAGE_EN[who.locale]} (${LOCALE_NAMES[who.locale]})`, today: todayIn(who.tz), timezone: who.tz,
  }, input, Date.now(), opts.media ?? []);
  await deliver(chatId, who, result, opts);
  return true;
}

/* ---------------- عکس و ویدیو برای دستیار (۲.۳۴.۰) ---------------- */

/**
 * سهمیهٔ پیامِ کاربر پر است ← همان پیامِ «صبر کنید»، **پیش از** دانلود و پردازشِ رسانه (۳.۲۷.۰).
 * `true` یعنی کار همین‌جا تمام است.
 */
async function rateFull(chatId: number, who: Who, opts: AiOpts): Promise<boolean> {
  if (!aiRateFull(who.actor.id)) return false;
  await send(chatId, `⏳ ${esc(who.tr('پیام‌ها زیاد شد؛ چند دقیقه صبر کنید. تا آن موقع دکمه‌ها کار می‌کنند.'))}`, opts.scope ? undefined : await menuFor(who), opts.replyTo);
  return true;
}

/** «به دستیار وصل نیستید» — در خصوصی با منو، در گروه بی آن. */
async function sendNoAi(chatId: number, who: Who, opts: AiOpts) {
  const off = !(await getSystemConfig()).aiBotEnabled;
  await send(chatId, off
    ? `🤖 ${esc(who.tr('دستیارِ هوشِ مصنوعیِ ربات را مدیر خاموش کرده است؛ دکمه‌ها و دستورها همچنان کار می‌کنند.'))}`
    : `🤖 ${esc(who.tr('برای این کار، در پروفایل ← «دستیارِ هوشِ مصنوعی» یک ارائه‌دهنده وصل کنید.'))}`,
    opts.scope ? undefined : await menuFor(who), opts.replyTo);
}

/**
 * عکس ← دستیار. ⚠️ عکس فقط در حافظهٔ گفت‌وگوست؛ اگر کاربر پیوستش را به تسک
 * تأیید کند (`attach`) همان‌جا ذخیره می‌شود، وگرنه با پایانِ حافظه از بین می‌رود.
 */
async function onImage(
  chatId: number, who: Who, image: { file: TgFile; name: string; mime: string; messageId: number }, instruction: string, opts: AiOpts = {},
) {
  if (!(await hasAi(who))) return sendNoAi(chatId, who, opts);
  if (await rateFull(chatId, who, opts)) return;
  await api('sendChatAction', { chat_id: chatId, action: 'typing' });
  const raw = await downloadTelegramFile(image.file.file_id);
  if (!raw) {
    await send(chatId, `⚠️ ${esc(who.tr('فایل از تلگرام گرفته نشد؛ دوباره بفرستید.'))}`, undefined, opts.replyTo);
    return;
  }
  // ⚠️ EXIF (موقعیتِ GPS، مدلِ گوشی) پیش از رفتن به ارائه‌دهندهٔ هوشِ مصنوعی و پیش از
  // پیوست پاک می‌شود (۳.۲۷.۰، ممیزیِ ربات) — عکسی که «سند» فرستاده شود فشرده نشده و EXIF دارد.
  const bytes = await stripMetadata(raw, image.mime);
  const id = `photo-${image.messageId}`;
  const dataUrl = `data:${image.mime};base64,${Buffer.from(bytes).toString('base64')}`;
  await askAi(chatId, who, imageMessage(instruction, dataUrl, id), {
    ...opts, media: [{ id, name: image.name, mime: image.mime, bytes }],
  });
}

type VideoSource = { kind: 'telegram'; file: TgVideo } | { kind: 'loom'; id: string; url: string };

/**
 * ویدیو ← دستیار: صدا با زمان به متن، و هر چند ثانیه یک عکس از صحنه؛ هر دو با
 * زمانِ هرکدام به مدل می‌رود. ⚠️ فایل و صدا و عکس‌ها فقط در حافظه/پوشهٔ موقت‌اند؛
 * فقط عکسی می‌ماند که به موردِ بازبینیِ تأییدشده پیوست شود.
 */
async function onVideo(chatId: number, who: Who, src: VideoSource, instruction: string, opts: AiOpts = {}) {
  const secrets = (await loadAiSecrets(who.actor.id)).filter((x) => x.model);
  if (secrets.length === 0) return sendNoAi(chatId, who, opts);
  if (src.kind === 'telegram' && (src.file.file_size ?? 0) > MAX_FILE_BYTES) {
    await send(chatId, `⚠️ ${esc(who.tr('ویدیو بزرگ‌تر از ۲۰ مگابایت است (سقفِ تلگرام برای ربات)؛ لینکِ Loom یا نسخهٔ کوتاه‌ترش را بفرستید.'))}`, undefined, opts.replyTo);
    return;
  }
  if (await rateFull(chatId, who, opts)) return;
  const sys = await getSystemConfig();
  const limits = { maxSeconds: sys.aiMediaMinutes * 60, maxFrames: sys.aiVideoFrames };
  const status = await sendStatus(chatId, `🎬 ${esc(who.tr('در حالِ دیدنِ ویدیو… ممکن است یکی‌دو دقیقه طول بکشد.'))}`, opts.replyTo);
  const say = (text: string) => (status ? edit(chatId, status, text) : send(chatId, text, undefined, opts.replyTo));
  await api('sendChatAction', { chat_id: chatId, action: 'typing' });
  // ⚠️ صفِ ویدیو (۳.۲۷.۰): هم‌زمان دو کار روی سرور و از هر کاربر یکی.
  const slot = await withVideoSlot(who.actor.id, () => watchVideo(who, src, limits, say),
    () => say(`⏳ ${esc(who.tr('ویدیوهای دیگری در حالِ پردازش‌اند؛ این یکی در صف است و پس از آنها دیده می‌شود.'))}`));
  if (!slot.ok) {
    await say(`⏳ ${esc(who.tr('ویدیوی قبلی‌تان هنوز در حالِ پردازش است؛ پس از تمام شدنش این را بفرستید.'))}`);
    return;
  }
  if (!slot.value) return;
  const { title, url, extracted, raw } = slot.value;
  let { duration } = slot.value;

  if (extracted?.duration) duration = extracted.duration;

  // صدا ← متنِ زمان‌دار، با اولین اتصالی که صدا می‌فهمد.
  let segments: Segment[] = [];
  const notes: string[] = [];
  const audio = extracted?.audio ? { blob: extracted.audio, name: 'audio.mp3' } : raw;
  if (audio) {
    const ear = (await loadAiSecrets(who.actor.id)).find((x) => transcriptionModel(x.provider));
    if (!ear) {
      notes.push(who.tr('صدای ویدیو فهمیده نشد؛ برای صدا Groq (رایگان) یا OpenAI را هم وصل کنید.'));
    } else {
      const out = await transcribe(ear, audio.blob, audio.name, { timed: true });
      if (out.ok) segments = out.segments.length > 0 ? out.segments : out.text ? [{ start: 0, end: duration, text: out.text }] : [];
      else notes.push(who.tr('صدای ویدیو به متن تبدیل نشد.'));
    }
  }
  const frames = extracted?.frames ?? [];
  if (segments.length === 0 && frames.length === 0) {
    await say([`⚠️ ${esc(who.tr('از این ویدیو چیزی فهمیده نشد — نه صدا، نه تصویر.'))}`, ...notes.map((n) => hint(n))].join(NL));
    return;
  }
  if (extracted?.truncated) notes.push(who.tr('ویدیو بیش از {minutes} دقیقه است؛ فقط {minutes} دقیقهٔ اول دیده شد.', { minutes: sys.aiMediaMinutes }));
  await say([
    `🎬 <b>${esc(who.tr('ویدیو دیده شد'))}</b>${title ? ` — ${esc(clip(title, 80))}` : ''}`,
    `⏱ ${clock(duration)} · 🖼 ${frames.length} · 🎤 ${segments.length > 0 ? '✓' : '—'}`,
    ...notes.map((n) => hint(n)),
  ].join(NL));

  const media: MediaItem[] = frames.map((f) => ({
    id: `frame@${Math.round(f.t)}`, name: `frame-${clock(f.t).replace(/:/g, '-')}.jpg`, mime: 'image/jpeg', bytes: new Uint8Array(f.jpeg), t: f.t,
  }));
  const content = videoMessage({
    instruction, title, url, duration, truncated: extracted?.truncated, limitSeconds: limits.maxSeconds, segments,
    frames: frames.map((f) => ({ t: f.t, dataUrl: `data:image/jpeg;base64,${f.jpeg.toString('base64')}` })),
  });
  await askAi(chatId, who, content, { ...opts, media });
}

/**
 * دانلود و ffmpeg ِ یک ویدیو — همان بخشی که در صف اجرا می‌شود (۳.۲۷.۰). `null` یعنی
 * خطا به کاربر گفته شد.
 */
async function watchVideo(
  who: Who, src: VideoSource, limits: { maxSeconds: number; maxFrames: number }, say: (text: string) => Promise<unknown>,
): Promise<{ title: string; url?: string; duration: number; extracted: ExtractedVideo | null; raw: { blob: Blob; name: string } | null } | null> {
  // بی ffmpeg: خودِ فایل به Whisper می‌رود (فقط صدا).
  let raw: { blob: Blob; name: string } | null = null;
  if (src.kind === 'loom') {
    const loom = await loomVideo(src.id);
    if (!loom) {
      await say(`⚠️ ${esc(who.tr('این ویدیوی Loom خوانده نشد. اگر خصوصی است، دسترسی‌اش را «هر کس با لینک» کنید یا خودِ فایل را بفرستید.'))}`);
      return null;
    }
    const extracted = await extractVideo(loom.mediaUrl, limits);
    if (!extracted) {
      const blob = await downloadSmall(loom.mediaUrl, MAX_MEDIA_AUDIO_BYTES);
      if (blob) raw = { blob, name: 'video.mp4' };
    }
    return { title: loom.title, url: src.url, duration: loom.duration, extracted, raw };
  }
  const bytes = await downloadTelegramFile(src.file.file_id);
  if (!bytes) {
    await say(`⚠️ ${esc(who.tr('ویدیو از تلگرام گرفته نشد؛ دوباره بفرستید.'))}`);
    return null;
  }
  const ext = (src.file.mime_type ?? 'video/mp4').split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'mp4';
  const extracted = await extractVideoBytes(bytes, ext, limits);
  if (!extracted && bytes.length <= MAX_MEDIA_AUDIO_BYTES) raw = { blob: new Blob([new Uint8Array(bytes)], { type: src.file.mime_type ?? 'video/mp4' }), name: `video.${ext}` };
  return { title: src.file.file_name ?? '', duration: src.file.duration ?? 0, extracted, raw };
}

/** رسانهٔ یک پیام برای دستیار: ویدیو، عکس، صدا یا لینکِ Loom. */
function mediaOf(msg: TgMessage):
  | { kind: 'video'; file: TgVideo }
  | { kind: 'image'; file: TgFile; name: string; mime: string; messageId: number }
  | { kind: 'voice'; voice: TgVoice }
  | { kind: 'loom'; id: string; url: string }
  | null {
  const doc = msg.document;
  const video = msg.video ?? msg.video_note ?? (doc?.mime_type?.startsWith('video/') ? doc : undefined);
  if (video) return { kind: 'video', file: video };
  const photo = msg.photo?.at(-1);
  if (photo) return { kind: 'image', file: photo, name: `photo-${msg.message_id}.jpg`, mime: 'image/jpeg', messageId: msg.message_id };
  if (doc?.mime_type && VISION_MIME.test(doc.mime_type)) {
    return { kind: 'image', file: doc, name: doc.file_name || `image-${msg.message_id}`, mime: doc.mime_type, messageId: msg.message_id };
  }
  const voice = msg.voice ?? msg.audio;
  if (voice) return { kind: 'voice', voice };
  const loom = parseLoomUrl(`${msg.text ?? ''} ${msg.caption ?? ''}`);
  return loom ? { kind: 'loom', ...loom } : null;
}

/* ---------------- گروهِ پروژه (۲.۳۴.۰) ---------------- */

/** گروهِ وصل‌شده ← پروژه‌اش؛ گروهِ ناشناس ← null. */
async function groupScope(chatId: number): Promise<GroupScope | null> {
  const [row] = await db.select({ id: projects.id, title: projects.title }).from(projects)
    .where(eq(projects.telegramGroupId, String(chatId)));
  return row ? { chatId, projectId: row.id, projectTitle: row.title } : null;
}

/**
 * پیام در گروهِ پروژه. ربات فقط وقتی جواب می‌دهد که صدایش بزنند: `/ask …`، منشنِ
 * `@ربات` یا پاسخ به پیامِ خودِ ربات. ⚠️ پرسنده باید تلگرامش را در برنامه وصل کرده
 * و عضوِ تیمِ همین پروژه باشد — کارفرما و ناشناس جوابِ کوتاه می‌گیرند. هزینه با
 * کلیدِ هوشِ مصنوعیِ خودِ پرسنده است.
 * ⚠️ تلگرام در حالتِ privacy فقط دستورها و پاسخ به ربات را می‌فرستد؛ منشنِ ساده
 * وقتی می‌رسد که ربات مدیرِ گروه باشد.
 */
/** همان نفر، با متنِ ربات به زبانِ گروه (۲.۴۰.۰) — نه زبانِ پنلِ خودش؛ گروه یک زبان دارد. */
async function inGroup(who: Who): Promise<Who> {
  const locale = await groupLocale();
  return { ...who, locale, tr: await translatorFor(locale) };
}

async function onGroupMessage(msg: TgMessage) {
  const chatId = msg.chat.id;
  const raw = (msg.text ?? msg.caption ?? '').trim();
  const bot = (await telegramCredentials()).username.toLowerCase();
  const [first = '', ...rest] = raw.split(/\s+/);
  const command = first.toLowerCase();
  const isCommand = /^\/(ask|ai)(@[\w]+)?$/.test(command) && (!command.includes('@') || command.endsWith(`@${bot}`));
  const mentionRe = bot ? new RegExp(`@${bot}\\b`, 'gi') : null;
  const mentioned = mentionRe ? mentionRe.test(raw) : false;
  const replyToBot = msg.reply_to_message?.from?.is_bot === true && (msg.reply_to_message.from.username ?? '').toLowerCase() === bot;
  // ۲.۴۱.۰: دستورهای «/» ِ گروه قطعی‌اند، نه هوشِ مصنوعی — پیش از این «/menu@ربات» منشن
  // حساب می‌شد و مدل «نمی‌توانم» جواب می‌داد. دستورِ رباتِ دیگری هم نادیده.
  const slash = /^\/([a-z_]+)(?:@(\w+))?$/i.exec(first);
  if (slash?.[2] && slash[2].toLowerCase() !== bot) return;
  if (slash && !['ask', 'ai'].includes(slash[1]!.toLowerCase())) return await groupCommand(msg, slash[1]!.toLowerCase(), bot);
  if (!isCommand && !mentioned && !replyToBot) return;
  const from = msg.from;
  if (!from || from.is_bot) return;
  const scope = await groupScope(chatId);
  if (!scope) return;
  const replyTo = msg.message_id;

  const person = await whoIs(from.id);
  if (!person) {
    const tr = await translatorFor(await groupLocale());
    await send(chatId, `⚠️ ${esc(tr('اول تلگرامِ خودتان را در برنامه وصل کنید (پروفایل ← «اعلان‌ها و تلگرام»)؛ بعد اینجا جواب می‌دهم.'))}`, undefined, replyTo);
    return;
  }
  // متن‌ها و جوابِ دستیار در گروه به زبانِ گروه (۲.۴۰.۰)؛ دسترسی همان پرسنده.
  const who = await inGroup(person);
  // ⚠️ فقط اعضای تیمِ همین پروژه؛ کارفرما نه — ابزارها به نامِ پرسنده کار می‌کنند.
  if (!(await canViewProject(who.actor, scope.projectId)) || await isClientOnly(who.actor, scope.projectId)) {
    await send(chatId, `⚠️ ${esc(who.tr('دستیارِ این گروه فقط برای اعضای تیمِ همین پروژه است.'))}`, undefined, replyTo);
    return;
  }
  const opts: AiOpts = { scope, replyTo };
  const text = (isCommand ? rest.join(' ') : raw).replace(mentionRe ?? /$^/, '').trim();
  try {
    // رسانه در خودِ پیام، وگرنه در پیامی که به آن پاسخ داده (نه پیامِ خودِ ربات).
    const own = mediaOf(msg);
    const media = own ?? (msg.reply_to_message && !replyToBot ? mediaOf(msg.reply_to_message) : null);
    /**
     * ⚠️ رسانهٔ کسِ دیگر (۳.۲۷.۰، ممیزیِ ربات): به ارائه‌دهندهٔ هوشِ مصنوعیِ **پرسنده** می‌رود،
     * نه صاحبِ رسانه. گروه بداند — صاحبِ ویدیو/ویس/عکس بی‌خبر نماند که محتوایش بیرون رفت.
     */
    const author = msg.reply_to_message?.from?.id;
    if (media && !own && author && author !== msg.from?.id && await hasAi(who)) {
      await send(chatId, hint(`🔒 ${who.tr('این رسانه برای پردازش به سرویسِ هوشِ مصنوعی‌ای فرستاده می‌شود که پرسنده در پروفایلش وصل کرده است.')}`), undefined, msg.reply_to_message!.message_id);
    }
    if (media?.kind === 'video') return await onVideo(chatId, who, { kind: 'telegram', file: media.file }, text, opts);
    if (media?.kind === 'image') return await onImage(chatId, who, media, text, opts);
    if (media?.kind === 'loom') return await onVideo(chatId, who, media, withoutLoomUrl(text), opts);
    // ویسِ خودش = درخواست؛ ویسِ دیگری که به آن پاسخ داده = داده، درخواست همین متن.
    if (media?.kind === 'voice') return await onVoice(chatId, who, media.voice, opts, own ? undefined : { instruction: text });
    if (!text) {
      await send(chatId, hint(who.tr('بعد از /ask یا نامِ ربات، درخواست‌تان را بنویسید.')), undefined, replyTo);
      return;
    }
    if (!(await askAi(chatId, who, text, opts))) await sendNoAi(chatId, who, opts);
  } catch (error) {
    await send(chatId, explainError(who.tr, error), undefined, replyTo);
  }
}

/**
 * پیامِ صوتی (۲.۱۱.۰): فایل از تلگرام ← متن با همان کلیدِ هوشِ مصنوعیِ کاربر ←
 * همان مسیرِ متنِ آزاد. ⚠️ ویسِ بلند یا بزرگ رد می‌شود؛ فایل فقط در حافظه است و
 * جایی ذخیره نمی‌شود.
 */
/**
 * `quoted`: ویسِ کسِ دیگری که کاربر به آن پاسخ داده (۲.۳۴.۱) — متنش **داده** است و
 * درخواست همان متنِ پاسخِ کاربر («از این تسک دربیار»). پیش از این خودِ ویس
 * درخواستِ پرسنده حساب می‌شد و نوشتهٔ او نادیده می‌ماند. سقفِ هر دو در تنظیماتِ سامانه است (۲.۳۵.۰).
 */
async function onVoice(chatId: number, who: Who, voice: TgVoice, opts: AiOpts = {}, quoted?: { instruction: string }) {
  // سقف‌ها از تنظیماتِ سامانه (۲.۳۵.۰)؛ حجم همیشه تا سقفِ دانلودِ تلگرام.
  const sys = await getSystemConfig();
  const menu = async () => (opts.scope ? undefined : await menuFor(who));
  const all = await loadAiSecrets(who.actor.id);
  // اولین اتصالی که صدا می‌فهمد — DeepSeek برای متن و Groq برای ویس کنارِ هم کار می‌کنند.
  const secret = all.find((x) => transcriptionModel(x.provider)) ?? all[0];
  if (!secret && !sys.aiBotEnabled) return sendNoAi(chatId, who, opts);
  if (!secret) {
    await send(chatId, `🎤 ${esc(who.tr('برای فهمیدنِ پیامِ صوتی، اول یک هوشِ مصنوعی وصل کنید (Groq رایگان است). تا آن موقع بنویسید یا از دکمه‌ها استفاده کنید.'))}`, await menu(), opts.replyTo);
    return;
  }
  if (!transcriptionModel(secret.provider)) {
    await send(chatId, `🎤 ${esc(who.tr('هوشِ مصنوعیِ فعلیِ شما ({name}) صدا را به متن تبدیل نمی‌کند؛ برای ویس Groq (رایگان) یا OpenAI را وصل کنید. تا آن موقع بنویسید.', { name: PROVIDERS[secret.provider]?.label ?? secret.provider }))}`, await menu(), opts.replyTo);
    return;
  }
  const minutes = quoted ? sys.aiMediaMinutes : sys.aiVoiceMinutes;
  const maxBytes = Math.min(MAX_FILE_BYTES, MAX_MEDIA_AUDIO_BYTES);
  if ((voice.duration ?? 0) > minutes * 60 || (voice.file_size ?? 0) > maxBytes) {
    await send(chatId, `⚠️ ${esc(who.tr('پیامِ صوتی بیش از {minutes} دقیقه است؛ کوتاه‌ترش را بفرستید.', { minutes }))}`, undefined, opts.replyTo);
    return;
  }
  if (await rateFull(chatId, who, opts)) return;
  await api('sendChatAction', { chat_id: chatId, action: 'typing' });
  const audio = await downloadVoice(voice.file_id, maxBytes);
  if (!audio) {
    await send(chatId, `⚠️ ${esc(who.tr('فایلِ صوتی از تلگرام گرفته نشد؛ دوباره بفرستید.'))}`, undefined, opts.replyTo);
    return;
  }
  const out = await transcribe(secret, audio, 'voice.ogg');
  if (!out.ok) {
    await send(chatId, `⚠️ ${esc(out.reason === 'quota'
      ? who.tr('سهمیهٔ هوشِ مصنوعیِ شما فعلاً تمام شده است؛ تا آن موقع از دکمه‌ها استفاده کنید.')
      : out.reason === 'auth'
        ? who.tr('کلیدِ هوشِ مصنوعیِ شما دیگر کار نمی‌کند؛ در پروفایل دوباره وصلش کنید.')
        : who.tr('صدا به متن تبدیل نشد؛ لطفاً بنویسید.'))}`, await menu(), opts.replyTo);
    return;
  }
  // کاربر ببیند ربات چه شنیده — اگر اشتباه فهمید، همین‌جا معلوم است.
  await send(chatId, `🎤 <i>«${esc(clip(out.text, 1000))}»</i>`, undefined, opts.replyTo);
  await askAi(chatId, who, quoted ? quotedVoiceMessage(quoted.instruction, out.text) : out.text, opts);
}

/** دانلودِ فایلِ صوتی از تلگرام — فقط در حافظه. */
async function downloadVoice(fileId: string, maxBytes: number): Promise<Blob | null> {
  const info = await api('getFile', { file_id: fileId }) as { ok?: boolean; result?: { file_path?: string; file_size?: number } } | null;
  const path = info?.result?.file_path;
  if (!info?.ok || !path || (info.result?.file_size ?? 0) > maxBytes) return null;
  const { token } = await telegramCredentials();
  if (!token) return null;
  const res = await fetch(`https://api.telegram.org/file/bot${token}/${path}`, { signal: AbortSignal.timeout(30_000) }).catch(() => null);
  if (!res?.ok) return null;
  const blob = await res.blob();
  return blob.size > 0 && blob.size <= maxBytes ? blob : null;
}

/* ---------------- پیام ---------------- */

/**
 * «به حسابی وصل نیستید» — یک متن برای همهٔ راه‌ها (متن، عکس، ویس، دکمه).
 * ⚠️ پیش از این عکس/ویس/دکمه از چتِ ناشناس بی‌جواب می‌ماند.
 */
async function sendNotLinked(chatId: number) {
  const tr = await translatorFor((await systemLocale()).locale);
  await send(chatId, `⚠️ ${esc(tr('این چت به حسابِ فعالی وصل نیست. در برنامه به پروفایل ← «اعلان‌ها و تلگرام» بروید و «اتصال به تلگرام» را بزنید.'))}`);
}

async function onMessage(msg: TgMessage) {
  // گروه: «/start <token>» ِ وصل‌کردنِ گروهِ پروژه (۲.۱۴.۰)، یا صدازدنِ دستیار (۲.۳۴.۰).
  if (msg.chat.type === 'group' || msg.chat.type === 'supergroup') {
    // گروهِ عادی سوپرگروه شد (مثلاً با مدیر شدنِ ربات) — پروژه دنبالِ شناسهٔ تازه برود.
    if (msg.migrate_to_chat_id) {
      const projectId = await migrateGroup(msg.chat.id, msg.migrate_to_chat_id);
      if (projectId) await announceSetup(msg.migrate_to_chat_id, projectId);
      return;
    }
    const [c, token] = (msg.text ?? '').trim().split(/\s+/);
    if ((c ?? '').toLowerCase().replace(/@.*$/, '') === '/start' && token) {
      // ⚠️ ۳.۲۷.۰: فرستنده هم سنجیده می‌شود — فقط مدیرِ همان پروژه.
      const linked = await linkProjectGroup(token, msg.chat.id, msg.from?.id);
      const tr = await translatorFor(await groupLocale());
      await send(msg.chat.id, linked.ok
        ? [
          `✅ ${esc(tr('این گروه به پروژهٔ «{project}» وصل شد؛ کامنت‌ها و تسک‌های تازه و انجام‌شده اینجا هم می‌آیند.', { project: linked.title }))}`,
          '',
          `🤖 ${esc(tr('برای پرسیدن از دستیار: «/ask» و بعد درخواست، یا پاسخ به پیامِ ربات. ویدیو، لینکِ Loom، عکس و ویس هم می‌فهمد. برای منشنِ ساده با @ربات را مدیرِ گروه کنید.'))}`,
          '',
          `🔒 ${esc(tr('ربات کسانی را که از قبل در گروه بوده‌اند نمی‌شناسد؛ مطمئن شوید فقط اعضای تیمِ پروژه در گروه‌اند. از این به بعد هر کسِ بیرون از تیم که وارد شود، بیرون می‌رود.'))}`,
        ].join(NL)
        : linked.reason === 'forbidden'
          ? `⚠️ ${esc(tr('فقط مدیرِ همین پروژه، با تلگرامی که در برنامه وصل کرده، می‌تواند گروه را وصل کند.'))}`
          : linked.reason === 'taken'
            ? `⚠️ ${esc(tr('این گروه به پروژهٔ دیگری وصل است. برای هر پروژه یک گروهِ جدا بسازید.'))}`
            // ⚠️ لینکِ گروه از صفحهٔ پروژه می‌آید، نه از پروفایل.
            : `⚠️ ${esc(tr('این لینک معتبر نیست، منقضی شده (نیم ساعت عمر دارد) یا قبلاً استفاده شده؛ از تبِ «مدیریت» ِ پروژه دوباره «افزودنِ ربات به گروه» را بزنید.'))}`);
      // ۲.۳۶.۰: لینکِ عضویت و دعوتِ تیم — اگر ربات مدیر است.
      const project = linked.ok ? await projectOfGroup(msg.chat.id) : null;
      if (project) await announceSetup(msg.chat.id, project.id);
      return;
    }
    await onGroupMessage(msg);
    return;
  }
  if (msg.chat.type && msg.chat.type !== 'private') return;
  const chatId = msg.chat.id;
  const text = (msg.text ?? '').trim();
  // 🎬 ویدیو (۲.۳۴.۰) — کپشن همان دستور است.
  const video = msg.video ?? msg.video_note ?? (msg.document?.mime_type?.startsWith('video/') ? msg.document : undefined);
  if (video) {
    const who = await whoIs(chatId);
    if (who) await onVideo(chatId, who, { kind: 'telegram', file: video }, (msg.caption ?? '').trim());
    else await sendNotLinked(chatId);
    return;
  }
  if (!text && (msg.photo || msg.document)) {
    const who = await whoIs(chatId);
    if (who) await onFile(chatId, who, msg);
    else await sendNotLinked(chatId);
    return;
  }
  if (!text) {
    // ⚠️ پیامِ صوتی هنوز فهمیده نمی‌شود (۲.۱۰.۰)؛ بی‌جواب ماندنش گیج‌کننده بود.
    const voice = msg.voice ?? msg.audio;
    if (voice) {
      const who = await whoIs(msg.chat.id);
      if (who) await onVoice(msg.chat.id, who, voice);
      else await sendNotLinked(chatId);
    }
    return;
  }
  const [command, ...rest] = text.split(/\s+/);
  const cmd = (command ?? '').toLowerCase().replace(/@.*$/, '');

  // اتصال از لینکِ پروفایل: «/start <token>».
  // ⚠️ ۳.۲۷.۰: اول می‌پرسد «به حسابِ X وصل شود؟» — لینکِ اتصالِ کسِ دیگر با یک «Start»
  // تلگرامِ شما را به حسابِ او نمی‌بندد. وصل شدنِ واقعی با دکمهٔ «lk:» در `onCallback`.
  if (cmd === '/start' && rest[0]) {
    const sys = await systemLocale();
    const tr = await translatorFor(sys.locale);
    const owner = await peekTelegramLink(rest[0]);
    if (!owner) {
      await send(chatId, `⚠️ ${esc(tr('این لینک معتبر نیست یا قبلاً استفاده شده؛ از پروفایل دوباره «اتصال» را بزنید.'))}`);
      return;
    }
    await send(chatId, [
      `🔗 ${bold(tr('این تلگرام به این حساب در Kabarza وصل شود؟'))}`,
      `👤 ${esc(owner.name)}${owner.email ? ` · <code>${esc(owner.email)}</code>` : ''}`,
      '',
      esc(tr('اگر این حسابِ خودتان نیست، «نه» را بزنید؛ کسی ممکن است لینکِ اتصالِ خودش را برایتان فرستاده باشد.')),
    ].join(NL), [[
      { text: `✅ ${tr('بله، وصل کن')}`, callback_data: `lk:${rest[0]}` },
      { text: `✖️ ${tr('نه')}`, callback_data: 'lkx' },
    ]]);
    return;
  }

  const who = await whoIs(chatId);
  if (!who) {
    await sendNotLinked(chatId);
    return;
  }

  try {
    // ↩️ پاسخِ در انتظار: متنِ بعدی (نه دستور) همان پاسخ است.
    const pendingReply = pendingReplies.get(chatId);
    // ⚠️ دکمهٔ میان‌برِ پایین پاسخ نیست: پیش از این «📋 تسک‌های من» به‌عنوانِ
    // پاسخ (شاید به کارفرما) فرستاده می‌شد. میان‌بر پاسخِ در انتظار را لغو می‌کند.
    const isShortcut = (Object.values(shortcuts(who)) as string[]).includes(text);
    if (pendingReply) {
      pendingReplies.delete(chatId);
      if (!text.startsWith('/') && !isShortcut && Date.now() - pendingReply.at < 10 * 60_000) {
        if ('thread' in pendingReply.target) await replyInThread(who.actor, pendingReply.target.thread, text);
        else await addComment(who.actor, pendingReply.target.projectId, text, pendingReply.target.commentId);
        await audit(who, 'reply', { target: pendingReply.target });
        await send(chatId, `✅ ${esc(who.tr('پاسخ فرستاده شد.'))}`);
        return;
      }
      if (cmd === '/cancel') { await send(chatId, `✖️ ${esc(who.tr('لغو شد.'))}`); return; }
    }

    // ⌨️ دکمه‌های میان‌برِ پایینِ صفحه — متن‌شان به زبانِ همین کاربر است.
    const k = shortcuts(who);
    // صفحه‌کلیدِ قدیمیِ مالک هنوز «ساعت»/«تایمر» دارد ← صفحه‌کلیدِ تازه جایش می‌نشیند.
    if (who.owner && (text === k.hours || text === k.timer)) return await sendShortcuts(chatId, who);
    if (text === k.tasks) return await showTasks(chatId, who);
    if (text === k.hours) return await showHours(chatId, who);
    // تایمرِ روشن ← همان پیامِ «روشن است · توقف»؛ خاموش ← انتخابِ پروژه.
    if (text === k.timer) return await timerStart(chatId, who);
    if (text === k.meetings) return await showMeetings(chatId, who);
    if (text === k.menu) return await showMenu(chatId, who);
    if (text === k.team && who.manager) return await showTeam(chatId, who);
    if (text === k.company && who.company) return await showCompany(chatId, who);

    // «#325» یا «ALZ-325» (۲.۱۶.۰) ← کارتِ همان تسک.
    const ref = cmd.startsWith('/') ? null : parseTaskRef(text);
    if (ref) return await showTaskRef(chatId, who, ref);

    switch (cmd) {
      case '/start':
        await localizeChatMenu(chatId, who);
        await sendShortcuts(chatId, who);
        return await showMenu(chatId, who);
      case '/keyboard':
        return await sendShortcuts(chatId, who);
      case '/team':
        if (who.manager) return await showTeam(chatId, who);
        break;
      case '/company':
        if (who.company) return await showCompany(chatId, who);
        break;
      case '/cancel':
        pendingFiles.delete(chatId);
        await send(chatId, `✖️ ${esc(who.tr('لغو شد.'))}`);
        return;
      case '/menu':
        return await showMenu(chatId, who);
      case '/help':
        return await showHelp(chatId, who);
      case '/tasks':
        return await showTasks(chatId, who);
      case '/hours':
        return await showHours(chatId, who);
      case '/timer':
        return await timerStart(chatId, who);
      case '/stop':
        return await timerStop(chatId, who);
      case '/log':
        return await pickProject(chatId, who, 'l:j', heading('➕', who.tr('ساعت روی کدام پروژه ثبت شود؟')));
      case '/ai':
        return await showAi(chatId, who);
      case '/settings':
        return await showSettings(chatId, who);
      case '/meetings':
        return await showMeetings(chatId, who);
      case '/new':
        forgetConversation(who.actor.id);
        await send(chatId, `🆕 ${esc(who.tr('گفت‌وگو از نو شروع شد.'))}`);
        return;
    }
    if (cmd.startsWith('/')) return await showMenu(chatId, who);

    // 🎬 لینکِ Loom (۲.۳۴.۰) — بقیهٔ متن همان دستور است.
    const loom = parseLoomUrl(text);
    if (loom) return await onVideo(chatId, who, { kind: 'loom', ...loom }, withoutLoomUrl(text));
    // پاسخ به ویدیو/عکسی که قبلاً فرستاده شده: «این را بازبینی کن».
    const quoted = msg.reply_to_message ? mediaOf(msg.reply_to_message) : null;
    if (quoted?.kind === 'video') return await onVideo(chatId, who, { kind: 'telegram', file: quoted.file }, text);
    if (quoted?.kind === 'image') return await onImage(chatId, who, quoted, text);
    if (quoted?.kind === 'loom') return await onVideo(chatId, who, quoted, text);
    if (quoted?.kind === 'voice') return await onVoice(chatId, who, quoted.voice, {}, { instruction: text });

    if (!(await askAi(chatId, who, text))) {
      await send(chatId, (await getSystemConfig()).aiBotEnabled
        ? `🤖 ${esc(who.tr('برای جوابِ هوشمند به متنِ آزاد، در پروفایل ← «دستیارِ هوشِ مصنوعی» یک ارائه‌دهنده وصل کنید. تا آن موقع:'))}`
        // ۳.۲۷.۰: مالک دستیار را خاموش کرده — «وصل کنید» گمراه‌کننده است.
        : `🤖 ${esc(who.tr('دستیارِ هوشِ مصنوعیِ ربات را مدیر خاموش کرده است؛ دکمه‌ها و دستورها همچنان کار می‌کنند.'))}`, await menuFor(who));
    }
  } catch (error) {
    await send(chatId, explainError(who.tr, error), await menuFor(who));
  }
}

/* ---------------- دستورهای گروه (۲.۴۱.۰) ---------------- */

/** «/tasks»، «/help» و دستورهای شخصی در گروه — بی هوشِ مصنوعی. */
async function groupCommand(msg: TgMessage, name: string, bot: string) {
  const chatId = msg.chat.id;
  const replyTo = msg.message_id;
  const scope = await groupScope(chatId);
  if (!scope) return;
  const tr = await translatorFor(await groupLocale());
  const privateChat: Keyboard | undefined = bot ? [[{ text: `💬 ${tr('چتِ خصوصی با ربات')}`, url: `https://t.me/${bot}` }]] : undefined;

  if (name === 'help' || name === 'start') {
    await send(chatId, tidy([
      heading('ℹ️', tr('ربات در گروهِ پروژه')),
      '',
      `${RLM}/ask — ${esc(tr('پرسش یا درخواست از دستیار؛ پاسخ به پیامِ ربات هم همین کار را می‌کند.'))}`,
      `${RLM}/tasks — ${esc(tr('تسک‌های بازِ این پروژه'))}`,
      '',
      hint(tr('ویدیو، لینکِ Loom، عکس یا ویس را هم با /ask بفرستید یا روی‌شان پاسخ بدهید.')),
      hint(tr('کارهای شخصی (ساعت، تایمر، تنظیماتِ اعلان) در چتِ خصوصی با ربات است.')),
    ]), privateChat, replyTo);
    return;
  }
  if (name === 'tasks') {
    // ⚠️ همان گاردِ دستیار: فقط عضوِ تیمِ همین پروژه که تلگرامش وصل است.
    const person = msg.from ? await whoIs(msg.from.id) : null;
    if (!person || !(await canViewProject(person.actor, scope.projectId)) || await isClientOnly(person.actor, scope.projectId)) {
      await send(chatId, `⚠️ ${esc(tr('این دستور فقط برای اعضای تیمِ همین پروژه است که تلگرامشان را در برنامه وصل کرده‌اند.'))}`, undefined, replyTo);
      return;
    }
    await showGroupTasks(chatId, scope, tr, await groupLocale(), replyTo);
    return;
  }
  await send(chatId, `🔒 ${esc(tr('این دستور فقط در چتِ خصوصی با ربات کار می‌کند.'))}`, privateChat, replyTo);
}

/**
 * تسک‌های بازِ پروژه در گروه — فقط آنچه کارفرما هم در برنامه می‌بیند (نه خصوصی، نه
 * «پنهان از کارفرما») و بی نامِ افراد؛ نزدیک‌ترین مهلت اول.
 */
async function showGroupTasks(chatId: number, scope: GroupScope, tr: Translator, locale: Locale, replyTo: number) {
  const status = tagName(locale);
  const rows = await db.select({ title: tasks.title, dueDate: tasks.dueDate, status }).from(tasks)
    .leftJoin(tags, eq(tags.id, tasks.statusTagId))
    .where(and(
      eq(tasks.projectId, scope.projectId), isNull(tasks.deletedAt), eq(tasks.isPrivate, false), eq(tasks.clientHidden, false),
      sql`not coalesce(${tags.isClosed}, false) and coalesce(${tags.statusGroup}, '') <> 'complete'`,
    ))
    .orderBy(sql`${tasks.dueDate} asc nulls last`, asc(tasks.id))
    .limit(40);
  const today = todayIn((await systemLocale()).tz);
  const shown = rows.slice(0, 15);
  const lines = [
    heading('📋', tr('تسک‌های بازِ «{project}»', { project: scope.projectTitle }), rows.length),
    '',
    ...(shown.length === 0 ? [esc(tr('تسکِ بازی نیست.'))] : shown.map((r) => bulletHtml(`<b>${esc(clip(r.title, 90))}</b>`, esc(r.status ?? ''), dueHtml(r.dueDate, today, tr)))),
    moreHtml(rows.length, shown.length, tr),
  ];
  const button = await openButton(`/projects/${scope.projectId}?tab=tasks`, tr('مشاهده در Kabarza'));
  await send(chatId, tidy(lines), button?.inline_keyboard, replyTo);
}

/* ---------------- تنظیماتِ ربات (۲.۴۱.۰) ---------------- */

async function loadPrefs(userId: number) {
  const [row] = await db.select({ prefs: users.telegramPrefs, briefAt: users.briefAt, muted: users.telegramMuted })
    .from(users).where(eq(users.id, userId));
  return { prefs: normalizePrefs(row?.prefs), briefAt: row?.briefAt ?? '', muted: row?.muted ?? [] };
}

async function savePrefs(who: Who, prefs: TelegramPrefs, change: Record<string, unknown>) {
  await db.update(users).set({ telegramPrefs: prefs as unknown as Record<string, unknown>, updatedAt: new Date() }).where(eq(users.id, who.actor.id));
  await audit(who, 'telegram.prefs', change);
}

/**
 * «⚙️ تنظیماتِ ربات»: هر دسته روشن/خاموش، ساعتِ سکوت، گزارشِ صبح و عصر، زبان —
 * هر دکمه با یک ضربه عوض می‌شود و همین پیام تازه می‌شود.
 */
async function showSettings(chatId: number, who: Who, messageId?: number) {
  const { prefs, briefAt, muted } = await loadPrefs(who.actor.id);
  const briefOn = briefAt !== '' && !muted.includes('brief');
  const off = (k: TgCategory) => prefs.off.includes(k);
  const quiet = prefs.quiet ? `${prefs.quiet.from}–${prefs.quiet.to}` : who.tr('خاموش');
  const lines = [
    heading('⚙️', who.tr('تنظیماتِ ربات')),
    '',
    esc(who.tr('روی هر دکمه بزنید تا عوض شود.')),
    hint(who.tr('دستهٔ خاموش فقط در تلگرام نمی‌آید؛ در برنامه و ایمیل می‌ماند. در ساعتِ سکوت چیزی فرستاده نمی‌شود و پایانش یک خلاصه می‌آید.')),
  ];
  const rows: Keyboard = [];
  for (let i = 0; i < TG_CATEGORIES.length; i += 2) {
    rows.push(TG_CATEGORIES.slice(i, i + 2).map((k) => ({
      text: `${off(k) ? '🔕' : '✅'} ${who.tr(TG_CATEGORY_LABELS[k])}`, callback_data: `s:c:${k}`,
    })));
  }
  rows.push([{ text: `🌙 ${who.tr('ساعتِ سکوت')}: ${quiet}`, callback_data: 's:q' }]);
  rows.push([
    { text: `☀️ ${who.tr('گزارشِ صبح')}: ${briefOn ? briefAt : who.tr('خاموش')}`, callback_data: 's:b' },
    { text: `🌆 ${who.tr('گزارشِ عصر')}: ${prefs.evening || who.tr('خاموش')}`, callback_data: 's:e' },
  ]);
  rows.push([{ text: `🌐 ${who.tr('زبان')}: ${LOCALE_NAMES[who.locale]}`, callback_data: 's:l' }]);
  rows.push(backRow(who.tr));
  await show(chatId, lines.join(NL), rows, messageId);
}

async function onSettingsButton(chatId: number, who: Who, messageId: number, op: string, arg: string) {
  const { prefs, briefAt, muted } = await loadPrefs(who.actor.id);
  if (op === 'c' && (TG_CATEGORIES as readonly string[]).includes(arg)) {
    const k = arg as TgCategory;
    const next = { ...prefs, off: prefs.off.includes(k) ? prefs.off.filter((x) => x !== k) : [...prefs.off, k] };
    await savePrefs(who, next, { category: k, on: !next.off.includes(k) });
  } else if (op === 'q') {
    const quiet = nextChoice(QUIET_PRESETS, prefs.quiet, sameQuiet);
    await savePrefs(who, { ...prefs, quiet }, { quiet });
  } else if (op === 'e') {
    const evening = nextChoice(EVENING_CHOICES as readonly string[], prefs.evening);
    await savePrefs(who, { ...prefs, evening }, { evening });
  } else if (op === 'b') {
    const current = briefAt !== '' && !muted.includes('brief') ? briefAt : '';
    const next = nextChoice(BRIEF_CHOICES as readonly string[], current);
    // «خاموش» = ساعتِ خالی؛ ساعتِ تازه «🔕 نفرست» ِ قبلی را هم برمی‌دارد.
    await db.update(users).set({
      briefAt: next, telegramMuted: muted.filter((m) => m !== 'brief'), updatedAt: new Date(),
    }).where(eq(users.id, who.actor.id));
    await audit(who, 'telegram.prefs', { brief: next });
  } else if (op === 'l') {
    const rows: Keyboard = [];
    for (let i = 0; i < LOCALES.length; i += 3) {
      rows.push(LOCALES.slice(i, i + 3).map((l) => ({ text: `${l === who.locale ? '✅ ' : ''}${LOCALE_NAMES[l]}`, callback_data: `s:L:${l}` })));
    }
    rows.push(backRow(who.tr, 'm:set'));
    await edit(chatId, messageId, heading('🌐', who.tr('زبانِ ربات و برنامه')), rows);
    return;
  } else if (op === 'L' && isLocale(arg)) {
    // همان زبانِ پروفایل — ربات و برنامه یک زبان دارند.
    await db.update(users).set({ locale: arg, updatedAt: new Date() }).where(eq(users.id, who.actor.id));
    await audit(who, 'telegram.prefs', { locale: arg });
    const fresh = await whoById(who.actor.id);
    if (fresh) {
      await localizeChatMenu(chatId, fresh);
      await postHtml('sendMessage', { chat_id: chatId, text: `✅ ${esc(fresh.tr('زبان عوض شد.'))}`, reply_markup: replyKeyboard(fresh) });
      return await showSettings(chatId, fresh, messageId);
    }
  }
  await showSettings(chatId, who, messageId);
}

/* ---------------- گزارشِ عصر و خلاصهٔ پایانِ سکوت (۲.۴۱.۰) ---------------- */

function dayAfter(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * گزارشِ عصر: کارهای انجام‌شدهٔ امروز، ساعتِ ثبت‌شده، ددلاین‌ها و جلسه‌های فردا و
 * دیرکردها. گزارشِ کاملاً خالی فرستاده نمی‌شود (همان قاعدهٔ گزارشِ صبح).
 */
export async function sendEveningReport(userId: number): Promise<boolean> {
  const [row] = await db.select({ chatId: users.telegramChatId }).from(users).where(eq(users.id, userId));
  if (!row?.chatId) return false;
  const who = await whoById(userId);
  if (!who) return false;
  const tz = who.tz || 'UTC';
  const today = todayIn(tz);
  const tomorrow = dayAfter(today);
  const [inbox, meetingsList, doneRaw, logged] = await Promise.all([
    myTasks(who.actor),
    listMeetings(who.actor).then((r) => r.meetings).catch(() => []),
    db.select({ title: tasks.title, projectTitle: projects.title, projectId: tasks.projectId }).from(tasks)
      .innerJoin(tags, eq(tags.id, tasks.statusTagId))
      .leftJoin(projects, eq(projects.id, tasks.projectId))
      .where(and(
        eq(tasks.assignedTo, userId), isNull(tasks.deletedAt),
        sql`(${tags.statusGroup} = 'complete' or ${tags.isClosed})`,
        sql`(${tasks.updatedAt} at time zone ${tz})::date = ${today}::date`,
      )).limit(30),
    who.owner
      ? Promise.resolve([{ minutes: 0 }])
      : db.select({ minutes: sql<number>`coalesce(sum(${timelogs.minutes}), 0)::int` }).from(timelogs)
        .where(and(eq(timelogs.userId, userId), eq(timelogs.logDate, today))),
  ]);
  /**
   * ⚠️ گاردِ دیدن (۳.۲۷.۰، ممیزیِ ربات): پرسشِ «انجام‌شده‌ها» مستقیم از جدول است؛ عضوی که
   * امروز از پروژه‌ای بیرون رفت، عنوانِ تسک‌ها و نامِ آن پروژه را هنوز در گزارش می‌دید.
   */
  const allowed = new Map<number, boolean>();
  for (const id of new Set(doneRaw.map((t) => t.projectId).filter((x): x is number => typeof x === 'number'))) {
    allowed.set(id, await canViewProject(who.actor, id));
  }
  const done = doneRaw.filter((t) => typeof t.projectId === 'number' && allowed.get(t.projectId));
  const minutes = logged[0]?.minutes ?? 0;
  const dayOf = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d);
  const timeOf = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  const dueTomorrow = inbox.active.filter((t) => t.dueDate === tomorrow);
  const meetingsTomorrow = meetingsList.filter((m) => dayOf(new Date(m.meetAt)) === tomorrow);
  const overdue = inbox.active.filter((t) => t.dueDate && t.dueDate < today);
  if (done.length + dueTomorrow.length + meetingsTomorrow.length + overdue.length === 0 && minutes === 0) return false;

  const lines = [`🌆 <b>${esc(who.tr('عصر بخیر {name}!', { name: who.name }))}</b>`];
  const section = <T>(icon: string, title: string, list: T[], max: number, line: (x: T) => string) => {
    if (list.length === 0) return;
    lines.push('', heading(icon, title, list.length), ...list.slice(0, max).map(line), moreHtml(list.length, max, who.tr));
  };
  section('✅', who.tr('کارهای انجام‌شدهٔ امروز'), done, 8, (t) => bulletHtml(esc(clip(t.title, 90)), esc(t.projectTitle ?? '')));
  if (!who.owner) {
    lines.push('', minutes > 0
      ? `⏱ ${esc(who.tr('ساعتِ ثبت‌شدهٔ امروز'))}: <b>${hm(minutes)}</b>`
      : `⏱ ${esc(who.tr('امروز هنوز ساعتی ثبت نکرده‌اید.'))}`);
  }
  section('📌', who.tr('ددلاینِ فردا'), dueTomorrow, 6, (t) => bulletHtml(taskHead(t), esc(t.projectTitle ?? '')));
  section('📅', who.tr('جلسه‌های فردا'), meetingsTomorrow, 5,
    (m) => bulletHtml(`<b>${timeOf(new Date(m.meetAt))}</b>`, esc(m.title), esc(m.projectTitle ?? '')));
  section('⚠️', who.tr('دیرکرد'), overdue, 5, (t) => bulletHtml(taskHead(t), esc(t.projectTitle ?? ''), esc(t.dueDate ?? '')));

  const keyboard: Keyboard = [
    [
      { text: `📋 ${who.tr('تسک‌های من')}`, callback_data: 'm:tasks' },
      ...(who.owner ? [] : [{ text: `➕ ${who.tr('ثبتِ ساعت')}`, callback_data: 'l:p' }]),
    ],
    [{ text: `⚙️ ${who.tr('تنظیماتِ ربات')}`, callback_data: 'm:set' }],
  ];
  await send(Number(row.chatId), tidy(lines), keyboard);
  return true;
}

/**
 * پایانِ ساعتِ سکوت: اعلان‌هایی که در این بازه در برنامه نشستند ولی به تلگرام نرفتند،
 * در یک پیام. دسته‌های خاموش اینجا هم نمی‌آیند.
 */
export async function sendQuietDigest(userId: number, since: Date, off: readonly string[]): Promise<boolean> {
  const [row] = await db.select({ chatId: users.telegramChatId }).from(users).where(eq(users.id, userId));
  if (!row?.chatId) return false;
  const who = await whoById(userId);
  if (!who) return false;
  const rows = await db.select({ type: notifications.type, title: notifications.title }).from(notifications)
    .where(and(eq(notifications.userId, userId), gte(notifications.createdAt, since)))
    .orderBy(desc(notifications.id)).limit(60);
  const list = rows.filter((r) => !off.includes(categoryOf(r.type)));
  if (list.length === 0) return false;
  const open = appButton(who.tr, '/notifications', 'همهٔ اعلان‌ها');
  await send(Number(row.chatId), tidy([
    heading('🌅', who.tr('در ساعتِ سکوت'), list.length),
    '',
    ...list.slice(0, 10).map((r) => bulletHtml(esc(clip(r.title, 120)))),
    moreHtml(list.length, 10, who.tr),
  ]), [[...(open ? [open] : []), { text: `⚙️ ${who.tr('تنظیماتِ ربات')}`, callback_data: 'm:set' }]]);
  return true;
}

/* ---------------- گروهِ پروژه: مدیر شدنِ ربات و دعوتِ اعضا (۲.۳۶.۰) ---------------- */

/** نتیجهٔ راه‌اندازیِ گروه، در خودِ گروه. */
async function announceSetup(chatId: number, projectId: number) {
  const { state, sent } = await setupGroup(projectId);
  const tr = await translatorFor(await groupLocale());
  if (state === 'invited') {
    await send(chatId, `📨 ${esc(tr('لینکِ عضویت برای {n} عضوِ تیمِ پروژه در تلگرام و برنامه فرستاده شد. ربات فقط اعضای تیمِ همین پروژه را می‌پذیرد.', { n: sent }))}`);
  } else if (state === 'need_admin') {
    await send(chatId, `ℹ️ ${esc(tr('ربات را مدیرِ گروه کنید (با اجازهٔ «افزودنِ اعضا» و «محدود کردنِ اعضا») تا اعضای تیم خودکار دعوت شوند.'))}`);
  }
}

/**
 * ربات در گروهی مدیر شد ← دعوت؛ بیرون رفت ← گروه از پروژه جدا؛ از مدیری کنار رفت
 * (۳.۲۷.۰) ← لینک کنار، پست‌ها می‌ایستند و مدیرِ پروژه خبردار می‌شود.
 */
async function onBotStatus(change: NonNullable<TgUpdate['my_chat_member']>) {
  const status = change.new_chat_member?.status ?? '';
  const project = await projectOfGroup(change.chat.id);
  if (!project) return;
  if (status === 'administrator') return announceSetup(change.chat.id, project.id);
  if (status === 'left' || status === 'kicked') return forgetGroup(change.chat.id);
  if (status === 'member' || status === 'restricted') {
    await botLostAdmin(project.id);
    const tr = await translatorFor(await groupLocale());
    await send(change.chat.id, `⚠️ ${esc(tr('ربات دیگر مدیرِ این گروه نیست، پس نمی‌تواند عضویت‌ها را کنترل کند. تا دوباره مدیر نشود (با اجازهٔ «افزودنِ اعضا» و «محدود کردنِ اعضا») پیامی از پروژه اینجا نمی‌آید.'))}`);
  }
}

/* ---------------- ورودی ---------------- */

/** به‌روزرسانی‌های دیده‌شده — تلگرام در خطا دوباره می‌فرستد. */
const seen = new Set<number>();

let commandsRegistered = false;

export async function handleUpdate(update: TgUpdate): Promise<void> {
  if (typeof update?.update_id !== 'number' || seen.has(update.update_id)) return;
  // ⚠️ پیش از هر await: تلگرام همان به‌روزرسانی را دوباره می‌فرستد و اولین بار (ثبتِ دستورها)
  // فاصله‌ای بود که نسخهٔ دوم هم از گاردِ بالا رد می‌شد و دو بار پردازش می‌شد.
  seen.add(update.update_id);
  if (!commandsRegistered) {
    // یک بار در هر فرایند — منوی «/» ِ تلگرام به زبانِ پیش‌فرضِ سامانه.
    commandsRegistered = true;
    await registerCommands().catch(() => {});
  }
  if (seen.size > 2000) seen.delete(seen.values().next().value as number);
  try {
    if (update.message) await onMessage(update.message);
    else if (update.callback_query) await onCallback(update.callback_query);
    else if (update.my_chat_member) await onBotStatus(update.my_chat_member);
    else if (update.chat_join_request) {
      const r = update.chat_join_request;
      await answerJoinRequest(r.chat.id, r.from.id, r.user_chat_id);
    } else if (update.chat_member?.new_chat_member?.user) {
      const m = update.chat_member.new_chat_member;
      await checkMemberChange(update.chat_member.chat.id, m.user!, m.status ?? '', m.is_member);
    }
  } catch (error) {
    console.error('[telegram] update failed', error instanceof Error ? error.message : error);
  }
}

/** فهرستِ دستورها در منوی تلگرام. */
/** فهرستِ دستورهای منوی «/» ِ تلگرام به یک زبان. */
function commandList(tr: Translator, roles?: { owner: boolean; manager: boolean; company?: boolean }) {
  return [
    { command: 'menu', description: tr('منوی اصلی') },
    { command: 'tasks', description: tr('تسک‌های من') },
    // مالک ساعت نمی‌زند — منوی «/» ِ چتِ خودش هم این‌ها را ندارد.
    ...(roles?.owner ? [] : [
      { command: 'hours', description: tr('ساعت‌های من') },
      { command: 'timer', description: tr('شروعِ تایمر') },
      { command: 'stop', description: tr('توقفِ تایمر') },
      { command: 'log', description: tr('ثبتِ ساعت') },
    ]),
    ...(roles?.manager ? [{ command: 'team', description: tr('تیم من') }] : []),
    // ۲.۲۳.۰: «وضعیتِ شرکت» دکمه داشت ولی دستور نداشت.
    ...(roles?.company ? [{ command: 'company', description: tr('وضعیتِ شرکت') }] : []),
    { command: 'meetings', description: tr('جلسه‌ها و یادآورها') },
    { command: 'ai', description: tr('هوشِ مصنوعی') },
    { command: 'new', description: tr('گفت‌وگوی تازه با هوشِ مصنوعی') },
    { command: 'settings', description: tr('تنظیماتِ ربات') },
    { command: 'keyboard', description: tr('نمایشِ میان‌برها') },
    { command: 'help', description: tr('راهنما') },
  ];
}

/** توضیحِ ربات (پیش از Start) و توضیحِ کوتاهِ پروفایلش — به هر زبان (۲.۱۴.۰). */
function botDescriptions(tr: Translator) {
  return {
    description: tr('دستیارِ Kabarza: تسک‌ها، ساعتِ کار، تایمر، جلسه‌ها و پیام‌هایتان را همین‌جا ببینید و انجام دهید. برای شروع، در Kabarza از پروفایل ← «اعلان‌ها و تلگرام» روی «اتصال به تلگرام» بزنید.'),
    short: tr('تسک، ساعت، تایمر و جلسه‌های Kabarza در تلگرام.'),
  };
}

/**
 * کدِ زبانِ تلگرام (ISO 639-1) برای هر زبانِ برنامه. ⚠️ کردیِ سورانی کدِ دوحرفیِ
 * جدا ندارد؛ کاربرانش فهرستِ پیش‌فرض (زبانِ سامانه) را می‌بینند.
 */
const TELEGRAM_LANG: Partial<Record<Locale, string>> = {
  fa: 'fa', en: 'en', ar: 'ar', de: 'de', es: 'es', fr: 'fr', pt: 'pt', tr: 'tr',
};

/**
 * منوی «/» ِ تلگرام (۲.۱۳.۰: چندزبانه) — پیش‌فرض به زبانِ سامانه، و برای هر زبانِ
 * برنامه یک نسخه با `language_code`؛ تلگرام به هر کاربر نسخهٔ زبانِ خودش را نشان می‌دهد.
 */
export async function registerCommands(): Promise<void> {
  const { locale } = await systemLocale();
  const tr = await translatorFor(locale);
  await api('setMyCommands', { commands: commandList(tr) });
  const base = botDescriptions(tr);
  await api('setMyDescription', { description: base.description });
  await api('setMyShortDescription', { short_description: base.short });
  for (const [appLocale, code] of Object.entries(TELEGRAM_LANG) as Array<[Locale, string]>) {
    const ltr = await translatorFor(appLocale);
    await api('setMyCommands', { commands: commandList(ltr), language_code: code });
    const d = botDescriptions(ltr);
    await api('setMyDescription', { description: d.description, language_code: code });
    await api('setMyShortDescription', { short_description: d.short, language_code: code });
  }
  // منوی «/» در گروه‌ها (۲.۴۱.۰) — پیش از این همان منوی چتِ خصوصی می‌آمد و هر دستور به هوشِ مصنوعی می‌رفت.
  const groupLang = await translatorFor(await groupLocale());
  await api('setMyCommands', { commands: groupCommands(groupLang), scope: { type: GROUPS_SCOPE } });
  // دکمهٔ کنارِ جعبهٔ پیام: مینی‌اپ (فقط با HTTPS) — پیش‌فرض؛ هر چت در /start به زبانِ خودش.
  const url = miniAppUrl('/');
  if (url) {
    await api('setChatMenuButton', { menu_button: { type: WEB_APP, text: tr('باز کردنِ برنامه'), web_app: { url } } });
  }
}

/** دکمهٔ مینی‌اپِ کنارِ جعبهٔ پیامِ همین چت، به زبانِ خودِ کاربر. */
async function localizeChatMenu(chatId: number, who: Who) {
  const url = miniAppUrl('/');
  if (url) await api('setChatMenuButton', { chat_id: chatId, menu_button: { type: WEB_APP, text: who.tr('باز کردنِ برنامه'), web_app: { url } } });
  // منوی «/» ِ همین چت به زبان و نقشِ همین نفر (۲.۱۶.۲).
  await api('setMyCommands', { commands: commandList(who.tr, who), scope: { type: CHAT_SCOPE, chat_id: chatId } }).catch(() => {});
}

/** دامنهٔ «فقط همین چت» برای منوی دستورها — ثابتِ جدا (قاعدهٔ `gateway.test`). */
const CHAT_SCOPE = 'chat';
/** دامنهٔ «همهٔ گروه‌ها» (۲.۴۱.۰) — ثابتِ جدا، به همان دلیل. */
const GROUPS_SCOPE = 'all_group_chats';

/** دستورهای ربات در گروهِ پروژه. */
function groupCommands(tr: Translator) {
  return [
    { command: 'ask', description: tr('پرسش از دستیار') },
    { command: 'tasks', description: tr('تسک‌های بازِ این پروژه') },
    { command: 'help', description: tr('راهنما') },
  ];
}

/** فقط برای تست. */
export function resetBotState() {
  seen.clear();
  commandsRegistered = true;
  translators.clear();
}


/* ---------------- گزارشِ صبحگاهی (۲.۱۴.۰) ---------------- */

/**
 * گزارشِ صبحگاهیِ یک نفر. ⚠️ اگر چیزی برای گفتن نیست **هیچ نمی‌فرستد** (false)؛
 * گزارشِ خالی همان آزاری است که نمی‌خواهیم. زمان‌بند کی‌بودنش را می‌سنجد
 * (`briefDue`)؛ اینجا فقط محتوا.
 */
export async function sendMorningBrief(userId: number): Promise<boolean> {
  const [row] = await db.select({ chatId: users.telegramChatId }).from(users).where(eq(users.id, userId));
  if (!row?.chatId) return false;
  const who = await whoById(userId);
  if (!who) return false;
  const today = todayIn(who.tz);
  const [inbox, meetingsList, reminderList] = await Promise.all([
    myTasks(who.actor),
    listMeetings(who.actor).then((r) => r.meetings).catch(() => []),
    listReminders(who.actor).catch(() => []),
  ]);
  const dayOf = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: who.tz }).format(d);
  const timeOf = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: who.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  const meetingsToday = meetingsList.filter((m) => dayOf(new Date(m.meetAt)) === today);
  const remindersToday = reminderList.filter((r) => !r.isSent && dayOf(new Date(r.remindAt)) === today);
  const overdue = inbox.active.filter((t) => t.dueDate && t.dueDate < today);
  const dueToday = inbox.active.filter((t) => t.dueDate === today);
  const reviews = who.manager ? inbox.review : [];

  if (meetingsToday.length + remindersToday.length + overdue.length + dueToday.length + reviews.length === 0) return false;

  // همان قالبِ «تیم من»: سرتیترِ پررنگِ هر بخش با شمار، خطِ خالی میانِ بخش‌ها،
  // ته هر فهرستِ بریده «و n مورد دیگر». تسک‌ها با شماره (کارفرما شماره ندارد).
  const lines = [`☀️ <b>${esc(who.tr('صبح بخیر {name}!', { name: who.name }))}</b>`];
  const section = <T>(icon: string, title: string, list: T[], max: number, line: (x: T) => string) => {
    if (list.length === 0) return;
    lines.push('', heading(icon, title, list.length), ...list.slice(0, max).map(line), moreHtml(list.length, max, who.tr));
  };
  section('📅', who.tr('جلسه‌های امروز'), meetingsToday, 6,
    (m) => bulletHtml(`<b>${timeOf(new Date(m.meetAt))}</b>`, esc(m.title), esc(m.projectTitle ?? '')));
  section('📌', who.tr('ددلاینِ امروز'), dueToday, 6, (t) => bulletHtml(taskHead(t), esc(t.projectTitle ?? '')));
  section('⚠️', who.tr('دیرکرد'), overdue, 5, (t) => bulletHtml(taskHead(t), esc(t.projectTitle ?? ''), esc(t.dueDate ?? '')));
  section('⏰', who.tr('یادآورهای امروز'), remindersToday, 5,
    (r) => bulletHtml(`<b>${timeOf(new Date(r.remindAt))}</b>`, esc(clip(r.body, 100))));
  // ۲.۲۳.۰: پیش از این فقط شمارِ بازبینی‌ها می‌آمد؛ حالا خودشان هم.
  section('🔍', who.tr('در انتظارِ بازبینیِ شما'), reviews, 5, (t) => bulletHtml(taskHead(t), esc(t.projectTitle ?? '')));

  // ⚠️ دکمه‌های کوتاه، نه کلِ منو: صفحه‌کلیدِ پایین ناوبری را دارد.
  const open = appButton(who.tr, '/tasks', 'باز کردن در برنامه');
  const keyboard: Keyboard = [
    [{ text: `📋 ${who.tr('تسک‌های من')}`, callback_data: 'm:tasks' }, ...(open ? [open] : [])],
    // جلسه یا یادآورِ امروز ← یک ضربه تا فهرستِ کاملشان (با مکان).
    ...(meetingsToday.length + remindersToday.length > 0 ? [[{ text: `📅 ${who.tr('جلسه‌ها و یادآورها')}`, callback_data: 'm:meet' }]] : []),
    // ⚠️ همیشه یک ضربه تا خاموشی؛ در پروفایل هم ساعتش عوض یا خاموش می‌شود.
    [{ text: `🔕 ${who.tr('گزارشِ صبحگاهی را نفرست')}`, callback_data: 'q:brief' }],
  ];
  await send(Number(row.chatId), tidy(lines), keyboard);
  return true;
}
