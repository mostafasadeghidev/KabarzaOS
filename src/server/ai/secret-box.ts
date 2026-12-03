import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * رمزگذاریِ رازهای ذخیره‌شده در دیتابیس (کلیدِ هوشِ مصنوعی، رمزِ SMTP، رمزِ حساب‌ها،
 * توکن‌ها…) — AES-256-GCM.
 *
 * ⚠️ دو نسل:
 *  · `v2:<keyId>:<iv>:<tag>:<body>` (base64url) — با کلیدِ جدای `DATA_KEY`.
 *    docker-entrypoint.sh بارِ اول آن را تصادفی می‌سازد و روی والیومِ app_data با
 *    مجوزِ 600 نگه می‌دارد؛ پشتیبان هم آن را می‌برد و می‌آورد. `keyId` اثرانگشتِ
 *    کوتاهِ کلید است تا معلوم باشد هر مُهر با کدام کلید بسته شده — و مُهرِ کلیدِ
 *    ناشناس به‌جای خطای مبهم، null بدهد.
 *  · `v1.<iv>.<tag>.<body>` — قالبِ قدیم با کلیدِ مشتق از `AI_KEY_SECRET` یا
 *    `SESSION_SECRET`. فقط **خوانده** می‌شود تا داده‌های موجود باز شوند؛ هر رازی که
 *    دوباره ذخیره شود با v2 مُهر می‌شود، و `resealAll` (server/system/reseal) همه را
 *    یک‌جا به v2 می‌برد.
 *
 * ⚠️ چرا جدا از SESSION_SECRET: پیش از این یک راز هم نشست را امضا می‌کرد و هم کلیدِ
 * همهٔ رازها بود؛ عوض‌کردنِ رازِ نشست (مثلاً پس از نشت) همهٔ رازهای ذخیره‌شده را
 * بی‌صدا غیرقابلِ‌خواندن می‌کرد، و نشتِ آن هر دو را با هم لو می‌داد.
 *
 * ⚠️ بی `DATA_KEY` (محیطِ توسعه یا استقرارِ بی entrypoint) همچنان v1 مُهر می‌شود —
 * پس هیچ استقرارِ فعلی‌ای نمی‌شکند.
 *
 * API ِ `seal`/`open` عمداً همان قبلی است؛ همهٔ سازنده‌ها از همین دو استفاده می‌کنند.
 */

const MIN = 32;

/** کلیدِ قدیم (v1). */
function legacyKey(): Buffer {
  const secret = process.env.AI_KEY_SECRET || process.env.SESSION_SECRET;
  if (!secret || secret.length < MIN) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('SESSION_SECRET (or AI_KEY_SECRET) must be set (32+ chars) in production');
    }
    return createHash('sha256').update('dev-only-ai-key-secret').digest();
  }
  return createHash('sha256').update(`kabarza-ai-key|${secret}`).digest();
}

interface DataKey { id: string; key: Buffer }

/** کلیدِ نو (v2)، یا null اگر `DATA_KEY` تنظیم نیست. */
export function currentDataKey(): DataKey | null {
  const raw = process.env.DATA_KEY ?? '';
  if (raw.length < MIN) return null;
  return {
    // ۸ نویسهٔ هگز: برای تشخیص بس است و چیزی از خودِ کلید لو نمی‌دهد (هش با برچسبِ جدا).
    id: createHash('sha256').update(`kabarza-data-key-id|${raw}`).digest('hex').slice(0, 8),
    key: createHash('sha256').update(`kabarza-data-key|${raw}`).digest(),
  };
}

function encrypt(key: Buffer, plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64url'), tag: cipher.getAuthTag().toString('base64url'), body: body.toString('base64url') };
}

function decrypt(key: Buffer, iv: string, tag: string, body: string): string | null {
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function seal(plain: string): string {
  const dk = currentDataKey();
  if (dk) {
    const { iv, tag, body } = encrypt(dk.key, plain);
    return ['v2', dk.id, iv, tag, body].join(':');
  }
  const { iv, tag, body } = encrypt(legacyKey(), plain);
  return ['v1', iv, tag, body].join('.');
}

/** بازکردن؛ رازِ عوض‌شده، کلیدِ ناشناس یا متنِ دست‌کاری‌شده ← null، نه پرتاب. */
export function open(sealed: string): string | null {
  if (typeof sealed !== 'string') return null;
  if (sealed.startsWith('v2:')) {
    const [, id, iv, tag, body] = sealed.split(':');
    const dk = currentDataKey();
    if (!dk || id !== dk.id || !iv || !tag || body === undefined) return null;
    return decrypt(dk.key, iv, tag, body);
  }
  const [v, iv, tag, body] = sealed.split('.');
  if (v !== 'v1' || !iv || !tag || body === undefined) return null;
  let key: Buffer;
  try {
    key = legacyKey();
  } catch {
    return null;
  }
  return decrypt(key, iv, tag, body);
}

/** شبیهِ یک مُهرِ secret-box است (نه هر متنی که با v1 شروع شود). */
export function looksSealed(value: string): boolean {
  return /^v1\.[\w-]+\.[\w-]+\.[\w-]*$/.test(value) || /^v2:[0-9a-f]{8}:[\w-]+:[\w-]+:[\w-]*$/.test(value);
}

/**
 * مُهرِ تازه با کلیدِ فعلی، اگر لازم است؛ وگرنه null.
 * لازم = مُهرِ قدیم (v1) یا v2 با کلیدی دیگر — و فقط وقتی که هم `DATA_KEY` هست و هم مُهر
 * با کلیدهای در دسترس باز می‌شود. مُهری که باز نمی‌شود دست نمی‌خورد (داده از بین نمی‌رود).
 */
export function resealed(sealed: string): string | null {
  const dk = currentDataKey();
  if (!dk || !looksSealed(sealed)) return null;
  if (sealed.startsWith(`v2:${dk.id}:`)) return null;
  const plain = open(sealed);
  return plain === null ? null : seal(plain);
}
