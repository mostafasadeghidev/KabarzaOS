/**
 * هزینهٔ انتقالِ بینِ حساب‌ها (۳.۳۳.۰).
 *
 * مبلغِ خروجی از مبدأ **ناخالص** است و درصد روی همان می‌نشیند: ۱۰۰۰ یورو با ۱۰٪
 * ← ۱۰۰ یورو هزینه و ۹۰۰ یورو که می‌رسد؛ معادلِ همان ۹۰۰ به ارزِ مقصد ثبت می‌شود.
 */

const round2 = (n: number) => Math.round(n * 100) / 100;

const validPct = (pct: number) => (Number.isFinite(pct) && pct > 0 && pct < 100 ? pct : 0);

/** هزینهٔ انتقالِ پرداخت به عضو به عهدهٔ کیست (۳.۳۴.۰)؛ خالی = عضو، مثلِ همهٔ ردیف‌های قبلی. */
export type FeeBearer = 'member' | 'company';
export const feeBearer = (raw: unknown): FeeBearer => (raw === 'company' ? 'company' : 'member');

/**
 * درصدی که **خودِ عضو** می‌بیند: فقط هزینه‌ای که از طلبش کم شده، تا بداند چرا
 * کمتر به دستش رسیده. هزینهٔ به عهدهٔ شرکت به او ربطی ندارد.
 */
export function memberSeenFee(row: { transferFeePct?: string | null; transferFeeBy?: string | null }): number | null {
  const pct = Number(row.transferFeePct ?? 0);
  return pct > 0 && feeBearer(row.transferFeeBy) === 'member' ? pct : null;
}

/** ارزهایی که با حواله نمی‌روند: پول پیش‌تر با کسرِ هزینه به حساب رسیده است. */
const LANDED_CODES = new Set(['IRT', 'IRR']);

/**
 * مبلغِ این پرداخت همان «رسیده» است؟ — تومان از Blue برای قراردادِ ارزی: هزینه در
 * انتقالِ آلمان ← Blue کم شده و از Blue تا عضو چیزی کم نمی‌شود. هر ارزِ دیگر
 * (یورو، دلار، …) مبلغِ حواله است.
 */
export function isLandedAmount(currencyCode: string | null | undefined, differs: boolean): boolean {
  return differs && LANDED_CODES.has((currencyCode ?? '').toUpperCase());
}

/** آنچه پس از کسرِ هزینه می‌ماند، به ارزِ مبدأ. مبلغِ نامعتبر = null. */
export function netAfterFee(amount: number, feePct: number): number | null {
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return round2(amount * (1 - validPct(feePct) / 100));
}

/**
 * جهتِ نمایشِ نرخ: «۱ ارزِ مبدأ = چند ارزِ مقصد»، مگر نرخِ ثبت‌شده زیرِ ۱ باشد —
 * «۱ تومان = ۰٫۰۰۰۰۰۳ یورو» خواندنی نیست؛ آن‌وقت «۱ یورو = چند تومان».
 */
export function isRateInverted(suggested: number | null): boolean {
  return suggested !== null && suggested > 0 && suggested < 1;
}

/** مبلغِ رسیده از خالص و نرخِ نمایشی. */
export function arrivedFromRate(net: number, rate: number, inverted: boolean): number | null {
  if (!(net > 0) || !(rate > 0) || !Number.isFinite(net) || !Number.isFinite(rate)) return null;
  return round2(inverted ? net / rate : net * rate);
}

/** نرخِ نمایشیِ واقعی از خالص و مبلغِ رسیده. */
export function rateFromArrived(net: number, arrived: number, inverted: boolean): number | null {
  if (!(net > 0) || !(arrived > 0) || !Number.isFinite(net) || !Number.isFinite(arrived)) return null;
  const rate = inverted ? net / arrived : arrived / net;
  return rate >= 1 ? round2(rate) : Number(rate.toPrecision(6));
}

export interface TransferFee {
  /** شناسهٔ لِگِ خروجی. */
  id: number;
  date: string;
  /** حسابِ مقصد — پرداخت‌های اعضا از همین حساب، سهمِ خود را از همین هزینه برمی‌دارند. */
  toAccountId: number;
  feeEur: number;
}

export interface MemberFee {
  id: number;
  date: string;
  accountId: number;
  feeEur: number;
}

/**
 * سهمِ شرکت از هزینهٔ هر انتقال: کلِ هزینه منهای آنچه اعضا به عهده گرفتند.
 *
 * ⚠️ چرا: هزینه یک بار هنگامِ رسیدنِ پول به حسابِ مقصد کم می‌شود، و وقتی از همان
 * حساب به عضو پرداخت می‌شود «هزینهٔ انتقالِ به عهدهٔ عضو» **همان پول** است که از
 * طلبش کم می‌شود. شمردنِ هر دو، یک هزینه را دو بار حساب می‌کرد.
 *
 * هزینه‌های هر حساب به ترتیبِ تاریخ در صف می‌مانند و کسرِ اعضا از قدیمی‌ترین
 * برداشته می‌شود. کسری که پیش از آن انتقالی ثبت نشده، از چیزی کم نمی‌کند.
 */
export function companyFeeShares(
  transfers: readonly TransferFee[],
  members: readonly MemberFee[],
): Map<number, number> {
  const events = [
    ...transfers.map((t) => ({ kind: 0 as const, id: t.id, date: t.date, account: t.toAccountId, fee: t.feeEur })),
    ...members.map((m) => ({ kind: 1 as const, id: m.id, date: m.date, account: m.accountId, fee: m.feeEur })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.kind - b.kind || a.id - b.id);

  const left = new Map<number, number>();
  const queues = new Map<number, number[]>();
  for (const e of events) {
    if (!(e.fee > 0)) continue;
    const queue = queues.get(e.account) ?? [];
    queues.set(e.account, queue);
    if (e.kind === 0) {
      left.set(e.id, e.fee);
      queue.push(e.id);
      continue;
    }
    let due = e.fee;
    while (due > 0 && queue.length > 0) {
      const id = queue[0]!;
      const taken = Math.min(due, left.get(id)!);
      left.set(id, left.get(id)! - taken);
      due -= taken;
      if (left.get(id)! <= 0) queue.shift();
    }
  }
  return new Map([...left].map(([id, value]) => [id, round2(value)]));
}

/** شناسهٔ ساختگیِ «هزینهٔ انتقال» در تفکیکِ طرف‌حسابِ گزارش (۰ = بدون طرف‌حساب). */
export const TRANSFER_FEE_VENDOR = -1;
export const TRANSFER_FEE_LABEL = 'هزینهٔ انتقال';
