import { describe, expect, it } from 'vitest';
import { learnedRate, localizeProjectTag, paymentNote, planPaymentMirror, projectNoteTag, userNoteOf } from './mirror';

const base = {
  direction: 'out' as const,
  projectId: 5,
  payerUserId: null,
  receiverUserId: null,
  receiverIsMember: false,
  billable: true,
};

describe('آینهٔ پرداختِ پروژه', () => {
  it('ورودیِ پروژه ← دریافتی از کارفرما', () => {
    const plan = planPaymentMirror({ ...base, direction: 'in', payerUserId: 9 });
    expect(plan).toEqual({ direction: 'incoming', userId: 9, projectId: 5 });
  });

  it('⚠️ خروجی به عضوِ همان پروژه ← دستمزد، نه هزینه', () => {
    const plan = planPaymentMirror({ ...base, receiverUserId: 3, receiverIsMember: true });
    expect(plan).toEqual({ direction: 'member_payout', userId: 3, projectId: 5 });
  });

  it('خروجی به غیرِعضو ← هزینه؛ و «قابلِ صورتحساب» جهت را تعیین می‌کند', () => {
    expect(planPaymentMirror({ ...base, receiverUserId: 7, billable: true })?.direction)
      .toBe('project_expense');
    // ⚠️ جذب‌شده به بدهیِ کارفرما اضافه نمی‌شود.
    expect(planPaymentMirror({ ...base, receiverUserId: 7, billable: false })?.direction)
      .toBe('project_cost');
  });

  it('⚠️ عضو بودن بر «قابلِ صورتحساب» مقدم است', () => {
    // حتی با billable=false، پرداخت به عضو دستمزد است نه هزینه.
    const plan = planPaymentMirror({
      ...base, receiverUserId: 3, receiverIsMember: true, billable: false,
    });
    expect(plan?.direction).toBe('member_payout');
  });

  it('ردیفِ بی‌پروژه ولی منسوب به فرد، بدونِ پروژه آینه می‌شود', () => {
    expect(planPaymentMirror({ ...base, projectId: null, direction: 'in', payerUserId: 4 }))
      .toEqual({ direction: 'incoming', userId: 4, projectId: null });
    // ⚠️ صفر هم مثلِ null است — ورودیِ فرم ممکن است صفر بفرستد.
    expect(planPaymentMirror({ ...base, projectId: 0, receiverUserId: 4 }))
      .toEqual({ direction: 'member_payout', userId: 4, projectId: null });
  });

  it('⚠️ ردیفِ بی‌پروژه و بی‌طرف اصلاً آینه نمی‌شود', () => {
    // کارمزدِ بانک — به هیچ‌کس منسوب نیست.
    expect(planPaymentMirror({ ...base, projectId: null })).toBeNull();
    expect(planPaymentMirror({ ...base, projectId: null, direction: 'in' })).toBeNull();
  });

  it('هزینهٔ پروژه بدونِ گیرندهٔ مشخص هم ثبت می‌شود', () => {
    const plan = planPaymentMirror({ ...base, receiverUserId: null });
    expect(plan).toEqual({ direction: 'project_expense', userId: null, projectId: 5 });
  });
});

describe('یادداشتِ پرداخت', () => {
  it('نامِ پروژه را به متن می‌چسباند', () => {
    expect(paymentNote('پیش‌پرداخت', 'وب‌سایتِ آلفا'))
      .toBe('پیش‌پرداخت — بابت پروژه: وب‌سایتِ آلفا');
  });

  it('متنِ خالی فقط برچسب می‌گیرد', () => {
    expect(paymentNote('  ', 'آلفا')).toBe('بابت پروژه: آلفا');
  });

  it('⚠️ برچسبِ تکراری اضافه نمی‌شود', () => {
    const once = paymentNote('پیش‌پرداخت', 'آلفا');
    expect(paymentNote(once, 'آلفا')).toBe(once);
  });

  it('بدونِ پروژه، متن دست‌نخورده می‌ماند', () => {
    expect(paymentNote('کارمزد بانک', null)).toBe('کارمزد بانک');
  });
});

describe('آموختنِ نرخ از تسویه', () => {
  it('نرخِ تایپ‌شدهٔ کاربر مقدم است', () => {
    expect(learnedRate({
      amount: '100', amountSettled: '80', currencyId: 1, settledCurrencyId: 2, typedRate: '1.5',
    })).toEqual({ from: 2, to: 1, rate: '1.5' });
  });

  it('بدونِ نرخِ تایپ‌شده، از دو مبلغ مشتق می‌شود', () => {
    expect(learnedRate({
      amount: '100', amountSettled: '80', currencyId: 1, settledCurrencyId: 2,
    })).toEqual({ from: 2, to: 1, rate: '1.25' });
  });

  it('⚠️ تسویهٔ هم‌ارز چیزی نمی‌آموزد', () => {
    expect(learnedRate({
      amount: '100', amountSettled: '100', currencyId: 1, settledCurrencyId: 1,
    })).toBeNull();
  });

  it('بدونِ تسویه یا با نرخِ نامعتبر، null', () => {
    expect(learnedRate({ amount: '100', amountSettled: null, currencyId: 1, settledCurrencyId: 2 }))
      .toBeNull();
    expect(learnedRate({
      amount: '100', amountSettled: '0', currencyId: 1, settledCurrencyId: 2,
    })).toBeNull();
  });
});

describe('userNoteOf — یادداشتِ کاربر بی‌برچسبِ خودکار (۲.۲۹.۰)', () => {
  it('برچسبِ انتها برداشته می‌شود و ذخیرهٔ دوباره همان متن را می‌سازد', () => {
    const saved = paymentNote('پیش‌پرداخت', 'Jureasy');
    expect(userNoteOf(saved)).toBe('پیش‌پرداخت');
    expect(paymentNote(userNoteOf(saved), 'Jureasy')).toBe(saved);
  });
  it('ردیفی که فقط برچسب دارد یادداشتِ خالی می‌دهد', () => {
    expect(userNoteOf(projectNoteTag('Jureasy'))).toBe('');
  });
  it('متنِ بی‌برچسب دست نمی‌خورد', () => {
    expect(userNoteOf('اجارهٔ دفتر')).toBe('اجارهٔ دفتر');
  });
});
describe('localizeProjectTag — برچسب به زبانِ بیننده', () => {
  const en = (key: string) => (key === 'بابت پروژه:' ? 'For project:' : key);
  const fa = (key: string) => key;

  it('فقط خودِ برچسب ترجمه می‌شود؛ یادداشت و نامِ پروژه دست نمی‌خورند', () => {
    expect(localizeProjectTag('پیش‌پرداخت — بابت پروژه: Flowing', en)).toBe('پیش‌پرداخت — For project: Flowing');
    expect(localizeProjectTag(paymentNote('', 'Flowing'), en)).toBe('For project: Flowing');
    // چندپروژه‌ای
    expect(localizeProjectTag('بابت پروژه: A — بابت پروژه: B', en)).toBe('For project: A — For project: B');
  });

  it('فارسی و متنِ بی‌برچسب همان می‌مانند', () => {
    expect(localizeProjectTag('بابت پروژه: Flowing', fa)).toBe('بابت پروژه: Flowing');
    expect(localizeProjectTag('salary', en)).toBe('salary');
    expect(localizeProjectTag('', en)).toBe('');
  });
});
