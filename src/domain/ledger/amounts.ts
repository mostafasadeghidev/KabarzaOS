/**
 * محاسبهٔ مبالغِ یک تراکنش — قواعدِ docs/rules/LEDGER.md
 *
 * هر ردیفِ دفترکل چهار مبلغ ذخیره می‌کند، نه یکی. دلیلش این است که
 * حساب، دفتر و گزارشِ کلی هرکدام ارزِ خودشان را دارند و جمع‌زدنِ مبالغ
 * با ارزهای مختلف بی‌معنی است.
 */

import { convert, effectiveRate, type RateSource } from '../currency/rates';

export interface AmountInput {
  /** مبلغ در ارزی که کاربر وارد کرده. */
  amount: string;
  currencyId: number;
  /** ارزِ حساب — مرجعِ محاسبهٔ مانده (R-LEDGER-02). */
  accountCurrencyId: number;
  /** ارزِ پیش‌فرضِ دفتر — برای گزارشِ منطقه‌ای. */
  officeCurrencyId: number;
  /** ارزِ پایهٔ گزارش (یورو). */
  baseCurrencyId: number;
  /**
   * R-LEDGER-03 — مبلغِ واقعیِ رسیده به حساب.
   * اگر داده شود بر نرخِ بازار **مقدم است** و نرخِ ذخیره‌شده از آن محاسبه می‌شود.
   * کارمزد و مالیاتِ انتقال این‌طور طبیعی ثبت می‌شود.
   */
  amountAccountOverride?: string | null;
}

/**
 * نرخِ ارز برای این تبدیل ثبت نشده.
 *
 * ⚠️ دامنه `missingRates` را از اول برمی‌گرداند (R-MONEY-06: نبودِ نرخ
 * بی‌صدا ۱ نمی‌شود)، ولی هیچ فراخوانی نمی‌خواندش — ردیف با مبلغِ حسابِ صفر
 * ثبت می‌شد. حالا سرویس روی آن خطا می‌دهد، مگر کاربر مبلغِ واقعاً رسیده
 * به حساب را خودش نوشته باشد.
 */
export class MissingRateError extends Error {
  constructor(readonly currencyIds: number[]) {
    super('exchange rate missing');
    this.name = 'MissingRateError';
  }
}

export interface ComputedAmounts {
  amountAccount: string;
  amountOffice: string;
  amountEur: string;
  exchangeRate: string;
  /** ارزهایی که نرخ نداشتند — فراخوان باید تصمیم بگیرد (R-MONEY-06). */
  missingRates: number[];
}

/**
 * چهار رقمِ ذخیره‌شده را محاسبه می‌کند.
 *
 * ⚠️ برخلافِ نسخهٔ قبلی، نبودِ نرخ **بی‌صدا ۱ نمی‌شود**؛ در `missingRates` گزارش
 * می‌شود تا لایهٔ بالاتر یا خطا بدهد یا از کاربر مبلغِ واقعی بخواهد.
 */
export function computeAmounts(source: RateSource, input: AmountInput): ComputedAmounts {
  const missing: number[] = [];

  const converted = (to: number): string => {
    const out = convert(source, input.amount, input.currencyId, to);
    if (out === null) {
      missing.push(to);
      return '0';
    }
    return out;
  };

  // R-LEDGER-03 — مبلغِ واقعیِ رسیده مقدم است.
  const hasOverride =
    input.amountAccountOverride !== null &&
    input.amountAccountOverride !== undefined &&
    input.amountAccountOverride !== '';

  const amountAccount = hasOverride ? input.amountAccountOverride! : converted(input.accountCurrencyId);

  return {
    amountAccount,
    amountOffice: converted(input.officeCurrencyId),
    amountEur: converted(input.baseCurrencyId),
    // R-LEDGER-01 — نرخ روی خودِ ردیف منجمد می‌شود و دیگر بازمحاسبه نمی‌شود.
    exchangeRate: effectiveRate(input.amount, amountAccount),
    missingRates: [...new Set(missing)],
  };
}

/**
 * یوروی ردیف از «از طلبِ … کم شود» (۲.۲۵.۰).
 *
 * ⚠️ وقتی کاربر گفته این پرداخت چقدر از قرارداد کم شود (مثلاً ۲ میلیون تومان =
 * ۱۰۵ یورو)، یوروی گزارش‌ها هم باید همان باشد، نه رقمِ حاصل از آخرین نرخِ بازار —
 * وگرنه گزارش ۹۸ و طلبِ عضو ۱۰۵ می‌گفت. آینهٔ پرداخت از قبل همین کار را می‌کرد.
 * نبودِ نرخِ ارزِ مبلغ به یورو هم دیگر مانعِ ثبت نیست، چون یورو از همین عدد می‌آید.
 */
export function withSettledEur(
  amounts: ComputedAmounts,
  source: RateSource,
  settled: { amount: string | null | undefined; currencyId: number | null | undefined },
  scope: { baseCurrencyId: number; officeCurrencyId: number },
): ComputedAmounts {
  const value = settled.amount?.trim();
  if (!value || !settled.currencyId || !(Number(value) > 0)) return amounts;
  const eur = convert(source, value, settled.currencyId, scope.baseCurrencyId);
  if (eur === null) return amounts;
  const officeIsBase = scope.officeCurrencyId === scope.baseCurrencyId;
  return {
    ...amounts,
    amountEur: eur,
    amountOffice: officeIsBase ? eur : amounts.amountOffice,
    missingRates: amounts.missingRates.filter((id) => id !== scope.baseCurrencyId),
  };
}

/* ------------------------------------------------------------------ *
 * انتقالِ داخلی
 * ------------------------------------------------------------------ */

export interface TransferInput {
  fromAccountId: number;
  toAccountId: number;
  /** مبلغی که از مبدأ خارج شد، در ارزِ حسابِ مبدأ. */
  fromAmount: string;
  /** مبلغی که واقعاً به مقصد رسید، در ارزِ حسابِ مقصد. */
  toAmount: string;
  /** هزینهٔ انتقال، درصد از مبلغِ خروجی (۳.۳۳.۰) — ۰ تا زیرِ ۱۰۰؛ خالی = بی‌هزینه. */
  feePct?: string | null;
  entryDate: string;
  /** شرحِ آزاد — روی هر دو لِگ می‌نشیند (پورتِ فیلدِ توضیحِ فرمِ انتقال). */
  description?: string;
  /** رسیدِ انتقال — روی هر دو لِگ می‌نشیند (پورتِ `receipt_attachment_id`). */
  receiptIds?: number[];
}

export class TransferValidationError extends Error {
  constructor(readonly code: 'accounts' | 'same_account' | 'amount' | 'fee') {
    super(`transfer invalid: ${code}`);
    this.name = 'TransferValidationError';
  }
}

/**
 * R-LEDGER-05 — گاردهای انتقال.
 * ⚠️ **هر دو مبلغ اجباری‌اند** — سیستم مبلغِ مقصد را حدس نمی‌زند، چون
 * کارمزد و اختلافِ نرخ فقط با مبلغِ واقعیِ رسیده ثبت می‌شود.
 */
export function validateTransfer(input: TransferInput): void {
  if (!input.fromAccountId || !input.toAccountId) {
    throw new TransferValidationError('accounts');
  }
  if (input.fromAccountId === input.toAccountId) {
    throw new TransferValidationError('same_account');
  }
  const from = Number(input.fromAmount);
  const to = Number(input.toAmount);
  if (!(from > 0) || !(to > 0)) {
    throw new TransferValidationError('amount');
  }
  transferFeePct(input.feePct);
}

/** درصدِ هزینهٔ انتقال با دو رقمِ اعشار؛ خالی یا صفر = null، بیرونِ بازه = خطا. */
export function transferFeePct(raw: string | null | undefined): string | null {
  const text = (raw ?? '').trim();
  if (text === '') return null;
  const pct = Math.round(Number(text) * 100) / 100;
  if (!Number.isFinite(pct) || pct < 0 || pct >= 100) throw new TransferValidationError('fee');
  return pct === 0 ? null : String(pct);
}

/** یک لِگِ انتقال — دو تا از این‌ها یک انتقال می‌سازند. */
export interface TransferLeg {
  accountId: number;
  direction: 'in' | 'out';
  amount: string;
  transferGroup: string;
  counterpartAccountId: number;
  /** هزینهٔ انتقال فقط روی لِگِ خروجی می‌نشیند — همان‌جا کم شده. */
  feePct: string | null;
}

/**
 * R-LEDGER-04 — انتقال = دو لِگ، هرکدام در ارزِ حسابِ خودش، با گروهِ مشترک.
 * R-LEDGER-06 — ردیف‌های دارای transferGroup باید از گزارشِ درآمد/هزینه کنار بروند.
 */
export function buildTransferLegs(input: TransferInput, transferGroup: string): [TransferLeg, TransferLeg] {
  validateTransfer(input);
  return [
    {
      accountId: input.fromAccountId,
      direction: 'out',
      amount: input.fromAmount,
      transferGroup,
      counterpartAccountId: input.toAccountId,
      feePct: transferFeePct(input.feePct),
    },
    {
      accountId: input.toAccountId,
      direction: 'in',
      amount: input.toAmount,
      transferGroup,
      counterpartAccountId: input.fromAccountId,
      feePct: null,
    },
  ];
}

/* ------------------------------------------------------------------ *
 * اعتبارسنجیِ ردیفِ دفتر
 * ------------------------------------------------------------------ */

export class LedgerValidationError extends Error {
  constructor(readonly code: 'amount_invalid' | 'no_account') {
    super(`ledger entry invalid: ${code}`);
    this.name = 'LedgerValidationError';
  }
}

export interface EntryDraft {
  amount: string;
  accountId: number | null;
  projectId: number | null;
  description: string;
}

/**
 * اعتبارسنجیِ ردیف: حساب و مبلغِ مثبت.
 *
 * R-LEDGER-12 (توضیحاتِ اجباریِ ردیفِ پروژه‌دار) از ۲.۲۹.۰ برداشته شد: سرور
 * همیشه «بابت پروژه: …» را به شرح می‌چسباند (`ledgerDescription`)، پس شرحِ
 * ذخیره‌شده هرگز خالی نیست و نامِ پروژه با حذف یا جداسازیِ پروژه هم می‌ماند —
 * همان هدفی که قاعده برایش بود. یادداشتِ کاربر اختیاری است.
 */
export function validateEntry(draft: EntryDraft): void {
  if (draft.accountId === null) throw new LedgerValidationError('no_account');
  if (!/^\d+(\.\d{1,4})?$/.test(draft.amount) || Number(draft.amount) <= 0) {
    throw new LedgerValidationError('amount_invalid');
  }
}
