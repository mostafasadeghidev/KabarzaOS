import { describe, it, expect } from 'vitest';
import {
  hasMoneyActivity,
  paidDisplay,
  paymentStatus, remaining, summarizeProject, rowValueIn, contractBalance, teamSummary,
  outstandingTotal, requestableAmount, assertRequestAllowed,
  markPaid, unpaidWorkExcludingRequested, RequestValidationError,
  type RequestRow,
} from './payments';
import type { RateRow, RateSource } from '../currency/rates';

const EUR = 1, USD = 2;
const rates: RateSource = {
  find: (f, t) => {
    const rows: RateRow[] = [{ fromCurrencyId: USD, toCurrencyId: EUR, rate: '0.9', effectiveDate: '2026-01-01' }];
    return rows.find((r) => r.fromCurrencyId === f && r.toCurrencyId === t) ?? null;
  },
};

describe('R-TEAM-02 — وضعیتِ سه‌حالته با اپسیلون', () => {
  it('بدونِ پرداخت', () => expect(paymentStatus('0', '1000')).toBe('unpaid'));
  it('پرداختِ ناقص', () => expect(paymentStatus('400', '1000')).toBe('partial'));
  it('پرداختِ کامل', () => expect(paymentStatus('1000', '1000')).toBe('paid'));
  it('توافقِ صفر با پرداخت = تسویه، نه جزئی', () => expect(paymentStatus('50', '0')).toBe('paid'));

  it('⚠️ جمعِ اعشاری نباید مانعِ «تمام‌شدن» شود', () => {
    // سه پرداختِ ۳۳.۳۳۳ در برابرِ ۱۰۰
    const paid = 33.333 * 3; // 99.999
    expect(paymentStatus(String(paid), '100')).toBe('paid');
  });
});

describe('R-TEAM-03 — باقی‌مانده هیچ‌وقت منفی نیست', () => {
  it('اضافه‌پرداخت صفر می‌شود، نه منفی', () => {
    expect(remaining('100', '120')).toBe(0);
  });
  it('باقی‌ماندهٔ عادی', () => expect(remaining('100', '40')).toBe(60));
});

describe('R-TEAM-04 — بدهیِ کارفرما = قیمت + هزینهٔ قابلِ صورتحساب', () => {
  it('هزینهٔ قابلِ صورتحساب به بدهی اضافه می‌شود', () => {
    const s = summarizeProject('1000', '200', '0');
    expect(s.totalDue).toBe(1200);
    expect(s.status).toBe('unpaid');
  });

  it('پرداختِ کاملِ قیمت ولی نه هزینه‌ها = ناقص', () => {
    expect(summarizeProject('1000', '200', '1000').status).toBe('partial');
  });
});

describe('R-TEAM-01 — ⚠️ مبلغِ تسویه‌شده بر مبلغِ اسمی مقدم است', () => {
  it('تسویه‌شده در همان ارز مستقیم برمی‌گردد', () => {
    expect(rowValueIn(rates, { amount: '100', currencyId: EUR, amountSettled: '95', settledCurrencyId: EUR }, EUR)).toBe('95');
  });

  it('بدونِ تسویه، مبلغِ اسمی استفاده می‌شود', () => {
    expect(rowValueIn(rates, { amount: '100', currencyId: EUR }, EUR)).toBe('100');
  });

  it('تسویه‌شده در ارزِ دیگر تبدیل می‌شود', () => {
    expect(rowValueIn(rates, { amount: '100', currencyId: EUR, amountSettled: '100', settledCurrencyId: USD }, EUR)).toBe('90.0');
  });
});

describe('R-TEAM-05 — ترازِ قرارداد در ارزِ قرارداد', () => {
  it('ارزِ قرارداد: اولین ردیفِ ارزدار، وگرنه ارزِ پروژه', () => {
    expect(contractBalance({ memberRows: [{ agreed: '100', currencyId: null }], payouts: [], projectCurrencyId: EUR, source: rates }).currencyId).toBe(EUR);
    expect(contractBalance({ memberRows: [{ agreed: '100', currencyId: USD }], payouts: [], projectCurrencyId: EUR, source: rates }).currencyId).toBe(USD);
  });

  it('⚠️ پرداختیِ ارزِ دیگر تبدیل می‌شود، نه اینکه با عددِ خودش کم شود', () => {
    const b = contractBalance({
      memberRows: [{ agreed: '1000', currencyId: EUR }],
      payouts: [{ amount: '100', currencyId: USD }],
      projectCurrencyId: EUR,
      source: rates,
    });
    expect(b.paid).toBeCloseTo(90);
    expect(b.remaining).toBeCloseTo(910);
  });

  it('چند نقش جمع می‌شوند، هر کدام به ارزِ قرارداد', () => {
    const b = contractBalance({
      memberRows: [{ agreed: '500', currencyId: EUR }, { agreed: '100', currencyId: USD }],
      payouts: [],
      projectCurrencyId: EUR,
      source: rates,
    });
    expect(b.agreed).toBeCloseTo(590);
  });

  it('نبودِ نرخ عددِ اسمی را نگه می‌دارد، نه صفر', () => {
    const b = contractBalance({
      memberRows: [{ agreed: '1000', currencyId: EUR }],
      payouts: [{ amount: '100', currencyId: 99 }],
      projectCurrencyId: EUR,
      source: rates,
    });
    expect(b.paid).toBe(100);
  });
});

describe('⚠️ گاردِ ۱ — R-TEAM-06: ادعای دوباره', () => {
  const reqs: RequestRow[] = [
    { id: 1, amount: '80', status: 'pending' },
    { id: 2, amount: '50', status: 'paid' },      // قبلاً پرداخت شده
    { id: 3, amount: '30', status: 'rejected' },  // به حساب نمی‌آید
  ];

  it('فقط درخواست‌های باز سقف را مصرف می‌کنند', () => {
    expect(outstandingTotal(reqs)).toBe(80);
  });

  it('سقفِ درخواستِ جدید = مانده منهای ادعاهای باز', () => {
    expect(requestableAmount('100', reqs)).toBe(20);
  });

  it('درخواستِ بیش از سقف رد می‌شود', () => {
    expect(() => assertRequestAllowed('50', '100', reqs)).toThrow(RequestValidationError);
  });

  it('درخواستِ داخلِ سقف مجاز است', () => {
    expect(() => assertRequestAllowed('20', '100', reqs)).not.toThrow();
  });

  it('بدونِ این گارد، سه درخواست برای یک کار همه تأیید می‌شدند', () => {
    const balance = '100';
    expect(() => assertRequestAllowed('100', balance, [{ id: 1, amount: '100', status: 'approved' }]))
      .toThrow(RequestValidationError);
  });
});

describe('⚠️ گاردِ ۲ — R-TEAM-09: هر واحد فقط یک درخواستِ باز', () => {
  it('درخواستِ دوم برای همان واحد رد می‌شود', () => {
    const existing: RequestRow[] = [{ id: 1, amount: '10', status: 'pending', unitEntryId: 7 }];
    expect(() => assertRequestAllowed('10', '1000', existing, 7)).toThrow(RequestValidationError);
  });

  it('واحدِ دیگر مجاز است', () => {
    const existing: RequestRow[] = [{ id: 1, amount: '10', status: 'pending', unitEntryId: 7 }];
    expect(() => assertRequestAllowed('10', '1000', existing, 8)).not.toThrow();
  });

  it('درخواستِ ردشده مانع نیست', () => {
    const existing: RequestRow[] = [{ id: 1, amount: '10', status: 'rejected', unitEntryId: 7 }];
    expect(() => assertRequestAllowed('10', '1000', existing, 7)).not.toThrow();
  });
});

describe('⚠️ گاردِ ۳ — R-TEAM-07/08/10: پرداخت', () => {
  it('درخواستِ ردشده هرگز پرداخت نمی‌شود', () => {
    expect(markPaid({ id: 1, amount: '100', status: 'rejected' }, 55)).toBeNull();
  });

  it('پرداخت همیشه به تراکنشِ بانکی وصل است', () => {
    const r = markPaid({ id: 1, amount: '100', status: 'approved' }, 55);
    expect(r?.status).toBe('paid');
    expect(r?.ledgerId).toBe(55);
  });

  it('R-TEAM-08 — پرداخت، ردیفِ کارِ تعدادی را هم می‌بندد', () => {
    const r = markPaid({ id: 1, amount: '100', status: 'approved', unitEntryId: 42 }, 55);
    expect(r?.closesUnitEntryId).toBe(42);
  });

  it('بدونِ تراکنش، پرداخت رد می‌شود', () => {
    expect(() => markPaid({ id: 1, amount: '100', status: 'approved' }, 0)).toThrow(RequestValidationError);
  });
});

describe('R-TEAM-11 — کارِ پرداخت‌نشده نباید در دو فهرست بیاید', () => {
  const entries = [{ id: 1 }, { id: 2 }, { id: 3 }];

  it('واحدِ دارای درخواستِ باز از فهرست حذف می‌شود', () => {
    const reqs: RequestRow[] = [{ id: 9, amount: '10', status: 'pending', unitEntryId: 2 }];
    expect(unpaidWorkExcludingRequested(entries, reqs).map((e) => e.id)).toEqual([1, 3]);
  });

  it('درخواستِ پرداخت‌شده یا ردشده واحد را پنهان نمی‌کند', () => {
    const reqs: RequestRow[] = [
      { id: 9, amount: '10', status: 'paid', unitEntryId: 2 },
      { id: 10, amount: '10', status: 'rejected', unitEntryId: 3 },
    ];
    expect(unpaidWorkExcludingRequested(entries, reqs).map((e) => e.id)).toEqual([1, 2, 3]);
  });
});

describe('teamSummary — بخشِ «تیم» ِ تبِ مالیِ پروژه (۲.۳۰.۰)', () => {
  const IRT = 3;
  it('توافق و پرداختیِ هر عضو، با تسویه‌شده بر مبلغِ تومانی مقدم', () => {
    const t = teamSummary({
      members: [{ userId: 15, name: 'Ali', agreed: '120', currencyId: EUR }],
      units: [],
      payouts: [{ userId: 15, amount: '4000000', currencyId: IRT, amountSettled: '120', settledCurrencyId: EUR }],
      isUnitBased: false,
      projectCurrencyId: EUR,
      source: rates,
    });
    expect(t).toMatchObject({ currencyId: EUR, agreed: 120, paid: 120, remaining: 0 });
    expect(t.members).toEqual([{ userId: 15, name: 'Ali', currencyId: EUR, agreed: 120, paid: 120, remaining: 0 }]);
  });

  it('دو نقشِ یک عضو جمع می‌شوند و جمعِ کل به ارزِ پروژه تبدیل می‌شود', () => {
    const t = teamSummary({
      members: [
        { userId: 1, name: 'A', agreed: '100', currencyId: USD },
        { userId: 1, name: 'A', agreed: '100', currencyId: USD },
        { userId: 2, name: 'B', agreed: '50', currencyId: EUR },
      ],
      units: [],
      payouts: [],
      isUnitBased: false,
      projectCurrencyId: EUR,
      source: rates,
    });
    expect(t.members.map((m) => [m.userId, m.agreed, m.currencyId])).toEqual([[1, 200, USD], [2, 50, EUR]]);
    expect(t.agreed).toBeCloseTo(230, 6); // ۲۰۰ دلار × ۰٫۹ + ۵۰
  });

  it('پروژهٔ تعدادی: توافق = جمعِ ردیف‌های کارکرد', () => {
    const t = teamSummary({
      members: [{ userId: 3, name: 'S', agreed: '0', currencyId: EUR }],
      units: [{ userId: 3, amount: '40', currencyId: EUR }, { userId: 3, amount: '60', currencyId: EUR }],
      payouts: [{ userId: 3, amount: '30', currencyId: EUR }],
      isUnitBased: true,
      projectCurrencyId: EUR,
      source: rates,
    });
    expect(t).toMatchObject({ agreed: 100, paid: 30, remaining: 70 });
  });

  it('۲.۵۱.۰ — پروژهٔ قراردادی با یک عضوِ تعدادی: هر کس با نوعِ خودش', () => {
    const t = teamSummary({
      members: [
        { userId: 1, name: 'A', agreed: '500', currencyId: EUR },
        { userId: 2, name: 'B', agreed: '0', currencyId: EUR, payType: 'unit' },
      ],
      // ردیفِ کارکردِ عضوِ قراردادی (مانده از پیش) در توافقِ او حساب نمی‌شود.
      units: [{ userId: 2, amount: '30', currencyId: EUR }, { userId: 1, amount: '999', currencyId: EUR }],
      payouts: [],
      isUnitBased: false,
      projectCurrencyId: EUR,
      source: rates,
    });
    expect(t.members.map((m) => [m.userId, m.agreed])).toEqual([[1, 500], [2, 30]]);
    expect(t.agreed).toBe(530);
  });

  it('۲.۵۱.۰ — پروژهٔ تعدادی با یک عضوِ قراردادی', () => {
    const t = teamSummary({
      members: [
        { userId: 1, name: 'A', agreed: '700', currencyId: EUR, payType: 'fixed' },
        { userId: 2, name: 'B', agreed: '0', currencyId: EUR },
      ],
      units: [{ userId: 2, amount: '45', currencyId: EUR }],
      payouts: [],
      isUnitBased: true,
      projectCurrencyId: EUR,
      source: rates,
    });
    expect(t.members.map((m) => [m.userId, m.agreed])).toEqual([[1, 700], [2, 45]]);
  });
});

describe('۲.۶۶.۱ — مبلغِ نمایشی با ارزِ خودش', () => {
  const irt = 1, eur = 2;
  it('⚠️ تسویه‌شده با کدِ ارزِ تسویه، و مبلغِ اسمی جدا', () => {
    expect(paidDisplay({
      amount: '29673426', currencyId: irt, currencyCode: 'IRT',
      amountSettled: '227.40', settledCurrencyId: eur, settledCurrencyCode: 'EUR',
    })).toEqual({ amount: '227.40', currencyCode: 'EUR', original: { amount: '29673426', currencyCode: 'IRT' } });
  });
  it('بی تسویه، همان مبلغِ اسمی و بی راهنمای شناور', () => {
    expect(paidDisplay({ amount: '100', currencyId: eur, currencyCode: 'EUR', amountSettled: null, settledCurrencyId: null }))
      .toEqual({ amount: '100', currencyCode: 'EUR', original: null });
  });
  it('تسویه در همان ارز، مبلغِ دوم ندارد', () => {
    expect(paidDisplay({ amount: '100', currencyId: eur, currencyCode: 'EUR', amountSettled: '99', settledCurrencyId: eur, settledCurrencyCode: 'EUR' }))
      .toEqual({ amount: '99', currencyCode: 'EUR', original: null });
  });
  it('⚠️ عددِ تسویه بی ارزِ تسویه حساب نمی‌شود (همان قاعدهٔ rowValueIn)', () => {
    expect(paidDisplay({ amount: '100', currencyId: irt, currencyCode: 'IRT', amountSettled: '5', settledCurrencyId: null }))
      .toEqual({ amount: '100', currencyCode: 'IRT', original: null });
  });
});

describe('hasMoneyActivity — پروژه در «دریافتی‌های شما» (۳.۲۸.۰)', () => {
  const empty = { agreed: '0.00', paid: '0.00', units: [], payouts: [], requests: [] };
  it('عضویتِ صفر بی هیچ ردیفی نمی‌آید', () => expect(hasMoneyActivity(empty)).toBe(false));
  it('توافق، پرداخت، کارکرد یا درخواست ← می‌آید', () => {
    expect(hasMoneyActivity({ ...empty, agreed: '10' })).toBe(true);
    expect(hasMoneyActivity({ ...empty, paid: '5' })).toBe(true);
    expect(hasMoneyActivity({ ...empty, units: [{}] })).toBe(true);
    expect(hasMoneyActivity({ ...empty, requests: [{}] })).toBe(true);
  });
});
