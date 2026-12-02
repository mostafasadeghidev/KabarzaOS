import { describe, expect, it } from 'vitest';
import { addMonths, baseFor, billPeriods, itemAmount, itemDateError, nextHistory, nextPeriodStart, periodRanges, type BillingConfig } from './billing';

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

describe('amount history (3.22.0)', () => {
  it('a raise applies only from the next period', () => {
    const history = nextHistory(cfg(), '250', '2026-12-02', 'next');
    expect(history).toEqual([{ before: '2027-01-01', amount: '200' }]);
    const { periods, total } = billPeriods(cfg({ amount: '250', history }), [], '2027-01-05');
    expect(periods.map((p) => p.base)).toEqual([200, 200, 200, 250]);
    expect(total).toBe(850);
  });
  it('keeps the first old amount when changed twice in one period', () => {
    const first = nextHistory(cfg(), '250', '2026-12-02', 'next');
    const second = nextHistory(cfg({ amount: '250', history: first }), '300', '2026-12-20', 'next');
    expect(second).toEqual([{ before: '2027-01-01', amount: '200' }]);
  });
  it('stacks changes across periods', () => {
    const first = nextHistory(cfg(), '250', '2026-11-10', 'next');
    const second = nextHistory(cfg({ amount: '250', history: first }), '300', '2026-12-10', 'next');
    const { periods } = billPeriods(cfg({ amount: '300', history: second }), [], '2027-01-05');
    expect(periods.map((p) => p.base)).toEqual([200, 200, 250, 300]);
  });
  it('a correction rewrites every period', () => {
    expect(nextHistory(cfg({ history: [{ before: '2026-12-01', amount: '100' }] }), '250', '2026-12-02', 'all')).toEqual([]);
  });
  it('no history before the contract starts or when the amount is unchanged', () => {
    expect(nextHistory(cfg({ start: '2027-01-01' }), '250', '2026-12-02', 'next')).toEqual([]);
    expect(nextHistory(cfg(), '200.00', '2026-12-02', 'next')).toEqual([]);
  });
  it('an ended contract keeps its past amounts', () => {
    const history = nextHistory(cfg({ end: '2026-11-30' }), '250', '2026-12-02', 'next');
    expect(history).toEqual([{ before: '2027-01-01', amount: '200' }]);
    expect(baseFor({ amount: '250', history }, '2026-11-01')).toBe(200);
  });
  it('extending an ending contract with a new amount bills the new amount after the old end', () => {
    const old = cfg({ amount: '100', start: '2026-01-01', end: '2026-12-31' });
    const history = nextHistory(old, '200', '2026-12-02', 'next');
    const { periods } = billPeriods({ ...old, amount: '200', end: '2027-12-31', history }, [], '2027-02-10');
    expect(periods.map((p) => p.base).slice(-3)).toEqual([100, 200, 200]);
  });
  it('nextPeriodStart', () => {
    expect(nextPeriodStart(cfg(), '2026-12-02')).toBe('2027-01-01');
    expect(nextPeriodStart(cfg({ interval: 'quarter' }), '2026-12-02')).toBe('2027-01-01');
    expect(nextPeriodStart(cfg({ end: '2026-12-31' }), '2026-12-02')).toBeNull();
  });
});
