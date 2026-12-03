import { describe, expect, it } from 'vitest';
import { memberCommitments } from '../money';

describe('memberCommitments — هزینهٔ تیم در گزارشِ پروژه‌ها', () => {
  it('عضوِ قراردادی: مبلغِ توافقی (ارزِ ردیف، وگرنه پروژه)', () => {
    expect(memberCommitments({
      members: [{ userId: 1, agreed: '500', currencyId: null, payType: null }, { userId: 1, agreed: '100', currencyId: 3, payType: null }],
      units: [],
      projectIsUnit: false,
      projectCurrencyId: 1,
    })).toEqual([{ amount: '500', currencyId: 1 }, { amount: '100', currencyId: 3 }]);
  });

  it('عضوِ تعدادی: از کارکردهایش، نه توافقیِ صفر', () => {
    expect(memberCommitments({
      members: [{ userId: 2, agreed: '0', currencyId: 1, payType: 'unit' }],
      units: [{ userId: 2, amount: '240', currencyId: 1 }, { userId: 9, amount: '999', currencyId: 1 }],
      projectIsUnit: false,
      projectCurrencyId: 1,
    })).toEqual([{ amount: '240', currencyId: 1 }]);
  });

  it('پروژهٔ تعدادی با عضوِ «قراردادی»ِ صریح: ترکیبِ هر دو', () => {
    expect(memberCommitments({
      members: [
        { userId: 1, agreed: '300', currencyId: 1, payType: 'fixed' },
        { userId: 2, agreed: '0', currencyId: 1, payType: null },
      ],
      units: [{ userId: 2, amount: '75.5', currencyId: null }],
      projectIsUnit: true,
      projectCurrencyId: 4,
    })).toEqual([{ amount: '300', currencyId: 1 }, { amount: '75.5', currencyId: 4 }]);
  });
});
