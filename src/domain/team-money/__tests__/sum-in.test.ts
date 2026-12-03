import { describe, expect, it } from 'vitest';
import { sumIn } from '../payments';
import type { RateRow, RateSource } from '../../currency/rates';

const EUR = 1, IRT = 2, USD = 3;
const rows: RateRow[] = [{ fromCurrencyId: EUR, toCurrencyId: IRT, rate: '1000000', effectiveDate: '2026-01-01' }];
const source: RateSource = {
  find: (from, to) => rows.find((r) => r.fromCurrencyId === from && r.toCurrencyId === to) ?? null,
};

describe('sumIn — یک «مانده» همه‌جا (ممیزیِ ۲۰۲۶-۱۲)', () => {
  it('ارزهای مختلف به ارزِ هدف تبدیل می‌شوند، نه جمعِ خام', () => {
    const total = sumIn(source, [
      { amount: '100', currencyId: EUR },
      { amount: '50000000', currencyId: IRT },
    ], EUR);
    expect(total).toBeCloseTo(150, 6);
  });

  it('تسویه‌شده بر اسمی مقدم است', () => {
    expect(sumIn(source, [{ amount: '90000000', currencyId: IRT, amountSettled: '80', settledCurrencyId: EUR }], EUR)).toBe(80);
  });

  it('نبودِ نرخ: عددِ اسمی، نه صفر — مثلِ contractBalance', () => {
    expect(sumIn(source, [{ amount: '70', currencyId: USD }], EUR)).toBe(70);
  });

  it('بی‌ارزِ هدف: مبلغِ تسویه‌شده یا اسمی', () => {
    expect(sumIn(source, [{ amount: '70', currencyId: USD, amountSettled: '60', settledCurrencyId: EUR }], null)).toBe(60);
  });
});
