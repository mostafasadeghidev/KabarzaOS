import { redirect } from 'next/navigation';
import { isInstalled } from '@/server/setup/service';
import { publicBrand } from '@/server/setup/public-brand';
import { PublicShell } from '@/components/public-shell';
import { LoginForm } from './login-form';
import { pageTitle } from '@/i18n/page-title';
import { safeNextPath } from '@/domain/auth/next-path';
import { publicTurnstileSiteKey } from '@/server/settings/turnstile-service';

export const generateMetadata = pageTitle('ورود به حساب');

/**
 * ⚠️ پیامِ بالای فرم در نگاشتِ `_MESSAGES` (۳.۲۰.۳) — فرم آن را با `t(notice)` ترجمه
 * می‌کند و استخراج‌گرِ کلیدها نگاشت را می‌بیند. لفظِ درجا در پراپ دیده نمی‌شد و پس از
 * «بازنشانیِ رمز» در صفحهٔ انگلیسی فارسی می‌ماند.
 */
const LOGIN_MESSAGES = { reset: 'رمزِ تازه ذخیره شد؛ اکنون وارد شوید.' };

/**
 * ⚠️ روی نصبِ تازه، به‌جای فرمِ ورود ویزارد باز می‌شود. بدونِ این، کاربر
 * صفحهٔ ورودی می‌دید که هیچ حسابی برایش وجود ندارد و راهی هم به نصب
 * نداشت — مگر اینکه آدرسِ `/setup` را حدس بزند.
 */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reset?: string; next?: string }> }) {
  if (!(await isInstalled())) redirect('/setup');
  const [{ reset, next }, brand, turnstileSiteKey] = await Promise.all([searchParams, publicBrand(), publicTurnstileSiteKey()]);
  return (
    <PublicShell brand={brand}>
      <LoginForm notice={reset === '1' ? LOGIN_MESSAGES.reset : undefined} next={safeNextPath(next) === '/' ? undefined : safeNextPath(next)} turnstileSiteKey={turnstileSiteKey} />
    </PublicShell>
  );
}

export const dynamic = 'force-dynamic';
