import { describe, it, expect } from 'vitest';
import { createFailureStore, gatedVerify, reauthKey } from '@/domain/auth/throttle';
import { checkPasswordPolicy, MIN_PASSWORD_LENGTH } from '@/domain/auth/password';
import { credentialStillValid, wholeSecondNow } from '@/domain/auth/session';
import { emailChangedMailLines, maskEmail } from '@/domain/auth/reset';
import {
  formatSetupCode, newSetupCode, normalizeSetupCode, secretMatches, SETUP_CODE_LENGTH, setupCodeMatches,
} from '@/domain/setup/setup-code';
import { loginSchema, LOGIN_IDENTIFIER_MAX, LOGIN_PASSWORD_MAX } from '@/app/login/schema';

/** ممیزیِ احراز هویت (۲۰۲۶-۱۲): نشست، تأییدِ دوبارهٔ رمز، سیاستِ رمز، کدِ نصب. */

describe('شمارندهٔ شکست — سقفِ کلیدها', () => {
  it('⚠️ رگبارِ کلیدهای ساختگی Map را بی‌نهایت بزرگ نمی‌کند', () => {
    const store = createFailureStore(1000, 50);
    for (let i = 0; i < 500; i++) store.recordFailure(`ip:10.0.${i}`, 0);
    expect(store.size()).toBeLessThanOrEqual(50);
    // تازه‌ترین کلید مانده، قدیمی‌ترین بیرون رفته.
    expect(store.recentFailures('ip:10.0.499', 10)).toBe(1);
    expect(store.recentFailures('ip:10.0.0', 10)).toBe(0);
  });

  it('کلیدهای کهنه پیش از بیرون‌انداختنِ تازه‌ها جارو می‌شوند', () => {
    const store = createFailureStore(1000, 3);
    store.recordFailure('a', 0);
    store.recordFailure('b', 0);
    store.recordFailure('c', 1500);
    store.recordFailure('c', 1600);
    // a و b بیرونِ پنجره‌اند؛ d جا می‌گیرد و c دست نمی‌خورد.
    store.recordFailure('d', 1700);
    expect(store.recentFailures('c', 1700)).toBe(2);
    expect(store.recentFailures('d', 1700)).toBe(1);
  });

  it('کلیدی که دوباره شکست می‌خورد به تهِ صف می‌رود و زود بیرون نمی‌افتد', () => {
    const store = createFailureStore(10_000, 2);
    store.recordFailure('old', 0);
    store.recordFailure('mid', 1);
    store.recordFailure('old', 2);
    store.recordFailure('new', 3);
    expect(store.recentFailures('old', 4)).toBe(2);
    expect(store.recentFailures('mid', 4)).toBe(0);
  });
});

describe('تأییدِ دوبارهٔ رمز (`gatedVerify`)', () => {
  it('⚠️ پس از سقف حتی رمزِ درست هم سنجیده نمی‌شود؛ موفقیت شمارنده را پاک می‌کند', async () => {
    const store = createFailureStore(1000);
    const key = reauthKey(7);
    expect(key).toBe('reauth:7');
    for (let i = 0; i < 3; i++) expect(await gatedVerify(store, key, async () => false, 3, 0)).toBe('wrong');

    let called = false;
    expect(await gatedVerify(store, key, async () => { called = true; return true; }, 3, 10)).toBe('throttled');
    expect(called).toBe(false);

    // پنجره گذشت ← دوباره سنجیده می‌شود.
    expect(await gatedVerify(store, key, async () => true, 3, 2000)).toBe('ok');
    expect(store.recentFailures(key, 2000)).toBe(0);
  });

  it('شمارندهٔ هر کاربر جداست', async () => {
    const store = createFailureStore(1000);
    await gatedVerify(store, reauthKey(1), async () => false, 1, 0);
    expect(await gatedVerify(store, reauthKey(1), async () => true, 1, 1)).toBe('throttled');
    expect(await gatedVerify(store, reauthKey(2), async () => true, 1, 1)).toBe('ok');
  });
});

describe('سیاستِ رمزِ تازه', () => {
  it('کمینهٔ ۱۰ نویسه', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(10);
    expect(checkPasswordPolicy('Ab3$kq9z!').reason).toBe('too_short');
    expect(checkPasswordPolicy('Ab3$kq9z!x').ok).toBe(true);
  });

  it('رمزهای پرتکرار (بی‌اعتنا به حروف) و یک‌نویسه‌ای رد می‌شوند', () => {
    for (const p of ['1234567890', 'QwertyUiop', 'Password123', '1q2w3e4r5t', 'zzzzzzzzzzzz']) {
      expect(checkPasswordPolicy(p).reason, p).toBe('too_common');
    }
    expect(checkPasswordPolicy('correct-horse-battery').ok).toBe(true);
  });
});

describe('توکن/اتصالِ ساخته‌شده پیش از «باطل از»', () => {
  it('⚠️ پیش از تغییرِ رمز رد، همان ثانیه و بعد پذیرفته', () => {
    const cutoff = wholeSecondNow(new Date('2026-12-01T10:00:00.700Z'));
    expect(credentialStillValid(new Date('2026-12-01T09:59:59.999Z'), cutoff)).toBe(false);
    expect(credentialStillValid(new Date('2026-12-01T10:00:00.100Z'), cutoff)).toBe(true);
    expect(credentialStillValid(new Date('2026-12-02T00:00:00Z'), cutoff)).toBe(true);
    expect(credentialStillValid(new Date(0), null)).toBe(true);
  });
});

describe('خبرِ تغییرِ ایمیلِ ورود', () => {
  it('نشانیِ تازه پوشیده در نامه می‌آید', () => {
    expect(maskEmail('ali@example.com')).toBe('a***@example.com');
    expect(maskEmail('bad')).toBe('***');
    const t = (k: string, p?: Record<string, string | number>) =>
      k.replace(/\{(\w+)\}/g, (_, n: string) => String(p?.[n] ?? ''));
    const mail = emailChangedMailLines({ site: 'Kz', newEmail: 'new@x.io' }, t);
    expect(mail.subject).toContain('Kz');
    expect(mail.body).toContain('n***@x.io');
    expect(mail.body).not.toContain('new@x.io');
  });
});

describe('کدِ نصب', () => {
  it('تصادفی، با طولِ ثابت و بی نویسه‌های گیج‌کننده', () => {
    const a = newSetupCode();
    expect(a).toHaveLength(SETUP_CODE_LENGTH);
    expect(a).toMatch(/^[A-HJKMNP-Z2-9]+$/);
    expect(newSetupCode()).not.toBe(a);
  });

  it('خط تیره، فاصله و حروفِ کوچک نادیده؛ کدِ غلط یا خالی رد', () => {
    const code = 'ABCDEFGHJKMNPQRSTUVW';
    expect(formatSetupCode(code)).toBe('ABCD-EFGH-JKMN-PQRS-TUVW');
    expect(normalizeSetupCode(' abcd-efgh ')).toBe('ABCDEFGH');
    expect(setupCodeMatches('abcd-efgh-jkmn-pqrs-tuvw', code)).toBe(true);
    expect(setupCodeMatches('ABCD-EFGH-JKMN-PQRS-TUVX', code)).toBe(false);
    expect(setupCodeMatches('', code)).toBe(false);
    expect(setupCodeMatches('x', '')).toBe(false);
  });

  it('رازِ سرآیندِ مسیرِ نصب: زمان‌ثابت، و رازِ خالی هرگز', () => {
    expect(secretMatches('s3cret', 's3cret')).toBe(true);
    expect(secretMatches('s3cre', 's3cret')).toBe(false);
    expect(secretMatches('', '')).toBe(false);
  });
});

describe('سقفِ طولِ فرمِ ورود', () => {
  it('⚠️ شناسه و رمزِ بیش از سقف پیش از argon2 رد می‌شوند', () => {
    expect(loginSchema.safeParse({ email: 'a'.repeat(LOGIN_IDENTIFIER_MAX), password: 'x' }).success).toBe(true);
    expect(loginSchema.safeParse({ email: 'a'.repeat(LOGIN_IDENTIFIER_MAX + 1), password: 'x' }).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'ali', password: 'p'.repeat(LOGIN_PASSWORD_MAX) }).success).toBe(true);
    expect(loginSchema.safeParse({ email: 'ali', password: 'p'.repeat(LOGIN_PASSWORD_MAX + 1) }).success).toBe(false);
  });
});
