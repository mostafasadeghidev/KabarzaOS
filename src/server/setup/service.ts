import { asc, desc, eq, sql as raw } from 'drizzle-orm';
import { db } from '@/db/client';
import { accounts, currencies, offices, userRoles, users } from '@/db/schema';
import { hashPassword, checkPasswordPolicy } from '@/domain/auth/password';
import { isValidUsername, normalizeIdentifier } from '@/domain/auth/login';
import { isRestoring } from './restore';
import { consumeSetupCode } from './setup-code';

/**
 * نصبِ اولیه — ساختِ مالکِ اول روی دیتابیسِ خالی.
 *
 * قفل‌ها: «هیچ کاربری وجود ندارد» + **کدِ نصب** (ویزارد؛ `setup-code.ts`) یا رازِ
 * سرآیند (مسیرِ API). ⚠️ پیش از کدِ نصب هر کسی که نشانیِ سرورِ تازه را زودتر از
 * صاحبش باز می‌کرد مالک می‌شد. بعد از اولین کاربر، این مسیر برای همیشه بسته است.
 */

export type SetupFailure =
  | 'already_installed'
  | 'name_required'
  | 'email_invalid'
  | 'email_taken'
  | 'username_invalid'
  | 'username_taken'
  | 'password_too_short'
  | 'password_too_common'
  | 'password_mismatch';

export class SetupError extends Error {
  constructor(readonly reason: SetupFailure) {
    super(reason);
    this.name = 'SetupError';
  }
}

/** کلیدِ قفلِ مشورتیِ نصب (عددِ دلبخواهِ ثابت؛ با قفل‌های دیگرِ برنامه یکی نیست). */
const SETUP_LOCK_KEY = 74_210_001;

/** آیا سامانه از قبل نصب شده؟ (حتی یک کاربر = بله) */
export async function isInstalled(): Promise<boolean> {
  const rows = await db.select({ n: raw<number>`count(*)::int` }).from(users);
  return (rows[0]?.n ?? 0) > 0;
}

export interface SetupInput {
  firstName: string;
  lastName: string;
  email: string;
  username: string;
  password: string;
  passwordRepeat: string;
}

/**
 * ساختِ مالک. شناسهٔ بازگشتی برای ورودِ خودکار به‌کار می‌رود.
 *
 * ⚠️ ترتیبِ بررسی‌ها عمدی است: اول «نصب شده؟» تا هیچ اعتبارسنجیِ دیگری
 * نتواند از وجود یا نبودِ داده چیزی لو بدهد.
 */
export async function installOwner(input: SetupInput): Promise<number> {
  // ⚠️ وسطِ بازگردانی از پشتیبان هنوز کاربری نیست، ولی دیتابیس در حالِ جایگزینی است.
  if (isRestoring() || await isInstalled()) throw new SetupError('already_installed');

  const firstName = input.firstName.trim();
  const lastName = input.lastName.trim();
  if (firstName === '') throw new SetupError('name_required');

  const email = normalizeIdentifier(input.email);
  // اعتبارسنجیِ ساده و عمدی: یک @ با متن در دو طرف و یک نقطه در دامنه.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new SetupError('email_invalid');

  const username = normalizeIdentifier(input.username);
  if (!isValidUsername(username)) throw new SetupError('username_invalid');
  // ⚠️ نامِ کاربری نباید شکلِ ایمیل داشته باشد، وگرنه می‌شود با نامِ
  // کاربریِ «a@b.com» حسابِ دیگری را در ورود مبهم کرد.
  if (username.includes('@')) throw new SetupError('username_invalid');

  if (input.password !== input.passwordRepeat) throw new SetupError('password_mismatch');
  const policy = checkPasswordPolicy(input.password);
  if (!policy.ok) {
    throw new SetupError(policy.reason === 'too_common' ? 'password_too_common' : 'password_too_short');
  }

  const fullName = lastName === '' ? firstName : `${firstName} ${lastName}`;

  return db.transaction(async (tx) => {
    /*
     * ⚠️ قفلِ سراسری پیش از شمارش: در READ COMMITTED دو نصبِ هم‌زمان هر دو «صفر کاربر»
     * می‌دیدند و با ایمیل/نامِ کاربریِ متفاوت **دو مالک** می‌ساختند (شاخصِ یکتا فقط
     * تکرارِ همان ایمیل را می‌گیرد). قفلِ تراکنشی با پایانِ تراکنش خودش آزاد می‌شود.
     */
    await tx.execute(raw`select pg_advisory_xact_lock(${SETUP_LOCK_KEY})`);
    // دوباره داخلِ تراکنش و پشتِ قفل: نفرِ دوم اینجا کاربرِ نفرِ اول را می‌بیند.
    const guard = await tx.select({ n: raw<number>`count(*)::int` }).from(users);
    if ((guard[0]?.n ?? 0) > 0) throw new SetupError('already_installed');

    const [row] = await tx.insert(users).values({
      name: fullName,
      email,
      username,
      passwordHash: await hashPassword(input.password),
    }).returning({ id: users.id });

    await tx.insert(userRoles).values({ userId: row!.id, role: 'owner' });
    await seedStarterOffice(tx);
    return row!.id;
  }).then(async (id) => {
    // کدِ نصب یک‌بارمصرف است.
    await consumeSetupCode();
    return id;
  });
}

/** نامِ دفترِ آغازین — مدیر بعداً از تنظیمات عوضش می‌کند. */
export const STARTER_OFFICE_NAME = 'دفتر مرکزی';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * دفترِ آغازین + حسابِ پیش‌فرضش — پورتِ بخشِ دفترِ `Activator`: نصبِ تازه
 * باید دست‌کم یک دفتر و یک حساب داشته باشد تا دفترِ کل چیزی برای ثبت داشته
 * باشد (حساب، نه دفتر، واحدِ واقعیِ دفترِ کل است). حساب هم‌نامِ دفتر، کاری،
 * و به ارزِ پیش‌فرضِ شرکت است.
 *
 * ⚠️ فقط وقتی هیچ دفتر و هیچ حسابی نیست — نصبی که داده‌اش را از جای دیگر
 * آورده (ایمپورت پیش از نصب) دفترِ اضافه نمی‌گیرد. ساختِ دفتر از تنظیمات
 * حساب نمی‌سازد؛ نسخهٔ قبلی هم نمی‌ساخت.
 */
async function seedStarterOffice(tx: Tx): Promise<void> {
  const [officeCount, accountCount] = await Promise.all([
    tx.select({ n: raw<number>`count(*)::int` }).from(offices),
    tx.select({ n: raw<number>`count(*)::int` }).from(accounts),
  ]);
  if ((officeCount[0]?.n ?? 0) > 0 || (accountCount[0]?.n ?? 0) > 0) return;

  // ارزِ پیش‌فرض؛ اگر نشانه نخورده بود، اولین ارزِ فعال (مهاجرتِ ۰۰۱۸ می‌کاردشان).
  const [currency] = await tx.select({ id: currencies.id }).from(currencies)
    .where(eq(currencies.isActive, true))
    .orderBy(desc(currencies.isDefault), asc(currencies.id))
    .limit(1);
  if (!currency) return;

  const [office] = await tx.insert(offices).values({
    name: STARTER_OFFICE_NAME,
    defaultCurrencyId: currency.id,
    isActive: true,
  }).returning({ id: offices.id });
  await tx.insert(accounts).values({
    name: STARTER_OFFICE_NAME,
    type: 'business',
    officeId: office!.id,
    currencyId: currency.id,
    isActive: true,
    sortOrder: 0,
  });
}
