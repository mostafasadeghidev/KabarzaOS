/**
 * تنظیماتِ سامانه — پورتِ آرایهٔ نسخهٔ قبلی
 * (`Admin\، شاخهٔ `save_settings`).
 *
 * ⚠️ هر مقدار **مهار** می‌شود، نه اینکه هرچه در فرم بود ذخیره شود. نسخهٔ قبلی هم
 * همین کار را می‌کند و دلیلش عملیاتی است: فاصلهٔ ضربانِ دلخواه (مثلاً ۱ ثانیه)
 * روی سرور خودش می‌شود حمله. پس هر عددِ خارج از فهرستِ مجاز به پیش‌فرض
 * برمی‌گردد — نه خطا، تا فرمِ نیمه‌درست کلِ تنظیمات را زمین نزند.
 *
 * گزینه‌هایی که عمداً **منتقل نشده‌اند** (وابسته به سامانهٔ قبلی، نه به قابلیت):
 * · `dashboard_page` / `dashboard_layout` — انتخابِ برگهٔ سامانهٔ قبلی و قالبِ آن.
 * · `login_gate` — کلِ KabarzaOS پشتِ ورود است؛ حالتِ «سایتِ عمومی» ندارد.
 * · `cpt_menu` — منویِ CPT ِ سامانهٔ قبلی.
 * این‌ها در docs/PARITY-CHECKLIST.md هم ثبت شده‌اند.
 */

import {
  IDLE_CHOICES, OFFLINE_CHOICES, PING_CHOICES, PRESENCE_DEFAULTS,
} from '@/domain/people/presence';
import { DEFAULT_LOCALE, isLocale, type Locale } from '@/i18n/config';

/** ثانیه — همان مقادیرِ `Messages::PULSE_*` و `CHATPOLL_*`. */
export const PULSE_CHOICES = [30, 45, 60, 120] as const;
export const CHATPOLL_CHOICES = [5, 7, 10, 15] as const;

/**
 * سقف‌های دستیارِ تلگرام (۲.۳۵.۰) — دقیقه و تعدادِ عکس. فهرستِ بسته، نه عددِ آزاد:
 * هر دقیقهٔ صدا و هر عکس از سهمیهٔ هوشِ مصنوعیِ خودِ کاربر کم می‌کند و ویدیوی
 * بلند وقتِ سرور را می‌گیرد.
 */
export const AI_VOICE_CHOICES = [1, 3, 5, 10, 15, 30] as const;
export const AI_MEDIA_CHOICES = [5, 10, 15, 30, 60] as const;
export const AI_FRAMES_CHOICES = [12, 24, 36, 48] as const;

/** بیشینهٔ نگهداریِ پیام‌ها — نسخهٔ قبلی روی ۳۶۵ روز مهار می‌کند. */
export const MAX_PURGE_DAYS = 365;

export interface SystemConfig {
  /** نامِ برند؛ روی فاکتور و سربرگ می‌نشیند. */
  brandName: string;
  /**
   * زبانِ پیش‌فرضِ پنل — پورتِ `default_locale`.
   *
   * ⚠️ این زبانِ کسانی است که **خودشان انتخابی نکرده‌اند**؛ انتخابِ کاربر
   * همیشه بالاتر می‌نشیند (R-I18N-14).
   */
  defaultLocale: Locale;
  /** ۰ = شنبه … ۶ = جمعه. */
  weekStart: number;
  /**
   * منطقهٔ زمانیِ **سامانه** (IANA) — پورتِ منطقهٔ سایتِ نسخهٔ قبلی: ساعتِ
   * ارسالِ گزارشِ روزانه و «امروز» ِ آن با همین سنجیده می‌شود. خالی یعنی
   * مقدارِ محیط (`APP_TIMEZONE`) و در نبودش UTC.
   */
  timezone: string;
  /** حضورِ زنده روشن است؟ */
  presenceEnabled: boolean;
  presencePing: number;
  presenceIdle: number;
  presenceOffline: number;
  /** پاک‌سازیِ خودکارِ پیام‌های قدیمی؛ ۰ = هرگز. */
  msgPurgeDays: number;
  /** پیامِ مستقیم بینِ اعضا (۲.۶۵.۰) — کارفرما هرگز در آن نیست. */
  memberDmEnabled: boolean;
  pulseEnabled: boolean;
  pulseInterval: number;
  /** اعلانِ فوری روی گوشی و کامپیوتر (Web Push، ۲.۵۶.۰). */
  pushEnabled: boolean;
  chatPollEnabled: boolean;
  chatPollInterval: number;
  /**
   * «تیمِ من» برای مدیرِ کل — با همهٔ دفاتر، بی‌آنکه مدیرِ دفتری باشد.
   * ⚠️ پیش‌فرض خاموش: تا کسی روشنش نکند، فقط مدیرِ دفتر این منو را می‌بیند.
   */
  ownerTeamView: boolean;
  /**
   * آنبوردینگِ نقش‌محور. ⚠️ پیش‌فرض خاموش: تا کسی روشنش نکند نه منو دارد، نه
   * چک‌لیستی ساخته می‌شود. خاموش‌کردن داده را پاک نمی‌کند؛ فقط پنهانش می‌کند.
   */
  onboardingEnabled: boolean;
  /**
   * دستیارِ هوشِ مصنوعیِ ربات (۳.۲۷.۰). خاموش = ربات فقط با دکمه‌ها و دستورها کار می‌کند و
   * هیچ پیام، ویس، عکس یا ویدیویی به ارائه‌دهندهٔ بیرونی نمی‌رود؛ اتصال‌های کاربران پاک نمی‌شوند.
   * پیش‌فرض روشن — رفتارِ قبلی.
   */
  aiBotEnabled: boolean;
  /** سقفِ ویسی که کاربر خودش به دستیار می‌فرستد (دقیقه). */
  aiVoiceMinutes: number;
  /** سقفِ ویدیو، Loom و ویسِ نقل‌شده (دقیقه) — بیشتر از آن کوتاه یا رد می‌شود. */
  aiMediaMinutes: number;
  /** بیشترینِ عکسِ صحنه از هر ویدیو. */
  aiVideoFrames: number;
  /**
   * نامِ کوتاهِ مینی‌اپ در BotFather (۲.۴۰.۰) — دکمه‌های پیامِ گروه با لینکِ
   * `t.me/<ربات>/<این نام>` داخلِ تلگرام باز می‌شوند. خالی = همان لینکِ مرورگر.
   */
  telegramAppName: string;
}

export const DEFAULT_SYSTEM: SystemConfig = {
  brandName: '',
  defaultLocale: DEFAULT_LOCALE,
  weekStart: 0,
  timezone: '',
  presenceEnabled: true,
  presencePing: PRESENCE_DEFAULTS.ping,
  presenceIdle: PRESENCE_DEFAULTS.idleAfter,
  presenceOffline: PRESENCE_DEFAULTS.offlineAfter,
  msgPurgeDays: 0,
  memberDmEnabled: true,
  pulseEnabled: true,
  pulseInterval: 45,
  pushEnabled: true,
  chatPollEnabled: true,
  chatPollInterval: 7,
  ownerTeamView: false,
  onboardingEnabled: false,
  aiBotEnabled: true,
  aiVoiceMinutes: 3,
  aiMediaMinutes: 15,
  aiVideoFrames: 24,
  telegramAppName: '',
};

function fromChoices(value: unknown, choices: readonly number[], fallback: number): number {
  const n = Number(value);
  return choices.includes(n) ? n : fallback;
}

/** منطقهٔ نامعتبر ذخیره نمی‌شود — گزارشِ روزانه با منطقهٔ خراب هرگز شلیک نمی‌کرد. */
function zone(value: unknown): string {
  const v = String(value ?? '').trim();
  if (v === '') return '';
  try { new Intl.DateTimeFormat('en', { timeZone: v }); return v; } catch { return ''; }
}

/** نامِ کوتاهِ مینی‌اپ — همان قاعدهٔ BotFather؛ «t.me/bot/crm» هم پذیرفته و `crm` برداشته می‌شود. */
function appName(value: unknown): string {
  const v = String(value ?? '').trim().replace(/^https?:\/\//, '').split(/[/?#]/).filter(Boolean);
  const name = (/^t\.me$/i.test(v[0] ?? '') ? v[2] : v[0]) ?? '';
  return /^[A-Za-z0-9_]{3,64}$/.test(name) ? name : '';
}

function bool(value: unknown, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  // ⚠️ نسخهٔ قبلی رشتهٔ '0' را خاموش می‌داند؛ در JS ‏'0' ِ خام truthy است.
  if (value === '0' || value === 0 || value === false) return false;
  if (value === '1' || value === 1 || value === true) return true;
  return fallback;
}

/** مقدارِ امن — هر ورودیِ نامعتبر به پیش‌فرض برمی‌گردد. */
export function normalizeSystem(input: Partial<Record<keyof SystemConfig, unknown>>): SystemConfig {
  const week = Number(input.weekStart);

  return {
    brandName: String(input.brandName ?? '').trim().slice(0, 120),
    // ⚠️ زبانِ ناشناخته به پیش‌فرض برمی‌گردد، نه اینکه ذخیره شود: مقدارِ
    // بی‌ترجمه یعنی کاربرانی که انتخابی نکرده‌اند رابطِ خالی می‌بینند.
    defaultLocale: isLocale(String(input.defaultLocale ?? ''))
      ? (String(input.defaultLocale) as Locale)
      : DEFAULT_SYSTEM.defaultLocale,
    weekStart: Number.isInteger(week) && week >= 0 && week <= 6 ? week : DEFAULT_SYSTEM.weekStart,
    timezone: zone(input.timezone),
    presenceEnabled: bool(input.presenceEnabled, DEFAULT_SYSTEM.presenceEnabled),
    presencePing: fromChoices(input.presencePing, PING_CHOICES, DEFAULT_SYSTEM.presencePing),
    presenceIdle: fromChoices(input.presenceIdle, IDLE_CHOICES, DEFAULT_SYSTEM.presenceIdle),
    presenceOffline: fromChoices(
      input.presenceOffline, OFFLINE_CHOICES, DEFAULT_SYSTEM.presenceOffline,
    ),
    // ⚠️ مهار در **هر دو** سو: عددِ منفی یعنی «همه را پاک کن».
    msgPurgeDays: Math.max(0, Math.min(MAX_PURGE_DAYS, Math.trunc(Number(input.msgPurgeDays) || 0))),
    memberDmEnabled: bool(input.memberDmEnabled, DEFAULT_SYSTEM.memberDmEnabled),
    pulseEnabled: bool(input.pulseEnabled, DEFAULT_SYSTEM.pulseEnabled),
    pushEnabled: bool(input.pushEnabled, DEFAULT_SYSTEM.pushEnabled),
    pulseInterval: fromChoices(input.pulseInterval, PULSE_CHOICES, DEFAULT_SYSTEM.pulseInterval),
    chatPollEnabled: bool(input.chatPollEnabled, DEFAULT_SYSTEM.chatPollEnabled),
    chatPollInterval: fromChoices(
      input.chatPollInterval, CHATPOLL_CHOICES, DEFAULT_SYSTEM.chatPollInterval,
    ),
    ownerTeamView: bool(input.ownerTeamView, DEFAULT_SYSTEM.ownerTeamView),
    onboardingEnabled: bool(input.onboardingEnabled, DEFAULT_SYSTEM.onboardingEnabled),
    aiBotEnabled: bool(input.aiBotEnabled, DEFAULT_SYSTEM.aiBotEnabled),
    aiVoiceMinutes: fromChoices(input.aiVoiceMinutes, AI_VOICE_CHOICES, DEFAULT_SYSTEM.aiVoiceMinutes),
    aiMediaMinutes: fromChoices(input.aiMediaMinutes, AI_MEDIA_CHOICES, DEFAULT_SYSTEM.aiMediaMinutes),
    aiVideoFrames: fromChoices(input.aiVideoFrames, AI_FRAMES_CHOICES, DEFAULT_SYSTEM.aiVideoFrames),
    telegramAppName: appName(input.telegramAppName),
  };
}
