/**
 * سهمیهٔ آپلودِ تکه‌ای برای هر کاربر.
 *
 * ⚠️ پیش از این فقط «۲۰ جلسهٔ باز» بود و حجمِ روزانه سقفی نداشت: هر کاربرِ واردشده
 * (کارفرما هم) می‌توانست هر روز ده‌ها گیگابایت به فضای ذخیرهٔ شرکت بریزد. حالا
 * جلسه‌های باز و حجمِ ۲۴ ساعتِ گذشته (فایل‌های تمام‌شده + جلسه‌های باز) هر دو سقف دارند.
 * کارفرما سقفِ کمتری دارد؛ مالک بی‌سقف است.
 */

const GB = 1024 ** 3;

export interface UploadQuota {
  /** حداکثرِ جلسه‌های بازِ هم‌زمان. */
  maxOpen: number;
  /** حداکثرِ بایت در ۲۴ ساعت؛ `null` = بی‌سقف. */
  dailyBytes: number | null;
}

export function uploadQuotaFor(roles: readonly string[]): UploadQuota {
  if (roles.includes('owner')) return { maxOpen: 20, dailyBytes: null };
  // کسی که فقط کارفرماست (نه عضو).
  if (roles.includes('client') && !roles.includes('member')) return { maxOpen: 2, dailyBytes: 1 * GB };
  return { maxOpen: 5, dailyBytes: 5 * GB };
}

/**
 * جلسهٔ تازه با این اندازه مجاز است؟
 * `usedBytes` = حجمِ فایل‌های ۲۴ ساعتِ گذشته + اندازهٔ اعلام‌شدهٔ جلسه‌های بازِ همین کاربر.
 */
export function checkUploadQuota(
  quota: UploadQuota,
  input: { open: number; usedBytes: number; size: number },
): 'too_many' | 'daily_quota' | null {
  if (input.open >= quota.maxOpen) return 'too_many';
  if (quota.dailyBytes !== null && input.usedBytes + input.size > quota.dailyBytes) return 'daily_quota';
  return null;
}
