import { describe, expect, it } from 'vitest';
import {
  arrivedFromRate, companyFeeShares, isRateInverted, netAfterFee, rateFromArrived,
} from './transfer-fee';

describe('هزینهٔ انتقالِ بینِ حساب‌ها', () => {
  it('۱۰۰۰ با ۱۰٪ ← ۹۰۰؛ بی‌هزینه یا درصدِ نامعتبر همان مبلغ', () => {
    expect(netAfterFee(1000, 10)).toBe(900);
    expect(netAfterFee(1000, 0)).toBe(1000);
    expect(netAfterFee(1000, 100)).toBe(1000);
    expect(netAfterFee(0, 10)).toBeNull();
    expect(netAfterFee(Number.NaN, 10)).toBeNull();
  });

  it('نرخ و مبلغِ رسیده از هم درمی‌آیند، در هر دو جهت', () => {
    expect(arrivedFromRate(900, 322222.22, false)).toBe(289999998);
    expect(rateFromArrived(900, 290000000, false)).toBe(322222.22);
    // تومان به یورو: «۱ یورو = ۲۰۰٬۰۰۰ تومان»
    expect(isRateInverted(0.000005)).toBe(true);
    expect(arrivedFromRate(200000000, 200000, true)).toBe(1000);
    expect(rateFromArrived(200000000, 1000, true)).toBe(200000);
    // یورو به دلار و پوند
    expect(arrivedFromRate(900, 1.1, false)).toBe(990);
    expect(rateFromArrived(900, 774, false)).toBe(0.86);
    expect(arrivedFromRate(900, 0, false)).toBeNull();
  });
});

describe('سهمِ شرکت از هزینهٔ انتقال', () => {
  const transfer = (id: number, date: string, feeEur: number, toAccountId = 2) => ({ id, date, toAccountId, feeEur });
  const member = (id: number, date: string, feeEur: number, accountId = 2) => ({ id, date, accountId, feeEur });

  it('بی‌پرداختِ عضو، کلِ هزینه مالِ شرکت است', () => {
    expect(companyFeeShares([transfer(1, '2026-01-01', 100)], [])).toEqual(new Map([[1, 100]]));
  });

  it('کسرِ عضو از همان هزینه کم می‌شود، از قدیمی‌ترین', () => {
    const shares = companyFeeShares(
      [transfer(1, '2026-01-01', 100), transfer(2, '2026-02-01', 50)],
      [member(9, '2026-02-10', 120)],
    );
    expect(shares).toEqual(new Map([[1, 0], [2, 30]]));
  });

  it('کسرِ پیش از انتقال یا از حسابِ دیگر چیزی کم نمی‌کند؛ هرگز منفی نمی‌شود', () => {
    const shares = companyFeeShares(
      [transfer(1, '2026-01-10', 100)],
      [member(7, '2026-01-09', 60), member(8, '2026-02-01', 60, 3)],
    );
    expect(shares).toEqual(new Map([[1, 100]]));
    expect(companyFeeShares([transfer(1, '2026-01-01', 10)], [member(2, '2026-01-01', 99)])).toEqual(new Map([[1, 0]]));
  });
});
