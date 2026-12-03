import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * «کدِ نصب» — منطقِ خالص (ساختن، نمایش، سنجش). نگه‌داری‌اش در `server/setup/setup-code.ts`.
 *
 * الفبای ۳۱تایی بی نویسه‌های گیج‌کننده (0/O، 1/I/L): کد از لاگ خوانده و دستی تایپ می‌شود.
 * ۲۰ نویسه ≈ ۱۰۰ بیت — حدس‌زدنش بی‌معناست، پس شمارندهٔ شکست لازم نیست.
 */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const SETUP_CODE_LENGTH = 20;

export function newSetupCode(): string {
  const bytes = randomBytes(SETUP_CODE_LENGTH);
  let out = '';
  // ⚠️ ۳۱ نویسه و بایتِ ۰..۲۵۵: باقی‌ماندهٔ ساده کمی سوگیری دارد؛ برای این کار بی‌اهمیت است.
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

/** «ABCD-EFGH-…» برای لاگ. */
export function formatSetupCode(code: string): string {
  return normalizeSetupCode(code).match(/.{1,4}/g)?.join('-') ?? '';
}

/** فاصله، خط تیره و حروفِ کوچک نادیده — کاربر از لاگ هر جور کپی کند. */
export function normalizeSetupCode(code: string): string {
  return code.replace(/[\s-]/g, '').toUpperCase();
}

/** سنجشِ زمان‌ثابت (روی هشِ هر دو، تا طولِ متفاوت هم چیزی لو ندهد). */
export function setupCodeMatches(given: string, expected: string): boolean {
  const a = normalizeSetupCode(given);
  const b = normalizeSetupCode(expected);
  if (a === '' || b === '') return false;
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** مقایسهٔ زمان‌ثابتِ دو راز (سرآیندِ مسیرِ نصب) — طولِ متفاوت = نادرست. */
export function secretMatches(given: string, expected: string): boolean {
  if (expected === '') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
