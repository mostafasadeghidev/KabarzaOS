import { describe, expect, it } from 'vitest';
import {
  balanceOf, eurRecomputable, fromUnits, installmentFromEntry, optionalPositiveAmount,
  splitSumMatches, toUnits, transferLegEditBlocked, ENTRY_GUARD_ERRORS, EntryGuardError,
} from '../entry-guards';

describe('optionalPositiveAmount — مبلغِ تسویه و مبلغِ واقعیِ حساب', () => {
  it('خالی یعنی «نوشته نشده»', () => {
    expect(optionalPositiveAmount('')).toBeNull();
    expect(optionalPositiveAmount('  ')).toBeNull();
    expect(optionalPositiveAmount(null)).toBeNull();
    expect(optionalPositiveAmount(undefined)).toBeNull();
  });

  it('عددِ مثبت با حداکثر چهار رقمِ اعشار پذیرفته می‌شود', () => {
    expect(optionalPositiveAmount('80')).toBe('80');
    expect(optionalPositiveAmount(' 12.3456 ')).toBe('12.3456');
  });

  it('صفر، منفی، حرف، نمایی و اعشارِ زیاد رد می‌شود', () => {
    for (const bad of ['0', '0.0000', '-5', 'abc', '1e3', '12.34567', '5.', '.5']) {
      expect(optionalPositiveAmount(bad)).toBe(false);
    }
  });
});

describe('toUnits / balanceOf — بی‌خطای شناور', () => {
  it('10.10 + 20.20 − 30.30 دقیقاً صفر است', () => {
    expect(balanceOf('10.10', '20.20', '30.30')).toBe('0.0000');
    expect(balanceOf('300.3', '0', String(100.1 + 200.2))).toBe('0.0000');
  });

  it('مانده‌های بزرگِ تومانی دقت را از دست نمی‌دهند', () => {
    expect(balanceOf('9007199254740.9931', '0.0001', '0')).toBe('9007199254740.9932');
  });

  it('ورودیِ نمایی و منفی', () => {
    expect(toUnits('5.68e-14')).toBe(0n);
    expect(toUnits('-1.23456')).toBe(-12346n);
    expect(fromUnits(-12346n)).toBe('-1.2346');
  });
});

describe('splitSumMatches — جمعِ سهم‌ها', () => {
  it('۰٫۱ + ۰٫۲ با ۰٫۳ می‌خواند', () => {
    expect(splitSumMatches(['0.1', '0.2'], '0.3')).toBe(true);
  });
  it('رواداریِ ۰٫۰۱ مرزی است', () => {
    expect(splitSumMatches(['50', '50.01'], '100')).toBe(true);
    expect(splitSumMatches(['50', '50.02'], '100')).toBe(false);
  });
});

describe('transferLegEditBlocked — لِگِ انتقال به‌تنهایی', () => {
  const leg = { amount: '100.0000', entryDate: '2026-11-01', currencyId: 1, direction: 'out' };
  it('شرح/دسته عوض شود (مبلغ همان) آزاد است', () => {
    expect(transferLegEditBlocked(leg, { ...leg, amount: '100' })).toBe(false);
  });
  it('مبلغ، تاریخ، ارز یا جهت قفل است', () => {
    expect(transferLegEditBlocked(leg, { ...leg, amount: '90' })).toBe(true);
    expect(transferLegEditBlocked(leg, { ...leg, entryDate: '2026-11-02' })).toBe(true);
    expect(transferLegEditBlocked(leg, { ...leg, currencyId: 2 })).toBe(true);
    expect(transferLegEditBlocked(leg, { ...leg, direction: 'in' })).toBe(true);
  });
});

describe('installmentFromEntry — قسطِ کارکرد پس از ویرایشِ ردیفِ دفتر', () => {
  it('«از طلب کم شود» به ارزِ کارکرد اولویت دارد', () => {
    expect(installmentFromEntry({ amount: '5000000', currencyId: 2, amountSettled: '80', settledCurrencyId: 1 }, 1)).toBe('80');
  });
  it('بی‌تسویه و هم‌ارز: مبلغِ خودِ ردیف', () => {
    expect(installmentFromEntry({ amount: '120', currencyId: 1, amountSettled: null, settledCurrencyId: null }, 1)).toBe('120');
  });
  it('ارزِ دیگر بی‌تسویه: دست نمی‌خورد (null)، تبدیلِ حدسی نمی‌سازیم', () => {
    expect(installmentFromEntry({ amount: '120', currencyId: 2, amountSettled: null, settledCurrencyId: null }, 1)).toBeNull();
    expect(installmentFromEntry({ amount: '120', currencyId: 1, amountSettled: '5', settledCurrencyId: 3 }, 1)).toBeNull();
  });
});

describe('eurRecomputable — بازمحاسبهٔ یورو دورهٔ بسته را دست نمی‌زند', () => {
  it('بی‌قفل همه بازمحاسبه می‌شوند', () => {
    expect(eurRecomputable('2020-01-01', '10', null)).toBe(true);
  });
  it('پیش از قفل و روزِ قفل نه؛ بعد از قفل بله', () => {
    expect(eurRecomputable('2026-06-30', '10', '2026-06-30')).toBe(false);
    expect(eurRecomputable('2026-01-01', '10', '2026-06-30')).toBe(false);
    expect(eurRecomputable('2026-07-01', '10', '2026-06-30')).toBe(true);
  });
  it('یوروی صفر یا خالی همیشه بازمحاسبه می‌شود', () => {
    expect(eurRecomputable('2026-01-01', '0', '2026-06-30')).toBe(true);
    expect(eurRecomputable('2026-01-01', '0.0000', '2026-06-30')).toBe(true);
    expect(eurRecomputable('2026-01-01', null, '2026-06-30')).toBe(true);
  });
});

describe('پیام‌های خطا', () => {
  it('هر کد پیامِ فارسیِ روشن دارد', () => {
    for (const code of Object.keys(ENTRY_GUARD_ERRORS) as Array<EntryGuardError['code']>) {
      expect(ENTRY_GUARD_ERRORS[code].length).toBeGreaterThan(10);
      expect(new EntryGuardError(code).code).toBe(code);
    }
  });
});
