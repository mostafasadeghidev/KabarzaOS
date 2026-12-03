import { createHmac } from 'node:crypto';
import { sessionSecret } from '@/server/session-secret';

/**
 * رازِ سرآیندِ وب‌هوکِ ربات — از رازِ نشست و توکنِ ربات؛ با عوض‌شدنِ توکن
 * عوض می‌شود. ⚠️ ماژولِ جدا و سبک: `instrumentation` هم لازمش دارد و نباید
 * کلِ سرویس‌ها را با خودش بکشد.
 */
export function webhookSecret(botToken: string): string {
  // ⚠️ بی SESSION_SECRET در production خطا (نه رازِ ثابتِ قابلِ حدس) — `sessionSecret`.
  const secret = sessionSecret();
  return createHmac('sha256', secret).update(`telegram-webhook|${botToken}`).digest('base64url');
}
