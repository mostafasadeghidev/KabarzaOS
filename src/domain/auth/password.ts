/**
 * رمز عبور — argon2id.
 *
 * ⚠️ نکتهٔ مهاجرت (DATA-MODEL.md): هشِ رمزهای سامانهٔ قبلی منتقل **نمی‌شود**.
 * سامانهٔ قبلی از phpass استفاده می‌کند؛ آوردنش یعنی وارد کردنِ یک الگوریتمِ
 * قدیمی به سیستمِ جدید. کاربران در مهاجرت رمزشان را بازنشانی می‌کنند.
 */

import { hash, verify } from '@node-rs/argon2';

/** پارامترها طبقِ توصیهٔ OWASP برای argon2id. */
const OPTIONS = {
  memoryCost: 19456, // 19 MiB
  timeCost: 2,
  outputLen: 32,
  parallelism: 1,
} as const;

export async function hashPassword(plain: string): Promise<string> {
  return hash(plain, OPTIONS);
}

/** بررسیِ رمز. هرگز throw نمی‌کند — هشِ خراب یعنی «نادرست». */
export async function verifyPassword(hashed: string, plain: string): Promise<boolean> {
  try {
    return await verify(hashed, plain, OPTIONS);
  } catch {
    return false;
  }
}

export interface PasswordPolicy {
  ok: boolean;
  reason?: 'too_short' | 'too_common';
}

/** کمینهٔ طولِ رمزِ **تازه** (۱۰ نویسه). ⚠️ رمزهای فعلی معتبر می‌مانند: ورود این را نمی‌سنجد. */
export const MIN_PASSWORD_LENGTH = 10;

/**
 * رمزهای پرتکرار که هرگز پذیرفته نمی‌شوند — از فهرست‌های عمومیِ رمزهای لورفته،
 * فقط آن‌هایی که به ۱۰ نویسه می‌رسند (کوتاه‌ترها را طول رد می‌کند).
 * مقایسه بی‌اعتنا به حروف است.
 */
const COMMON = new Set([
  '1234567890', '0123456789', '12345678910', '123456789a', 'a123456789', '1234567890a',
  '1q2w3e4r5t', '1q2w3e4r5t6y', 'q1w2e3r4t5', 'qwertyuiop', 'qwerty1234', 'qwerty12345',
  'qwerty123456', '1qaz2wsx3edc', 'zaq12wsxcde3', 'asdfghjkl1', 'zxcvbnm123', 'asdf123456',
  'password12', 'password123', 'password1234', 'password!1', 'p@ssw0rd12', 'p@ssword123',
  'passw0rd123', 'admin12345', 'admin123456', 'administrator', 'adminadmin', 'welcome123',
  'welcome1234', 'letmein123', 'iloveyou12', 'iloveyou123', 'football123', 'baseball123',
  'superman123', 'princess123', 'sunshine123', 'monkey12345', 'dragon1234', 'master1234',
  'abc1234567', 'abcd123456', 'abcdefghij', 'aaaaaaaaaa', '1111111111', '0000000000',
  '1212121212', '1122334455', '9876543210', '0987654321', '5555555555', '7777777777',
  'changeme123', 'trustno1234', 'qazwsxedcrfv', 'test123456', 'testtest12', 'computer123',
  'internet123', 'samsung123', 'google1234', 'whatever123', 'freedom123', 'starwars123',
  'kabarza123', 'kabarzaos1',
]);

export function checkPasswordPolicy(plain: string): PasswordPolicy {
  if (plain.length < MIN_PASSWORD_LENGTH) return { ok: false, reason: 'too_short' };
  const lower = plain.toLowerCase();
  // یک نویسهٔ تکراری («aaaaaaaaaaaa») به هر طولی پرتکرار است.
  if (COMMON.has(lower) || /^(.)\1+$/.test(lower)) return { ok: false, reason: 'too_common' };
  return { ok: true };
}
