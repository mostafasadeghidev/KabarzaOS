import { wholeSecondNow } from '@/domain/auth/session';
import { companyEmailsOf, userIdByCompanyEmail } from '@/server/corp-mail/directory';
import { verifyReauth } from '@/server/auth/reauth';
import { revokeAllAccess } from '@/server/auth/revoke';
import { randomBytes } from 'node:crypto';

import { normalizePrefs } from '@/domain/telegram/prefs';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { auditLog, company, files, users } from '@/db/schema';
import { can, type Actor } from '@/domain/access/permissions';
import { checkPasswordPolicy, hashPassword } from '@/domain/auth/password';
import { ForbiddenError } from '@/domain/access/guard';
import { cleanDecimal, VAT_MODES, type VatMode } from '@/domain/finance/official-invoice';
import {
  connectDeeplink, hasBankInfo, makeTelegramLinkToken, normalizeBankInfo, normalizeTimezone, telegramLinkTokenFresh,
  telegramState, type BankInfo,
} from '@/domain/people/profile';
import { normalizeMuted } from '@/domain/notifications/gateway';
import { mailEnabled } from '@/server/mail/transport';
import { telegramCredentials } from '@/server/settings/telegram-service';
import { avatarsFor } from '@/server/files/service';

/**
 * پروفایلِ خودِ کاربر + مشخصاتِ شرکت.
 * ⚠️ همهٔ گاردها اینجا هستند (R-ARCH-01).
 */

/** ⚠️ محیط بر تنظیماتِ پنل اولویت دارد — `resolveTelegram`. */
async function botToken(): Promise<string> {
  return (await telegramCredentials()).token;
}

async function botUsername(): Promise<string> {
  return (await telegramCredentials()).username;
}

/* ------------------------------------------------------------------ *
 * پروفایلِ کاربر
 * ------------------------------------------------------------------ */

export async function getMyProfile(actor: Actor) {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      phone: users.phone,
      locale: users.locale,
      timezone: users.timezone,
      bankAccount: users.bankAccount,
      bankIban: users.bankIban,
      bankCard: users.bankCard,
      telegramChatId: users.telegramChatId,
      notifyEmail: users.notifyEmail,
      notifyEmailOff: users.notifyEmailOff,
      notifyEmailMuted: users.notifyEmailMuted,
      telegramOff: users.telegramOff,
      telegramMuted: users.telegramMuted,
      briefAt: users.briefAt,
      telegramPrefs: users.telegramPrefs,
    })
    .from(users)
    .where(eq(users.id, actor.id));

  const me = rows[0];
  if (!me) throw new ForbiddenError('user.not_found');

  const bank: BankInfo = {
    account: me.bankAccount,
    iban: me.bankIban,
    card: me.bankCard,
  };

  return {
    ...me,
    /** نشانیِ صندوقِ شرکتی (۳.۱.۰) — برای دکمهٔ «اعلان‌ها به ایمیلِ شرکتی». */
    companyEmail: (await companyEmailsOf([actor.id])).get(actor.id) ?? null,
    bank,
    hasBank: hasBankInfo(bank),
    telegram: telegramState({ botConfigured: Boolean(await botToken()), chatId: me.telegramChatId }),
    notify: {
      email: me.notifyEmail,
      emailOn: !me.notifyEmailOff,
      muted: normalizeMuted(me.notifyEmailMuted),
      telegramOn: !me.telegramOff,
      /** یادآورهای بی‌صدا در تلگرام و ساعتِ گزارشِ صبحگاهی (۲.۱۴.۰). */
      telegramMuted: me.telegramMuted ?? [],
      briefAt: me.briefAt,
      /** دسته‌های خاموش در تلگرام، ساعتِ سکوت و گزارشِ عصر (۲.۴۱.۰). */
      telegramPrefs: normalizePrefs(me.telegramPrefs),
      // ⚠️ بدونِ mailer، به‌جای گزینه‌هایی که کار نمی‌کنند، حقیقت گفته می‌شود.
      mailerReady: await mailEnabled(),
    },
  };
}

/**
 * ذخیرهٔ ترجیحاتِ اعلان.
 *
 * ⚠️ ایمیلِ خالی خطا **نیست**: یعنی «همان ایمیلِ ورود». اجبار به پر کردنش
 * کاربر را وادار می‌کرد ایمیلش را دو جا نگه دارد.
 */
export async function saveNotifyPrefs(actor: Actor, input: {
  email: string;
  emailOn: boolean;
  muted: string[];
  telegramOn: boolean;
}) {
  const email = input.email.trim();
  // فقط شکلِ ساده بررسی می‌شود؛ اعتبارِ واقعی را خودِ ارسال معلوم می‌کند.
  if (email !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ForbiddenError('email.invalid');
  }

  await db.update(users).set({
    notifyEmail: email,
    notifyEmailOff: !input.emailOn,
    notifyEmailMuted: normalizeMuted(input.muted),
    telegramOff: !input.telegramOn,
    updatedAt: new Date(),
  }).where(eq(users.id, actor.id));
}

/** ذخیرهٔ اطلاعاتِ بانکی — فقط برای خودِ کاربر. */
export async function saveBankInfo(actor: Actor, input: Partial<BankInfo>) {
  const bank = normalizeBankInfo(input);

  await db.update(users).set({
    bankAccount: bank.account,
    bankIban: bank.iban,
    bankCard: bank.card,
    updatedAt: new Date(),
  }).where(eq(users.id, actor.id));

  // ⚠️ خودِ شماره‌ها در لاگِ ممیزی نمی‌روند — دادهٔ حساسِ پرداخت‌اند.
  await db.insert(auditLog).values({
    actorType: 'user',
    actorId: actor.id,
    action: 'profile.bank',
    objectType: 'user',
    objectId: actor.id,
    after: { hasBank: hasBankInfo(bank) },
  });

  return bank;
}

/** منطقهٔ زمانی — نامعتبر به پیش‌فرضِ سامانه برمی‌گردد. */
export async function saveTimezone(actor: Actor, value: string) {
  const timezone = normalizeTimezone(value);
  // انتخابِ دستی ثبت می‌شود تا تشخیصِ خودکار دیگر به آن دست نزند (۳.۱۵.۱).
  await db.update(users).set({ timezone, timezoneChosenAt: new Date(), updatedAt: new Date() })
    .where(eq(users.id, actor.id));
  return timezone;
}

/**
 * منطقهٔ زمانیِ تشخیص‌داده‌شده از دستگاه (۳.۱۵.۱) — روشِ رایجِ اپ‌ها: کاربری که هرگز منطقه انتخاب
 * نکرده، منطقهٔ دستگاهش را می‌گیرد. پیش از این منطقهٔ سامانه (برلین) برای عضوِ تهرانی حساب می‌شد و
 * یادآورِ «ساعتِ امروز» ساعت ۰۱:۳۰ بامداد می‌رسید.
 *
 * ⚠️ فقط وقتی هنوز انتخابی نشده (`timezone = ''` و `timezone_chosen_at` خالی) — شرط در خودِ UPDATE
 * است، پس انتخابِ دستی هرگز بازنویسی نمی‌شود. مقدارِ نامعتبر هیچ کاری نمی‌کند.
 */
export async function adoptDeviceTimezone(actor: Actor, value: string): Promise<boolean> {
  const timezone = normalizeTimezone(value);
  if (!timezone) return false;
  const rows = await db.update(users).set({ timezone, updatedAt: new Date() })
    .where(and(eq(users.id, actor.id), eq(users.timezone, ''), isNull(users.timezoneChosenAt)))
    .returning({ id: users.id });
  return rows.length > 0;
}

/* ------------------------------------------------------------------ *
 * تلگرام
 * ------------------------------------------------------------------ */

/**
 * ساختِ پیوندِ اتصال.
 *
 * ⚠️ توکن **تصادفیِ رمزنگارانه** است و هر بار از نو ساخته می‌شود: هر کسی که
 * توکن را داشته باشد می‌تواند اعلان‌های این کاربر را به چتِ خودش وصل کند، پس
 * توکنِ قابلِ‌حدس یعنی ربودنِ اعلان.
 */
export async function startTelegramLink(actor: Actor): Promise<string | null> {
  if (!(await botToken())) return null;

  // ⚠️ نیم ساعت عمر دارد — `telegramLinkTokenFresh` (۲.۵۷.۰).
  const token = makeTelegramLinkToken(randomBytes(18).toString('hex'));
  await db.update(users).set({ telegramLinkToken: token, updatedAt: new Date() })
    .where(eq(users.id, actor.id));

  return connectDeeplink(await botUsername(), token);
}

/** قطعِ اتصال — شناسهٔ چت و توکن هر دو پاک می‌شوند. */
export async function disconnectTelegram(actor: Actor) {
  await db.update(users)
    .set({ telegramChatId: '', telegramLinkToken: null, updatedAt: new Date() })
    .where(eq(users.id, actor.id));
}

/**
 * گره‌زدنِ یک چت به کاربر — از سمتِ وب‌هوکِ بات صدا زده می‌شود.
 * ⚠️ توکن پس از مصرف **باطل** می‌شود؛ توکنِ چندبارمصرف یعنی هر کسی که آن را
 * ببیند بعداً هم می‌تواند استفاده کند.
 */
export async function completeTelegramLink(token: string, chatId: string): Promise<boolean> {
  if (!token || !chatId || !telegramLinkTokenFresh(token)) return false;

  const rows = await db.select({ id: users.id }).from(users)
    .where(eq(users.telegramLinkToken, token));
  const user = rows[0];
  if (!user) return false;

  await db.update(users)
    // ⚠️ اتصالِ دوباره کانال را روشن می‌کند: کسی که خاموش کرده، قطع کرده و دوباره
    // وصل می‌کند انتظار دارد پیام بگیرد — نسخهٔ قبلی هم `telegram_off` را پاک می‌کرد.
    .set({ telegramChatId: chatId, telegramLinkToken: null, telegramOff: false, updatedAt: new Date() })
    .where(eq(users.id, user.id));
  return true;
}

/* ------------------------------------------------------------------ *
 * مشخصاتِ شرکت
 * ------------------------------------------------------------------ */

export interface CompanyInput {
  name: string;
  address: string;
  taxId: string;
  email: string;
  phone: string;
  website: string;
  bank: string;
  invoiceFooter: string;
  /** مالیات و شماره‌گذاریِ فاکتور (۳.۳۱.۰) — نیامده یعنی دست‌نخورده (ابزارِ MCP این‌ها را نمی‌فرستد). */
  invoicing?: {
    vatId: string; vatMode: string; vatRate: string; vatNote: string; pricesIncludeVat: boolean;
    invoicePrefix: string; invoiceStart: string; invoiceDueDays: string;
  };
  /** `undefined` = دست‌نخورده · `null` = بردار · عدد = همین فایل. */
  logoFileId?: number | null;
}

export const INVOICING_DEFAULTS = {
  vatId: '', vatMode: '' as const, vatRate: '0', vatNote: '', pricesIncludeVat: false,
  invoicePrefix: 'RE-', invoiceStart: 1, invoiceDueDays: 14,
};

export async function getCompany() {
  const rows = await db
    .select({
      name: company.name,
      address: company.address,
      taxId: company.taxId,
      email: company.email,
      phone: company.phone,
      website: company.website,
      bank: company.bank,
      invoiceFooter: company.invoiceFooter,
      vatId: company.vatId,
      vatMode: company.vatMode,
      vatRate: company.vatRate,
      vatNote: company.vatNote,
      pricesIncludeVat: company.pricesIncludeVat,
      invoicePrefix: company.invoicePrefix,
      invoiceStart: company.invoiceStart,
      invoiceDueDays: company.invoiceDueDays,
      logoFileId: company.logoFileId,
    })
    .from(company)
    .where(eq(company.id, 1));

  return rows[0] ?? {
    name: '', address: '', taxId: '', email: '', phone: '',
    website: '', bank: '', invoiceFooter: '', logoFileId: null, ...INVOICING_DEFAULTS,
  };
}

/**
 * ⚠️ `settings.manage`، نه فقط مالک: در نسخهٔ قبلی تبِ «اطلاعات شرکت» زیرِ
 * بود و حسابدار هم می‌توانست ذخیره‌اش کند — منطقی است، چون
 * همین مشخصات روی فاکتورهایی می‌نشیند که خودِ او صادر می‌کند.
 */
export async function saveCompany(actor: Actor, input: CompanyInput) {
  if (!can(actor, 'settings.manage')) throw new ForbiddenError('settings.manage');

  /**
   * ⚠️ `undefined` یعنی «دست نزن» و `null` یعنی «بردار»؛ دو معنیِ متفاوت.
   * اگر هر دو یکی بودند، هر ذخیرهٔ فرمِ مشخصات لوگو را پاک می‌کرد.
   */
  const logo = input.logoFileId === undefined ? {} : { logoFileId: input.logoFileId };

  const trim = (value: string, max = 300) => value.trim().slice(0, max);
  const inv = input.invoicing;
  const whole = (raw: string, fallback: number, min: number, max: number) => {
    const n = Number(cleanDecimal(raw) ?? Number.NaN);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : fallback;
  };
  const rate = inv ? Number(cleanDecimal(inv.vatRate) ?? (inv.vatRate.trim() === '' ? '0' : Number.NaN)) : 0;
  if (inv && (!(rate >= 0 && rate <= 100) || (inv.vatMode === 'standard' && rate <= 0))) throw new ForbiddenError('company.vat_rate');
  const invoicing = inv ? {
    vatId: trim(inv.vatId, 60),
    vatMode: VAT_MODES.includes(inv.vatMode as VatMode) ? (inv.vatMode as VatMode) : ('' as const),
    vatRate: rate.toFixed(2),
    vatNote: trim(inv.vatNote, 500),
    pricesIncludeVat: inv.pricesIncludeVat,
    invoicePrefix: trim(inv.invoicePrefix, 20),
    invoiceStart: whole(inv.invoiceStart, 1, 1, 1_000_000),
    invoiceDueDays: whole(inv.invoiceDueDays, 14, 0, 365),
  } : {};

  await db.insert(company).values({
    id: 1,
    name: trim(input.name),
    address: trim(input.address, 1000),
    taxId: trim(input.taxId, 60),
    email: trim(input.email, 200),
    phone: trim(input.phone, 60),
    // متنِ ساده، نه URL ِ اجباری — `https://` تحمیلی آدرس را روی فاکتور شلوغ می‌کند.
    website: trim(input.website, 200),
    bank: trim(input.bank, 1000),
    invoiceFooter: trim(input.invoiceFooter, 1000),
    ...invoicing,
    ...logo,
  }).onConflictDoUpdate({
    target: company.id,
    set: {
      name: trim(input.name),
      address: trim(input.address, 1000),
      taxId: trim(input.taxId, 60),
      email: trim(input.email, 200),
      phone: trim(input.phone, 60),
      website: trim(input.website, 200),
      bank: trim(input.bank, 1000),
      invoiceFooter: trim(input.invoiceFooter, 1000),
      updatedAt: new Date(),
      ...invoicing,
      ...logo,
    },
  });

  await db.insert(auditLog).values({
    actorType: 'user',
    actorId: actor.id,
    action: 'company.update',
    objectType: 'company',
    objectId: 1,
    after: { ...input, ...input.invoicing, invoicing: undefined },
  });
}

export { files };

/**
 * تکمیلِ اتصالِ تلگرام.
 *
 * ⚠️ **پولینگ، نه وب‌هوک.** نسخهٔ قبلی هم همین کار را می‌کند و دلیلش عملی است:
 * وب‌هوک آدرسِ عمومیِ HTTPS می‌خواهد و در نصبِ داخلی یا پشتِ VPN کار نمی‌کند.
 * `getUpdates` هر جایی جواب می‌دهد و فقط وقتی صدا زده می‌شود که کاربر خودش
 * دکمه را بزند — پس باری هم روی سرور نمی‌گذارد.
 *
 * ⚠️ تابعِ `completeTelegramLink` از قبل نوشته شده بود ولی **هیچ‌کس صدایش
 * نمی‌زد**: کاربر لینک را می‌گرفت، به بات پیام می‌داد، و هیچ اتفاقی
 * نمی‌افتاد. کلِ قابلیتِ تلگرام عملاً مرده بود.
 */
export type TelegramConnectResult =
  | { ok: true }
  | { ok: false; reason: 'no_token' | 'not_found' | 'taken' | 'network' };

export async function tryConnectTelegram(actor: Actor): Promise<TelegramConnectResult> {
  const token = await botToken();
  if (!token) return { ok: false, reason: 'no_token' };

  const [me] = await db.select({ linkToken: users.telegramLinkToken, chatId: users.telegramChatId })
    .from(users).where(eq(users.id, actor.id));
  // ⚠️ از ۲.۹.۰ خودِ ربات «/start» را می‌گیرد و وصل می‌کند (وب‌هوک/پولینگ)؛ در آن
  // حالت `getUpdates` چیزی ندارد (یا ۴۰۹ می‌دهد)، پس اول ببین وصل شده یا نه.
  if (!me?.linkToken && me?.chatId) return { ok: true };
  if (!me?.linkToken) return { ok: false, reason: 'not_found' };

  let updates: Array<{ message?: { text?: string; chat?: { id?: number; type?: string }; from?: { id?: number } } }>;
  try {
    const res = await fetch(
      `https://api.telegram.org/bot${token}/getUpdates?limit=100&timeout=0`,
      { signal: AbortSignal.timeout(15_000) },
    );
    const data = await res.json() as { ok?: boolean; result?: typeof updates };
    if (!data.ok || !Array.isArray(data.result)) return { ok: false, reason: 'network' };
    updates = data.result;
  } catch {
    return { ok: false, reason: 'network' };
  }

  // پیامی که کاربر به بات زده: «/start <token>».
  // ⚠️ فقط چتِ خصوصی (۳.۲۷.۰): کدی که در گروه فرستاده شود اعلان‌های شخصی و مالی را
  // به آن گروه نمی‌برد.
  const want = `/start ${me.linkToken}`;
  const hit = updates.find((u) => (u.message?.text ?? '').trim() === want && (u.message?.chat?.type ?? 'private') === 'private');
  const rawChat = hit?.message?.chat?.id ?? hit?.message?.from?.id;
  if (rawChat === undefined) return { ok: false, reason: 'not_found' };

  const chatId = String(rawChat).replace(/[^0-9]/g, '');
  if (chatId === '' || String(rawChat).startsWith('-')) return { ok: false, reason: 'not_found' };

  const result = await linkTelegramChat(me.linkToken, chatId);
  return result === 'ok' ? { ok: true } : { ok: false, reason: result };
}

/**
 * صاحبِ یک کدِ اتصال، پیش از وصل کردن (۳.۲۷.۰) — ربات اول می‌پرسد «به حسابِ X وصل شود؟».
 * ⚠️ بی این، کسی می‌توانست لینکِ اتصالِ خودش را برای همکاری بفرستد و با یک «Start»
 * تلگرامِ او را به حسابِ خودش ببندد. ایمیل نیمه‌پوشیده است.
 */
export async function peekTelegramLink(token: string): Promise<{ name: string; email: string } | null> {
  if (!token || !telegramLinkTokenFresh(token)) return null;
  const [owner] = await db.select({ name: users.name, email: users.email }).from(users)
    .where(and(eq(users.telegramLinkToken, token), isNull(users.deletedAt)));
  if (!owner) return null;
  const [local = '', domain = ''] = (owner.email ?? '').split('@');
  return { name: owner.name ?? '', email: local && domain ? `${local.slice(0, 1)}•••@${domain}` : '' };
}

/**
 * گره‌زدنِ چت به صاحبِ توکن — مشترکِ دکمهٔ پروفایل و «/start» ِ خودِ ربات.
 *
 * ⚠️ یک حسابِ تلگرام فقط به **یک** کاربر وصل می‌شود.
 * بدونِ این گارد، اعلان‌های مالیِ دو نفر در یک چت می‌نشست — یعنی نشتِ
 * اطلاعات، نه یک ناهماهنگیِ ساده. نسخهٔ قبلی هم صریحاً همین را نوشته.
 */
export async function linkTelegramChat(token: string, chatId: string): Promise<'ok' | 'not_found' | 'taken'> {
  if (!token || !chatId || !telegramLinkTokenFresh(token)) return 'not_found';
  const [owner] = await db.select({ id: users.id }).from(users).where(eq(users.telegramLinkToken, token));
  if (!owner) return 'not_found';
  const others = await db.select({ id: users.id })
    .from(users).where(eq(users.telegramChatId, chatId));
  if (others.some((u) => u.id !== owner.id)) return 'taken';
  return (await completeTelegramLink(token, chatId)) ? 'ok' : 'not_found';
}

/**
 * تغییرِ رمزِ **خودِ** کاربر — پورتِ صفحهٔ پروفایلِ سامانهٔ قبلی.
 *
 * ⚠️ رمزِ فعلی پرسیده می‌شود، حتی وقتی کاربر واردِ سیستم است: نشستِ
 * دزدیده‌شده نباید بتواند رمز را عوض کند و صاحبِ حساب را بیرون بگذارد.
 *
 * ⚠️ کاربری که هنوز رمزی ندارد (مدیر ساخته و رمز نگذاشته) بدونِ رمزِ
 * فعلی می‌تواند اولین رمزش را بگذارد — وگرنه در بن‌بست می‌ماند.
 */
export class PasswordError extends Error {
  constructor(readonly reason: 'wrong_current' | 'too_short' | 'too_common' | 'throttled') {
    super(reason);
    this.name = 'PasswordError';
  }
}

export async function changeMyPassword(
  actor: Actor,
  input: { current: string; next: string },
): Promise<void> {
  const policy = checkPasswordPolicy(input.next);
  if (!policy.ok) throw new PasswordError(policy.reason ?? 'too_short');

  const [me] = await db.select({ hash: users.passwordHash })
    .from(users).where(eq(users.id, actor.id));

  if (me?.hash) {
    // ⚠️ حدسِ رمز از نشستِ باز هم شمرده می‌شود (همان سقفِ ورود).
    const check = await verifyReauth(actor.id, me.hash, input.current);
    if (check === 'throttled') throw new PasswordError('throttled');
    if (check !== 'ok') throw new PasswordError('wrong_current');
  }

  await db.update(users)
    // ⚠️ نشست‌های دیگر (مثلاً کوکیِ دزدیده‌شده) همین‌جا باطل می‌شوند (۲.۵۷.۰).
    .set({ passwordHash: await hashPassword(input.next), sessionsValidAfter: wholeSecondNow(), updatedAt: new Date() })
    .where(eq(users.id, actor.id));
  // …و توکن‌های MCP، اتصال‌های وب و پیوندِ تلگرام هم.
  await revokeAllAccess(actor.id);

  await db.insert(auditLog).values({
    actorType: 'user',
    actorId: actor.id,
    action: 'profile.password',
    objectType: 'user',
    objectId: actor.id,
    before: null,
    // ⚠️ هرگز خودِ رمز یا هش در لاگ نمی‌رود — فقط اینکه عوض شد.
    after: { changed: true },
  });
}

/* ------------------------------------------------------------------ *
 * حسابِ کاربریِ خودم — پورتِ پنلِ «حساب» ِ داشبورد (نام، ایمیل، تلفن، تصویر)
 * ------------------------------------------------------------------ */

export class ProfileValidationError extends Error {
  constructor(readonly code: 'name' | 'email' | 'email_taken' | 'wrong_password' | 'password_needed' | 'throttled') {
    super(`profile invalid: ${code}`);
    this.name = 'ProfileValidationError';
  }
}

/** نامِ کاربری، تلفن و تصویر — برای تبِ «حساب کاربری». */
export async function getAccountInfo(actor: Actor) {
  const [row] = await db.select({ username: users.username, phone: users.phone, aiSensitive: users.aiSensitive })
    .from(users).where(eq(users.id, actor.id));
  const avatars = await avatarsFor([actor.id]);
  return {
    username: row?.username ?? null,
    phone: row?.phone ?? '',
    avatarFileId: avatars.get(actor.id) ?? null,
    /** اجازهٔ کارهای حساس به ربات (۲.۱۳.۰). */
    aiSensitive: row?.aiSensitive ?? false,
  };
}

/**
 * ویرایشِ نام/ایمیل/تلفنِ خود — پیش از این فقط مدیرِ اعضا می‌توانست.
 *
 * ⚠️ ایمیل باید معتبر و **مالِ حسابِ دیگری نباشد** (بی‌اعتنا به حروف) —
 * پورتِ گاردِ نسخهٔ قبلی؛ وگرنه کاربر می‌توانست ایمیلِ همکارش را بردارد.
 * نشانیِ صندوقِ شرکتیِ کسِ دیگری هم پذیرفته نیست: ورود و «فراموشیِ رمز» با آن
 * نشانی هم کار می‌کنند (`findUserByIdentifier`) و دو صاحب یعنی بازنشانی به صندوقِ غلط.
 *
 * ⚠️ ایمیل شناسهٔ ورود و مقصدِ بازنشانیِ رمز است: عوض‌کردنش با نشستِ دزدیده‌شده
 * یعنی تصاحبِ همیشگیِ حساب. پس **رمزِ فعلی** لازم است (پشتِ شمارندهٔ شکست)، و به
 * نشانیِ **قبلی** خبر می‌رود تا صاحبِ واقعی بفهمد.
 */
export async function updateMyProfile(
  actor: Actor,
  input: { name: string; email: string; phone: string; currentPassword?: string },
) {
  const name = input.name.trim();
  if (name === '') throw new ProfileValidationError('name');
  const email = input.email.trim().toLowerCase();

  const [me] = await db.select({ email: users.email, hash: users.passwordHash }).from(users).where(eq(users.id, actor.id));
  const previous = (me?.email ?? '').trim();
  const emailChanged = previous.toLowerCase() !== email;
  // ⚠️ قالبِ ایمیل فقط وقتی سنجیده می‌شود که عوض شده: ایمیلِ قدیمیِ ناجورِ یک حساب
  // نباید جلوی عوض‌کردنِ نام یا تلفن را بگیرد.
  if (emailChanged && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ProfileValidationError('email');

  if (emailChanged) {
    // کاربرِ بی‌رمز (فقط با تلگرام وارد شده) اول رمز می‌گذارد؛ وگرنه چیزی برای سنجش نیست.
    if (!me?.hash) throw new ProfileValidationError('password_needed');
    const check = await verifyReauth(actor.id, me.hash, input.currentPassword ?? '');
    if (check === 'throttled') throw new ProfileValidationError('throttled');
    if (check !== 'ok') throw new ProfileValidationError('wrong_password');

    const clash = await db.select({ id: users.id }).from(users)
      .where(sql`lower(${users.email}) = ${email}`);
    if (clash.some((c) => c.id !== actor.id)) throw new ProfileValidationError('email_taken');
    const corpOwner = await userIdByCompanyEmail(email);
    if (corpOwner !== null && corpOwner !== actor.id) throw new ProfileValidationError('email_taken');
  }

  await db.update(users).set({
    name,
    email,
    phone: input.phone.trim().slice(0, 40),
    updatedAt: new Date(),
  }).where(eq(users.id, actor.id));

  await db.insert(auditLog).values({
    actorType: 'user',
    actorId: actor.id,
    action: 'profile.account',
    objectType: 'user',
    objectId: actor.id,
    after: { name, email },
  });

  if (emailChanged && previous.includes('@')) {
    // ⚠️ خبر هرگز ذخیره را نمی‌شکند: بی SMTP یا با خطای ارسال، تغییر سرِ جایش می‌ماند.
    try {
      const { notifyEmailChanged } = await import('@/server/auth/reset-service');
      await notifyEmailChanged(previous, email);
    } catch (error) {
      console.error('[profile] email-change notice failed', error);
    }
  }
}

/**
 * فقط نام و تلفن — برای ابزارِ MCP / ربات.
 * ⚠️ ایمیل عمداً نیست: آن راه رمزِ فعلی ندارد (`updateMyProfile`).
 */
export async function updateMyNameAndPhone(actor: Actor, input: { name: string; phone: string }) {
  const name = input.name.trim();
  if (name === '') throw new ProfileValidationError('name');
  const phone = input.phone.trim().slice(0, 40);
  await db.update(users).set({ name, phone, updatedAt: new Date() }).where(eq(users.id, actor.id));
  await db.insert(auditLog).values({
    actorType: 'user',
    actorId: actor.id,
    action: 'profile.account',
    objectType: 'user',
    objectId: actor.id,
    after: { name },
  });
}

/**
 * «خروج از همهٔ دستگاه‌ها» — همهٔ نشست‌ها، توکن‌های MCP، اتصال‌های وب و پیوندِ
 * تلگرام بسته می‌شوند. نشستِ همین مرورگر را اکشن با کوکیِ تازه نگه می‌دارد.
 */
export async function signOutEverywhere(actor: Actor): Promise<void> {
  await revokeAllAccess(actor.id);
  await db.insert(auditLog).values({
    actorType: 'user',
    actorId: actor.id,
    action: 'auth.sign_out_all',
    objectType: 'user',
    objectId: actor.id,
  });
}

/**
 * یادآورهای تلگرام (۲.۱۴.۰): کدام یادآورِ خودکار در تلگرام بیاید و گزارشِ
 * صبحگاهی چه ساعتی. ⚠️ فقط انواعِ مجاز؛ ساعتِ نامعتبر = خاموش.
 */
export async function saveTelegramPrefs(
  actor: Actor,
  input: { briefAt: string; muted: string[]; prefs?: { off: string[]; quiet: { from: string; to: string } | null; evening: string } },
) {
  const allowed = new Set(['timer_running', 'no_timelog', 'meeting_soon', 'onboarding.overdue', 'brief']);
  const briefAt = /^([01]\d|2[0-3]):[0-5]\d$/.test(input.briefAt.trim()) ? input.briefAt.trim() : '';
  await db.update(users).set({
    briefAt,
    telegramMuted: [...new Set(input.muted.filter((m) => allowed.has(m)))],
    // ۲.۴۱.۰ — همان مهارِ ربات: دستهٔ ناشناخته، ساعتِ نامعتبر یا بازهٔ صفر دور ریخته می‌شود.
    ...(input.prefs ? { telegramPrefs: normalizePrefs(input.prefs) as unknown as Record<string, unknown> } : {}),
    updatedAt: new Date(),
  }).where(eq(users.id, actor.id));
}
