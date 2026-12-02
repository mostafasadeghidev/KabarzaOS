import { describe, expect, it } from 'vitest';
import { addMonths, billPeriods, itemAmount, itemDateError, periodRanges, type BillingConfig } from './billing';

const cfg = (over: Partial<BillingConfig> = {}): BillingConfig => ({
  amount: '200', interval: 'month', start: '2026-10-01', end: null, unitName: 'ساعت', unitRate: '10', ...over,
});

describe('addMonths', () => {
  it('keeps the original day, clamped to the month end', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-01-31', 2)).toBe('2026-03-31');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15');
  });
});

describe('periodRanges', () => {
  it('lists every period that has started, including the current one', () => {
    expect(periodRanges(cfg(), '2026-12-02')).toEqual([
      { start: '2026-10-01', end: '2026-10-31' },
      { start: '2026-11-01', end: '2026-11-30' },
      { start: '2026-12-01', end: '2026-12-31' },
    ]);
  });
  it('is empty before the contract starts', () => {
    expect(periodRanges(cfg(), '2026-09-30')).toEqual([]);
  });
  it('stops at the end date and trims the last period', () => {
    expect(periodRanges(cfg({ end: '2026-11-15' }), '2027-05-01')).toEqual([
      { start: '2026-10-01', end: '2026-10-31' },
      { start: '2026-11-01', end: '2026-11-15' },
    ]);
  });
  it('handles quarterly and yearly intervals', () => {
    expect(periodRanges(cfg({ interval: 'quarter' }), '2027-01-01').map((p) => p.start)).toEqual(['2026-10-01', '2027-01-01']);
    expect(periodRanges(cfg({ interval: 'year' }), '2027-09-30')).toEqual([{ start: '2026-10-01', end: '2027-09-30' }]);
  });
});

describe('billPeriods', () => {
  const items = [
    { id: 1, date: '2026-10-05', quantity: '8', amount: '80' },
    { id: 2, date: '2026-11-03', quantity: '15', amount: '150' },
    { id: 3, date: '2026-11-20', quantity: '10', amount: '100' },
  ];

  it('charges the minimum when usage is lower, and usage when it is higher', () => {
    const { periods, total } = billPeriods(cfg(), items, '2026-12-02');
    expect(periods.map((p) => [p.usage, p.charge])).toEqual([[80, 200], [250, 250], [0, 200]]);
    expect(total).toBe(650);
    expect(periods[2]!.current).toBe(true);
  });

  it('allocates payments to the oldest period first and reports credit', () => {
    const { periods, credit } = billPeriods(cfg(), items, '2026-12-02', 300);
    expect(periods.map((p) => [p.paid, p.remaining])).toEqual([[200, 0], [100, 150], [0, 200]]);
    expect(credit).toBe(0);
    expect(billPeriods(cfg(), items, '2026-12-02', 700).credit).toBe(50);
  });

  it('with a zero minimum bills usage only', () => {
    const { periods } = billPeriods(cfg({ amount: '0' }), items, '2026-12-02');
    expect(periods.map((p) => p.charge)).toEqual([80, 250, 0]);
  });
});

describe('itemAmount / itemDateError', () => {
  it('multiplies quantity by rate unless a manual amount is given', () => {
    expect(itemAmount('0.1', '3')).toBe('0.30');
    expect(itemAmount('8', '10')).toBe('80.00');
    expect(itemAmount('8', '10', '75')).toBe('75.00');
    expect(itemAmount('8', '10', '  ')).toBe('80.00');
  });
  it('rejects dates outside the contract', () => {
    expect(itemDateError(cfg({ end: '2026-12-31' }), '2026-09-30')).not.toBeNull();
    expect(itemDateError(cfg({ end: '2026-12-31' }), '2027-01-01')).not.toBeNull();
    expect(itemDateError(cfg(), '2026-10-01')).toBeNull();
    expect(itemDateError(cfg(), '2026-02-30')).not.toBeNull();
  });
});
