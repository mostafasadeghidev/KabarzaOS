/**
 * رازِ نشست (`SESSION_SECRET`) — یک‌جا برای امضای نشست، رازِ وب‌هوکِ تلگرام و پیوندِ
 * دانلودِ پشتیبان.
 *
 * ⚠️ ماژولِ سبک و بی‌وابستگی: `instrumentation` (رانرِ تلگرام) هم لازمش دارد و نباید
 * کوکی/دیتابیس را با خودش بکشد.
 *
 * ⚠️ در production نبودن یا کوتاهی‌اش **خطا** است، نه رشتهٔ ثابت/خالی: پیش از این
 * رازِ وب‌هوک با «dev-only-secret» و امضای دانلودِ پشتیبان با رشتهٔ خالی ساخته می‌شد —
 * یعنی هر کسی می‌توانست آن‌ها را بسازد. entrypoint ِ کانتینر همیشه می‌سازدش.
 */
export function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('SESSION_SECRET must be set (32+ chars) in production');
    }
    return 'dev-only-secret-not-for-production-use';
  }
  return secret;
}
