import 'server-only';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { formatSetupCode, newSetupCode, setupCodeMatches } from '@/domain/setup/setup-code';

/**
 * «کدِ نصب» — قفلِ یک‌بارمصرفِ ویزاردِ نصب و بازگردانیِ پیش از نصب.
 *
 * ⚠️ پیش از این تنها قفلِ ویزارد «هیچ کاربری نیست» بود: هر کسی که نشانیِ سرورِ تازه را
 * پیش از صاحبش باز می‌کرد مالک می‌شد، یا پشتیبانِ خودش را (با حساب‌های خودش) جای
 * دیتابیس می‌گذاشت. حالا کد فقط در **لاگِ کانتینر** و فایلِ `setup_code` روی والیوم
 * است — یعنی فقط کسی که به خودِ سرور دسترسی دارد.
 *
 * - کد هنگامِ اولین نیاز (نبودِ کاربر) ساخته و یک بار در هر فرایند در لاگ چاپ می‌شود.
 * - `SETUP_CODE` در محیط بر فایل مقدم است (استقرارِ خودکار).
 * - پس از نصب یا آغازِ بازگردانی پاک می‌شود (یک‌بارمصرف).
 * - ⚠️ در حالتِ توسعه (NODE_ENV ≠ production) کد ساخته نمی‌شود و اگر نبود، نیاز هم
 *   نیست — راه‌اندازیِ محلی نشکند. فقط اگر کسی دستی ساخته باشد سنجیده می‌شود.
 */

const FILE = () => path.join(/*turbopackIgnore: true*/ process.env.SECRET_DIR || '/app/data', 'setup_code');

const isProd = () => process.env.NODE_ENV === 'production';

/** یک بار چاپ در هر فرایند — پس از راه‌اندازیِ دوباره هم در لاگِ تازه پیدا شود. */
const printed = globalThis as typeof globalThis & { __kbzSetupCodePrinted?: boolean };

async function readFileCode(): Promise<string | null> {
  try {
    const raw = (await fs.readFile(/*turbopackIgnore: true*/ FILE(), 'utf8')).trim();
    return raw || null;
  } catch {
    return null;
  }
}

function announce(code: string): void {
  if (printed.__kbzSetupCodePrinted) return;
  printed.__kbzSetupCodePrinted = true;
  console.log(`[setup] setup code: ${formatSetupCode(code)}  (also in ${FILE()})`);
}

/**
 * کدِ فعلی — در production اگر نبود ساخته می‌شود. null یعنی «کدی لازم نیست» (فقط توسعه).
 * ⚠️ فقط وقتی صدا زده شود که هنوز کاربری نیست؛ صدازننده این را می‌سنجد.
 */
export async function ensureSetupCode(): Promise<string | null> {
  const fromEnv = (process.env.SETUP_CODE ?? '').trim();
  if (fromEnv) return fromEnv;
  const existing = await readFileCode();
  if (existing) {
    if (isProd()) announce(existing);
    return existing;
  }
  if (!isProd()) return null;

  const code = newSetupCode();
  await fs.mkdir(/*turbopackIgnore: true*/ path.dirname(FILE()), { recursive: true });
  // ⚠️ wx: اگر فرایندِ دیگری هم‌زمان ساخته، همان را بخوان نه اینکه رویش بنویسی.
  try {
    await fs.writeFile(/*turbopackIgnore: true*/ FILE(), code, { mode: 0o600, flag: 'wx' });
  } catch {
    const raced = await readFileCode();
    if (raced) {
      announce(raced);
      return raced;
    }
    throw new Error('setup code could not be written');
  }
  announce(code);
  return code;
}

/** آیا ویزارد کد می‌خواهد؟ (برای نشان‌دادنِ فیلد) */
export async function setupCodeRequired(): Promise<boolean> {
  return (await ensureSetupCode()) !== null;
}

/** سنجشِ کد (زمان‌ثابت). بی کد در توسعه = پذیرفته. */
export async function checkSetupCode(given: string): Promise<boolean> {
  const expected = await ensureSetupCode();
  if (expected === null) return true;
  return setupCodeMatches(given, expected);
}

/** مصرفِ کد — پس از نصب یا آغازِ بازگردانی. خطا بی‌صدا: نبودنِ فایل یعنی کارش تمام است. */
export async function consumeSetupCode(): Promise<void> {
  await fs.rm(/*turbopackIgnore: true*/ FILE(), { force: true }).catch(() => undefined);
}
