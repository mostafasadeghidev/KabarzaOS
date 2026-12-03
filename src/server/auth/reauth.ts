import 'server-only';
import { createFailureStore, gatedVerify, reauthKey, type GatedResult } from '@/domain/auth/throttle';
import { verifyPassword } from '@/domain/auth/password';

/**
 * «تأییدِ دوبارهٔ رمز» در نشستِ باز — تغییرِ رمز، تغییرِ ایمیل، دانلودِ پشتیبان.
 *
 * ⚠️ یک شمارندهٔ مشترک برای هر کاربر (`reauth:<id>`): حدس‌زدن از یک صفحه سهمِ
 * صفحهٔ دیگر را هم می‌خورد. همان پنجره و سقفِ ورود (۱۰ شکست در ۱۵ دقیقه).
 */
const store = createFailureStore();

export async function verifyReauth(userId: number, hash: string, password: string): Promise<GatedResult> {
  return gatedVerify(store, reauthKey(userId), () => verifyPassword(hash, password));
}
