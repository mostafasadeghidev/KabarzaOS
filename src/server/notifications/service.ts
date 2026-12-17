import { formatDateTime } from '@/i18n/datetime';
import { and, desc, eq, inArray, isNotNull, isNull, lt, sql, type SQL } from 'drizzle-orm';
import { isLocale, type Locale } from '@/i18n/config';
import { createTranslator, type Translator } from '@/i18n/translate';
import { loadMessages } from '@/i18n/server';
import { getSystemConfig } from '@/server/settings/system-service';
import { db } from '@/db/client';
import { notifications, users } from '@/db/schema';
import type { Actor } from '@/domain/access/permissions';
import { categoryOf, matchesTarget, planDelivery, type Recipient } from '@/domain/notifications/gateway';
import { inQuiet, normalizePrefs } from '@/domain/telegram/prefs';
import { sendMail } from '@/server/mail/transport';
import { telegramCredentials } from '@/server/settings/telegram-service';
import { taskCard, type TaskCardFile } from '@/server/telegram/task-card';
import { getObject } from '@/server/files/storage';
import { esc, HTML, isParseError, stripHtml, truncateHtml } from '@/server/telegram/format';
import { sendPush } from './push';

/**
 * دروازهٔ اعلان — **تنها** نقطهٔ ارسال (R-NOTIF-01).
 *
 * هر رویدادِ جدید فقط `notify()` را صدا می‌زند؛ کانالِ تازه یک بار اینجا وصل
 * می‌شود و خودبه‌خود همهٔ رویدادها را می‌گیرد.
 */

/**
 * ⚠️ `title` و `body` **کلیدِ ترجمه‌اند** (رشتهٔ فارسیِ مبدأ، با جای‌نگهدارِ
 * `{name}`)، نه متنِ آماده: هر گیرنده اعلان را به زبانِ خودش می‌گیرد — در
 * زنگوله، ایمیل و تلگرام. پیش از این متنِ خام ذخیره و عیناً فرستاده می‌شد،
 * پس بدنه‌های قالب‌دار (`${title} — ${n}`) هرگز ترجمه نمی‌شدند و ایمیل و
 * تلگرام همیشه فارسی می‌رفتند. داده (نامِ پروژه، مبلغ) از راهِ `params` می‌آید.
 */
export interface NotifyInput {
  /** مقادیرِ جای‌نگهدارها — `{project}`, `{n}` … */
  params?: Record<string, string | number>;
  type: string;
  title: string;
  body?: string;
  url?: string;
  /**
   * بستنِ یک کانالِ بیرونی **برای همین اعلان** (پیش‌فرض: هر دو باز). مثلاً
   * پیامِ عادیِ گروهِ پروژه به تلگرام می‌رود ولی ایمیل نه — ایمیل برای هر
   * پیامِ گفتگو پرسروصدا است. ترجیحِ کاربر همچنان مقدم است؛ این فقط کم می‌کند.
   */
  channels?: { email?: boolean; telegram?: boolean };
  /**
   * تسکِ همین اعلان (۲.۱۲.۰) — برای «سپرده شد» تلگرام کارتِ کامل می‌فرستد:
   * عنوان، پروژه، اولویت، ددلاین، توضیح و فایل‌های تسک.
   */
  taskId?: number;
  /**
   * جوابِ مستقیم از زیرِ اعلانِ تلگرام (۲.۱۴.۰): گفتگوی پیام، یا کامنتی در پروژه.
   * ⚠️ ربات پیش از ثبت دوباره گاردِ همان سرویس را می‌گذراند.
   */
  replyTo?: { thread: number } | { projectId: number; commentId: number };
  /**
   * زمان‌هایی که در متن می‌آیند (۲.۱۶.۲) — «{when}». هر گیرنده آن را به وقتِ
   * **منطقهٔ زمانیِ خودش** می‌بیند؛ پیش از این ساعتِ جلسه به وقتِ سازنده یا
   * سامانه می‌رفت و عضوِ شهرِ دیگر ساعتِ اشتباه می‌گرفت.
   */
  times?: Record<string, Date | string>;
  /**
   * پیامی که این اعلان از آن آمده — حذفِ پیام اعلان را می‌برد و ویرایشش متنِ
   * اعلان را تازه می‌کند (`notifications.message_id`).
   */
  messageId?: number;
}

/**
 * یادآورهای خودکار (۲.۱۴.۰) — زیرشان «🔕 دیگر نفرست» می‌آید و کاربر با یک ضربه
 * همان نوع را **فقط در تلگرام** خاموش می‌کند. ⚠️ اعلانِ کارِ واقعی (تسک، کامنت،
 * پیام) این دکمه را ندارد؛ آن‌ها با تنظیمِ کلیِ اعلان‌ها کنترل می‌شوند.
 */
export const MUTABLE_REMINDERS = ['timer_running', 'no_timelog', 'meeting_soon', 'onboarding.overdue'] as const;

/**
 * ارسالِ اعلان به چند نفر.
 *
 * ⚠️ R-NOTIF-03 — شکستِ کانالِ بیرونی **هرگز** اکشنِ اصلی را نمی‌شکند:
 * نوشتنِ ردیفِ داخلِ اپ اول انجام می‌شود و آینه‌کردن به کانال‌ها در
 * `try/catch` است. قطعیِ تلگرام نباید مانعِ ثبتِ تسک یا پرداخت شود.
 */
export async function notify(userIds: number[], input: NotifyInput): Promise<number> {
  const ids = [...new Set(userIds.filter((id) => id > 0))];
  if (ids.length === 0) return 0;

  const rows = await db
    .select({
      userId: users.id,
      memberState: users.memberState,
      deletedAt: users.deletedAt,
      email: users.email,
      notifyEmail: users.notifyEmail,
      notifyEmailOff: users.notifyEmailOff,
      notifyEmailMuted: users.notifyEmailMuted,
      telegramChatId: users.telegramChatId,
      telegramOff: users.telegramOff,
      telegramMuted: users.telegramMuted,
      telegramPrefs: users.telegramPrefs,
      locale: users.locale,
      timezone: users.timezone,
    })
    .from(users)
    .where(inArray(users.id, ids));

  // ترجمهٔ به‌ازای زبانِ هر گیرنده — یک مترجم برای هر زبان، نه هر نفر.
  const fallbackLocale = (await getSystemConfig()).defaultLocale as Locale;
  const translators = new Map<Locale, Translator>();
  const systemTz = (await getSystemConfig()).timezone;
  const render = async (locale: Locale, timezone?: string | null): Promise<{ title: string; body: string; openLabel: string; locale: Locale; tr: Translator }> => {
    let tr = translators.get(locale);
    if (!tr) {
      tr = createTranslator(await loadMessages(locale), locale);
      translators.set(locale, tr);
    }
    const params = { ...input.params };
    for (const [key, at] of Object.entries(input.times ?? {})) params[key] = formatDateTime(at, timezone || systemTz || undefined);
    return {
      title: tr(input.title, params),
      body: input.body ? tr(input.body, params) : '',
      openLabel: tr('باز کردن در برنامه'),
      locale,
      tr,
    };
  };
  const localeOf = (r: { locale: string | null }): Locale =>
    (r.locale && isLocale(r.locale) ? r.locale : fallbackLocale);

  /** نشانیِ اعلان: ایمیلِ اختصاصی، وگرنه ایمیلِ ورود. */
  const addressOf = (r: (typeof rows)[number]) => (r.notifyEmail.trim() || r.email).trim();
  const byId = new Map(rows.map((r) => [r.userId, r]));

  /**
   * ۲.۴۱.۰: دستهٔ خاموش‌شده در تلگرام، یا ساعتِ سکوتِ همین نفر (به وقتِ خودش) ←
   * فقط تلگرام نمی‌رود؛ ردیفِ برنامه و ایمیل سرِ جایش است و پایانِ سکوت خلاصه‌اش می‌آید.
   */
  const category = categoryOf(input.type);
  const telegramHeld = (r: (typeof rows)[number]) => {
    const prefs = normalizePrefs(r.telegramPrefs);
    if ((prefs.off as string[]).includes(category)) return true;
    if (!prefs.quiet) return false;
    const time = new Intl.DateTimeFormat('en-GB', {
      timeZone: r.timezone || systemTz || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(new Date());
    return inQuiet(time, prefs.quiet);
  };

  const recipients: Recipient[] = rows.map((r) => ({
    userId: r.userId,
    // R-NOTIF-02 — «قطع‌شده» و حذف‌شده هیچ اعلانی نمی‌گیرند. «فقط مالی» تنها
    // رویدادهای مالی را می‌گیرد — هنوز صورت‌حسابِ خودش را می‌بیند، ولی تسک و
    // کامنت و پیامِ تیم دیگر مالِ او نیست (نسخهٔ قبلی هیچ‌کدام را نمی‌داد).
    isInactive: r.memberState === 'locked' || r.deletedAt !== null,
    financeOnly: r.memberState === 'finance',
    // ⚠️ خاموش‌کردنِ کانال **پیش از** فیلترِ دسته می‌آید؛ کاربری که کلِ ایمیل
    // را خاموش کرده نباید با دستهٔ `other` دوباره ایمیل بگیرد.
    hasEmail: !r.notifyEmailOff && addressOf(r) !== '',
    mutedEmailCategories: r.notifyEmailMuted as Recipient['mutedEmailCategories'],
    // ⚠️ نوعی که کاربر در تلگرام «دیگر نفرست» زده، فقط از تلگرام حذف می‌شود.
    hasTelegram: !r.telegramOff && r.telegramChatId !== '' && !(r.telegramMuted ?? []).includes(input.type) && !telegramHeld(r),
  }));

  const plan = planDelivery(input.type, recipients).map((p) => ({
    ...p,
    email: p.email && input.channels?.email !== false,
    telegram: p.telegram && input.channels?.telegram !== false,
  }));
  if (plan.length === 0) return 0;

  const inApp = plan.filter((p) => p.inApp);
  if (inApp.length > 0) {
    const values = [];
    for (const p of inApp) {
      const row = byId.get(p.userId);
      const text = await render(localeOf(row ?? { locale: null }), row?.timezone);
      values.push({ userId: p.userId, type: input.type, title: text.title, body: text.body, url: input.url ?? '', messageId: input.messageId ?? null });
    }
    await db.insert(notifications).values(values);
    /**
     * اعلانِ فوری روی دستگاه‌ها (۲.۵۶.۰) — همان متنِ ترجمه‌شدهٔ برنامه. ⚠️ منتظرش
     * نمی‌مانیم: رفت‌وبرگشت به سرویسِ اعلانِ مرورگر نباید اقدامِ کاربر را کند کند،
     * و شکستش (مثلِ تلگرام) بی‌صداست.
     */
    void sendPush(values.map((v) => ({ userId: v.userId, title: v.title, body: v.body, url: v.url, tag: v.url || undefined })))
      .catch(() => {});
  }

  // ⚠️ کانال‌های بیرونی اینجا وصل می‌شوند — و شکستشان بی‌صدا است.
  for (const p of plan) {
    if (!p.email && !p.telegram) continue;
    const row = byId.get(p.userId);
    if (!row) continue;
    try {
      const text = await render(localeOf(row), row.timezone);
      const tgMessageId = await deliverExternal(p, { ...input, ...text }, {
        email: addressOf(row),
        chatId: row.telegramChatId,
        userId: p.userId,
      });
      /**
       * نسخهٔ تلگرامیِ اعلانِ پیام (۳.۲۷.۰، ممیزیِ ربات) ثبت می‌شود تا حذف یا ویرایشِ پیام
       * در برنامه آن را هم پاک یا تازه کند — پیش از این متنِ پاک‌شده در تلگرامِ همه می‌ماند.
       */
      if (tgMessageId && input.messageId) {
        await db.update(notifications).set({ telegramChatId: row.telegramChatId, telegramMessageId: tgMessageId })
          .where(and(eq(notifications.userId, p.userId), eq(notifications.messageId, input.messageId)));
      }
    } catch {
      // R-NOTIF-03 — عمداً بلعیده می‌شود.
    }
  }

  return plan.length;
}

/**
 * آینه‌کردنِ اعلان به کانال‌های بیرونی.
 *
 * ⚠️ قالبِ دو کانال عمداً فرق دارد و این پورتِ دقیقِ نسخهٔ قبلی است:
 * ایمیل «موضوع» دارد پس عنوان به موضوع می‌رود و متن فقط بدنه است؛ تلگرام
 * موضوع ندارد پس عنوان **اولین خطِ** پیام می‌شود. اگر عنوان را در ایمیل هم
 * تکرار کنیم، هر ایمیل دو بار عنوانش را می‌گوید.
 */
async function deliverExternal(
  plan: { email: boolean; telegram: boolean },
  input: NotifyInput & { openLabel?: string; locale?: Locale; tr?: Translator },
  target: { email: string; chatId: string; userId?: number },
): Promise<number | null> {
  let tgMessageId: number | null = null;
  const url = input.url ? absoluteUrl(input.url) : '';

  if (plan.email) {
    const lines = input.body ? [input.body] : [];
    if (url) lines.push('', url);
    await sendMail(target.email, input.title, lines.join('\n'));
  }

  if (plan.telegram) {
    /**
     * ⚠️ نشانیِ خام فقط وقتی دکمهٔ «باز کردن در برنامه» نیست و نشانی مطلق است
     * (۲.۱۶.۲) — پیش از این زیرِ هر اعلان یک پیوندِ بلند تکرار می‌شد، یا بی
     * `APP_URL` مسیرِ نسبیِ بی‌فایده‌ای مثلِ «/projects/3».
     */
    const link = !miniAppButton(input.url) && /^https?:\/\//.test(url) ? url : '';
    // ⚠️ کارتِ کامل فقط برای «سپرده شد» — گیرنده انجام‌دهندهٔ همان تسک است.
    const card = input.type === 'task.assigned' && input.taskId && input.locale && input.tr
      ? await taskCard(input.taskId, input.locale, input.tr, target.userId).catch(() => null)
      : null;
    /**
     * قالب (۲.۲۳.۰، HTML): «🔔 <b>عنوان</b>»، خطِ خالی، متن؛ پیوند ته پیام. ⚠️ عنوان
     * و متن ترجمهٔ کلید با پارامترهای کاربر (نامِ پروژه، متنِ کامنت) است — همه escape.
     */
    const title = `🔔 <b>${esc(input.title)}</b>`;
    const tail = link ? `\n\n${esc(link)}` : '';
    if (card) {
      const head = [title, '', ...card.lines].join('\n');
      const keyboard = telegramKeyboard(input);
      const photos = card.files.filter((f) => f.photo);
      const docs = card.files.filter((f) => !f.photo);
      // عکس و متن در یک پیام (۲.۱۴.۰): متن زیرنویسِ عکس/آلبوم می‌شود؛ اگر نشد، همان پیامِ متنی.
      const sent = photos.length > 0
        && await sendTelegramPhotos(target.chatId, photos, fitCaption(head, tail), keyboard, input.tr);
      if (!sent) await sendTelegram(target.chatId, `${truncateHtml(head, TEXT_MAX - tail.length)}${tail}`, keyboard);
      if (docs.length > 1) await sendTelegramAlbum(target.chatId, docs, '');
      else if (docs.length === 1) await sendTelegramFile(target.chatId, docs[0]!);
      if (!sent) for (const file of photos) await sendTelegramFile(target.chatId, file);
    } else {
      // 🔔 عنوان، بعد متن؛ پیوند ته پیام (دکمهٔ «باز کردن» زیرش است).
      const lines = [title];
      if (input.body) lines.push(esc(input.body.length > 3500 ? `${input.body.slice(0, 3500)}…` : input.body));
      tgMessageId = await sendTelegram(target.chatId, `${lines.join('\n\n')}${tail}`, telegramKeyboard(input));
    }
  }
  return tgMessageId;
}

/* ---------------- نسخه‌های تلگرامیِ اعلان (۳.۲۷.۰) ---------------- */

export interface TelegramCopy {
  chatId: string; messageId: number; userId: number; type: string; title: string; body: string; url: string;
}

/** نسخه‌های تلگرامیِ اعلان‌هایی که با `where` جورند — پیش از حذفِ ردیف‌ها بخوانید. */
export async function telegramCopiesWhere(where: SQL | undefined): Promise<TelegramCopy[]> {
  const rows = await db.select({
    chatId: notifications.telegramChatId, messageId: notifications.telegramMessageId, userId: notifications.userId,
    type: notifications.type, title: notifications.title, body: notifications.body, url: notifications.url,
  }).from(notifications).where(and(where, isNotNull(notifications.telegramMessageId)));
  return rows.filter((r): r is TelegramCopy => !!r.chatId && typeof r.messageId === 'number');
}

async function telegramCall(method: string, body: Record<string, unknown>): Promise<void> {
  const { token } = await telegramCredentials();
  if (!token) return;
  await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
}

/**
 * پیامِ برنامه پاک شد ← نسخهٔ تلگرامی‌اش هم. ⚠️ تلگرام فقط پیامِ کمتر از ۴۸ ساعت را پاک
 * می‌کند؛ کهنه‌تر بی‌صدا می‌ماند. بی‌انتظار صدا بزنید — کارِ اصلی منتظرِ تلگرام نمی‌ماند.
 */
export async function dropTelegramCopies(copies: readonly TelegramCopy[]): Promise<void> {
  for (const c of copies) await telegramCall('deleteMessage', { chat_id: c.chatId, message_id: c.messageId });
}

/** پیامِ برنامه ویرایش شد ← متنِ نسخهٔ تلگرامی همان متنِ تازهٔ اعلان (با همان دکمه‌ها). */
export async function refreshTelegramCopies(where: SQL | undefined): Promise<void> {
  const copies = await telegramCopiesWhere(where);
  if (copies.length === 0) return;
  const locales = new Map((await db.select({ id: users.id, locale: users.locale }).from(users)
    .where(inArray(users.id, [...new Set(copies.map((c) => c.userId))]))).map((u) => [u.id, u.locale]));
  const fallback = (await getSystemConfig()).defaultLocale;
  for (const c of copies) {
    const raw = locales.get(c.userId);
    const locale: Locale = raw && isLocale(raw) ? raw : fallback;
    const tr = createTranslator(await loadMessages(locale), locale);
    const lines = [`🔔 <b>${esc(c.title)}</b>`];
    if (c.body) lines.push(esc(c.body.length > 3500 ? `${c.body.slice(0, 3500)}…` : c.body));
    const keyboard = telegramKeyboard({ type: c.type, title: c.title, url: c.url, openLabel: tr('باز کردن در برنامه'), tr } as NotifyInput & { openLabel: string; tr: Translator });
    await telegramCall('editMessageText', {
      chat_id: c.chatId, message_id: c.messageId, text: lines.join('\n\n'), parse_mode: HTML, disable_web_page_preview: true,
      ...(keyboard ? { reply_markup: keyboard } : {}),
    });
  }
}

/**
 * پیوندِ **مطلق** — اعلان بیرون از مرورگرِ کاربر باز می‌شود.
 * ⚠️ `/projects/3` در ایمیل کلیک‌ناپذیر است؛ باید دامنه داشته باشد.
 */
function absoluteUrl(url: string): string {
  if (/^https?:\/\//.test(url)) return url;
  const base = (process.env.APP_URL ?? '').replace(/\/$/, '');
  return base ? `${base}${url.startsWith('/') ? '' : '/'}${url}` : url;
}

/**
 * دکمهٔ «باز کردن در برنامه» زیرِ اعلانِ تلگرام (۲.۱۲.۰) — همان صفحه داخلِ
 * مینی‌اپ و با ورودِ خودکار، به‌جای مرورگرِ بیرونی. فقط برای مسیرِ داخلی و فقط
 * با `APP_URL` ِ HTTPS (تلگرام مینی‌اپِ بی‌HTTPS را باز نمی‌کند). پیوندِ متنی هم
 * می‌ماند، برای نسخه‌هایی از تلگرام که مینی‌اپ ندارند.
 */
export function miniAppButton(path: string | undefined, label = 'باز کردن در برنامه') {
  const base = (process.env.APP_URL ?? '').trim().replace(/\/$/, '');
  if (!path || !base.startsWith('https://')) return undefined;
  const inner = path.startsWith(base) ? path.slice(base.length) || '/' : path;
  if (!inner.startsWith('/') || inner.startsWith('//')) return undefined;
  return { inline_keyboard: [[{ text: `📱 ${label}`, web_app: { url: `${base}/tg?next=${encodeURIComponent(inner)}` } }]] };
}

/**
 * فرستادنِ یک فایلِ تسک به تلگرام — عکس با sendPhoto (پیش‌نمایش در چت)، بقیه
 * با sendDocument. ⚠️ بایت‌ها از انبار خوانده و مستقیم بارگذاری می‌شوند؛ نشانیِ
 * فایلِ ما (که ورود می‌خواهد) به تلگرام داده نمی‌شود. شکست بی‌صداست.
 */
async function sendTelegramFile(
  chatId: string,
  file: TaskCardFile,
  caption?: string,
  keyboard?: { inline_keyboard: InlineButton[][] },
): Promise<boolean> {
  const { token } = await telegramCredentials();
  if (!token || !chatId) return false;
  try {
    const bytes = await getObject(file.storageKey);
    const form = new FormData();
    form.append('chat_id', chatId);
    form.append(file.photo ? 'photo' : 'document', new Blob([new Uint8Array(bytes)], { type: file.mime }), file.name);
    if (caption) {
      form.append('caption', caption);
      form.append('parse_mode', HTML);
    }
    if (keyboard) form.append('reply_markup', JSON.stringify(keyboard));
    const res = await fetch(`https://api.telegram.org/bot${token}/${file.photo ? 'sendPhoto' : 'sendDocument'}`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    // ⚠️ زیرنویسِ ردشده (قالبِ ناجور) ← false؛ فرستنده پیامِ متنی را جایش می‌فرستد.
    return res.ok;
  } catch {
    // R-NOTIF-03 — فایلِ ناموفق متنِ اعلان را بی‌اثر نمی‌کند.
    return false;
  }
}

/** سقفِ زیرنویسِ عکس در تلگرام. */
const CAPTION_MAX = 1024;

/**
 * متنِ کارت در سقفِ زیرنویس: اگر بلند بود، از وسطِ متن (توضیحات) کوتاه می‌شود
 * ولی پیوندِ ته پیام همیشه می‌ماند.
 */
function fitCaption(head: string, tail: string): string {
  if (head.length + tail.length <= CAPTION_MAX) return head + tail;
  // ⚠️ بریدنِ HTML بی‌شکستنِ تگ — `slice` ِ ساده نقل‌قولِ توضیح را باز می‌گذاشت.
  return `${truncateHtml(head, CAPTION_MAX - tail.length)}${tail}`;
}

/** سقفِ امنِ متنِ پیام (تلگرام ۴۰۹۶). */
const TEXT_MAX = 3900;

/**
 * عکس‌های تسک **همراهِ متن** (۲.۱۴.۰): یک عکس ← sendPhoto با زیرنویس و دکمه‌ها؛
 * چند عکس ← آلبوم (sendMediaGroup) که متن زیرنویسِ آن است. ⚠️ تلگرام زیرِ آلبوم
 * دکمه نمی‌پذیرد، پس دکمه‌ها با یک پیامِ کوتاه پشتِ آلبوم می‌آیند. false یعنی
 * نشد و فرستنده پیامِ متنیِ معمولی را می‌فرستد.
 */
async function sendTelegramPhotos(
  chatId: string,
  photos: TaskCardFile[],
  caption: string,
  keyboard: { inline_keyboard: InlineButton[][] } | undefined,
  tr?: Translator,
): Promise<boolean> {
  if (photos.length === 1) return sendTelegramFile(chatId, photos[0]!, caption, keyboard);
  const ok = await sendTelegramAlbum(chatId, photos.slice(0, 10), caption);
  if (ok && keyboard) await sendTelegram(chatId, `⬆️ ${esc((tr ?? ((x: string) => x))('گزینه‌ها'))}`, keyboard).catch(() => undefined);
  return ok;
}

/** آلبومِ عکس یا فایل (۲ تا ۱۰ تا) — زیرنویس روی اولی، که تلگرام زیرِ کلِ آلبوم نشانش می‌دهد. */
async function sendTelegramAlbum(chatId: string, list: TaskCardFile[], caption: string): Promise<boolean> {
  const { token } = await telegramCredentials();
  if (!token || !chatId) return false;
  try {
    const form = new FormData();
    form.append('chat_id', chatId);
    const media = [];
    for (const [i, file] of list.entries()) {
      const bytes = await getObject(file.storageKey);
      form.append(`f${i}`, new Blob([new Uint8Array(bytes)], { type: file.mime }), file.name);
      media.push({
        type: file.photo ? 'photo' : 'document',
        media: `attach://f${i}`,
        ...(i === 0 && caption ? { caption, parse_mode: HTML } : {}),
      });
    }
    form.append('media', JSON.stringify(media));
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMediaGroup`, {
      method: 'POST', body: form, signal: AbortSignal.timeout(60_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

type InlineButton = { text: string; callback_data?: string; web_app?: { url: string } };

/**
 * دکمه‌های زیرِ اعلانِ تلگرام (۲.۱۴.۰): کارِ همان اعلان (توقفِ تایمر، ثبتِ ساعت،
 * پاسخ)، «باز کردن در برنامه»، و برای یادآورهای خودکار «🔕 دیگر نفرست».
 */
function telegramKeyboard(input: NotifyInput & { openLabel?: string; tr?: Translator }) {
  const tr = input.tr ?? ((s: string) => s);
  const rows: InlineButton[][] = [];
  const actions: InlineButton[] = [];
  if (input.type === 'timer_running') actions.push({ text: `⏹ ${tr('توقفِ تایمر')}`, callback_data: 't:x' });
  if (input.type === 'no_timelog') actions.push({ text: `➕ ${tr('ثبتِ ساعت')}`, callback_data: 'l:p' });
  // پیام‌ها شمارهٔ گفتگو را در خودِ پیوند دارند (`/messages/N`).
  const thread = input.type.startsWith('message.') ? /^\/messages\/(\d+)/.exec(input.url ?? '')?.[1] : undefined;
  const replyTo = input.replyTo ?? (thread ? { thread: Number(thread) } : undefined);
  if (replyTo) {
    actions.push({
      text: `↩️ ${tr('پاسخ')}`,
      callback_data: 'thread' in replyTo ? `r:m:${replyTo.thread}` : `r:c:${replyTo.projectId}:${replyTo.commentId}`,
    });
  }
  if (actions.length > 0) rows.push(actions);
  const open = miniAppButton(input.url, input.openLabel);
  if (open) rows.push(...open.inline_keyboard);
  if ((MUTABLE_REMINDERS as readonly string[]).includes(input.type)) {
    rows.push([{ text: `🔕 ${tr('دیگر نفرست')}`, callback_data: `q:${input.type}` }]);
  }
  return rows.length > 0 ? { inline_keyboard: rows } : undefined;
}

/**
 * ارسالِ پیامِ تلگرام به یک کاربر. شکست بی‌صداست (R-NOTIF-03).
 * شناسهٔ پیامِ فرستاده‌شده برمی‌گردد (۳.۲۷.۰) تا حذف/ویرایشِ بعدی پیدایش کند.
 */
async function sendTelegram(chatId: string, text: string, replyMarkup?: { inline_keyboard: InlineButton[][] }): Promise<number | null> {
  const { token } = await telegramCredentials();
  if (!token || !chatId) return null;

  const post = (body: Record<string, unknown>) => fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, disable_web_page_preview: true, ...(replyMarkup ? { reply_markup: replyMarkup } : {}), ...body }),
    // ⚠️ تلگرامِ گیرکرده نباید درخواستی را که اعلان را راه انداخته نگه دارد (نسخهٔ قبلی: ۱۵ ثانیه).
    signal: AbortSignal.timeout(15_000),
  });
  // متن HTML است (۲.۲۳.۰)؛ اگر تلگرام قالب را نپذیرفت، همان متن بی‌قالب می‌رود — اعلان گم نشود.
  const res = await post({ text, parse_mode: HTML });
  let out = await res?.json().catch(() => null) as { ok?: boolean; result?: { message_id?: number } } | null;
  if (res?.ok === false && isParseError(out)) out = await (await post({ text: stripHtml(text) }))?.json().catch(() => null) ?? null;
  return typeof out?.result?.message_id === 'number' ? out.result.message_id : null;
}

/**
 * پیامِ آزمایشی به تلگرامِ **خودِ کاربر** — پورتِ دکمهٔ «ارسال پیام تست» ِ
 * تبِ تلگرامِ پروفایل. برخلافِ `sendTelegram` بی‌صدا نیست: کاربر می‌خواهد
 * بداند اتصالش کار می‌کند، پس نتیجه برمی‌گردد.
 */
export async function sendTelegramTestToSelf(actor: Actor, text: string): Promise<boolean> {
  const [row] = await db.select({ chatId: users.telegramChatId }).from(users).where(eq(users.id, actor.id));
  const { token } = await telegramCredentials();
  if (!token || !row?.chatId) return false;
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: row.chatId, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  return res?.ok === true;
}

/**
 * زنگِ کاربر — اعلان‌های **خوانده‌نشده** و شمارشان.
 *
 * ⚠️ ۳.۱۵.۱: پیش از این ۳۰ اعلانِ آخر، خوانده و نخوانده با هم، می‌آمد و خوانده‌شده فقط کم‌رنگ‌تر بود؛
 * در حالتِ تیره فرقش دیده نمی‌شد و کاربر گزارش داد «خواندمش ولی هنوز در فهرست است». حالا خوانده‌شده
 * از زنگوله می‌رود؛ سابقهٔ کامل در صفحهٔ «همهٔ اعلان‌ها» است.
 */
/**
 * «دیدن به‌جای کاربر» (۲.۵۳.۰): اعلانِ پیامِ خصوصیِ عضو با عضو پنهان.
 *
 * ⚠️ خودِ رشته‌های peer در صندوق برای viewOnly پنهان‌اند (`listThreads`)، ولی متنِ پیام
 * در **اعلانش** (زنگوله و صفحهٔ اعلان‌ها) هنوز دیده می‌شد. پیوندِ اعلانِ پیام
 * `/messages/<id>` است؛ اگر آن رشته peer باشد کنار می‌رود. ⚠️ نامِ جدول‌ها صریح‌اند
 * (تلهٔ زیرپرسشِ sql در select ِ بی‌join).
 */
function hidePeerForViewOnly(actor: Actor) {
  if (!actor.viewOnly) return undefined;
  return sql`not ("notifications"."type" like 'message.%' and exists (
    select 1 from "threads" pt
    where pt.peer and pt.id = substring("notifications"."url" from '^/messages/([0-9]+)')::int
  ))`;
}

export async function listNotifications(actor: Actor, limit = 30) {
  const where = and(eq(notifications.userId, actor.id), eq(notifications.isRead, false), hidePeerForViewOnly(actor));
  const [rows, unread] = await Promise.all([
    db.select().from(notifications)
      .where(where)
      .orderBy(desc(notifications.id))
      .limit(limit),
    db.select({ n: sql<number>`count(*)::int` })
      .from(notifications)
      .where(where),
  ]);
  return { items: rows, unread: unread[0]?.n ?? 0 };
}

/** سقفِ فهرستِ صفحهٔ اعلان‌ها — همان ۲۰۰ ِ نسخهٔ قبلی (`for_user`/`unread`). */
export const FEED_LIMIT = 200;

/**
 * صفحهٔ اعلان‌ها — پورتِ `view_notifications`.
 *
 * پیش‌فرض فقط خوانده‌نشده‌ها (همان نسخهٔ قبلی)؛ `showAll` خوانده‌شده‌ها را هم
 * می‌آورد. ⚠️ زنگوله فقط ۳۰ ردیفِ آخر را دارد؛ بدونِ این صفحه اعلانِ قدیمی‌تر
 * هیچ راهی برای دیده‌شدن نداشت.
 *
 * ⚠️ شرطِ «مالِ خودم» در خودِ کوئری است؛ شناسهٔ کاربر از نشست می‌آید، نه از آدرس.
 */
export async function listNotificationFeed(actor: Actor, options: { showAll: boolean }) {
  const mine = and(eq(notifications.userId, actor.id), hidePeerForViewOnly(actor));
  const [rows, unread] = await Promise.all([
    db.select().from(notifications)
      .where(options.showAll ? mine : and(mine, eq(notifications.isRead, false)))
      .orderBy(desc(notifications.id))
      .limit(FEED_LIMIT),
    db.select({ n: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(mine, eq(notifications.isRead, false))),
  ]);
  return { items: rows, unread: unread[0]?.n ?? 0 };
}

export async function markRead(actor: Actor, notificationId: number) {
  await db.update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.id, notificationId), eq(notifications.userId, actor.id)));
}

export async function markAllRead(actor: Actor) {
  await db.update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.userId, actor.id), eq(notifications.isRead, false)));
}

/**
 * ⚠️ R-NOTIF-08 — بازکردنِ یک صفحه، اعلانِ همان چیز را خوانده می‌کند.
 * تطبیق **عددیِ دقیق** است تا «۱۰» با «۱۰۰» اشتباه نشود.
 */
export async function markReadForTarget(actor: Actor, prefix: string, id: number) {
  const rows = await db.select({ id: notifications.id, url: notifications.url })
    .from(notifications)
    .where(and(eq(notifications.userId, actor.id), eq(notifications.isRead, false)));

  const hit = rows.filter((r) => matchesTarget(r.url, prefix, id)).map((r) => r.id);
  if (hit.length === 0) return 0;

  await db.update(notifications).set({ isRead: true }).where(inArray(notifications.id, hit));
  return hit.length;
}

/**
 * پاک‌سازیِ خودکار.
 * ⚠️ R-NOTIF-06 — فقط **خوانده‌شده**‌های قدیمی؛ خوانده‌نشده هرگز.
 */
export async function purgeOld(olderThanDays = 30): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanDays * 86_400_000);
  const deleted = await db.delete(notifications)
    .where(and(eq(notifications.isRead, true), lt(notifications.createdAt, cutoff)))
    .returning({ id: notifications.id });
  return deleted.length;
}

export { isNull };
