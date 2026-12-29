/**
 * قواعدِ **وابستگیِ فیلدها** در فرمِ ردیفِ دفتر.
 *
 * منبع: `assets/js/admin-accounting.js` (`applyAccCond`, `filterAccTags`,
 * `computeSettled`, `unitPicker`) + `templates/admin/accounting/add-form.php`.
 *
 * ⚠️ این‌ها فقط «زیبایی» نیستند — هر کدام جلوی یک ثبتِ مالیِ غلط را می‌گیرند.
 * به همین دلیل به‌جای پراکنده‌شدن در JSX، اینجا خالص و آزموده‌شده‌اند.
 */

import { netAfterFee, type FeeBearer } from './transfer-fee';

export type Direction = 'in' | 'out';

/* ------------------------------------------------------------------ *
 * R-FORM-01 — طرفِ حساب با جهت عوض می‌شود
 * ------------------------------------------------------------------ */

/**
 * کدام طرفِ حساب نشان داده شود؟
 * واریز ← پرداخت‌کننده · برداشت ← دریافت‌کننده.
 */
export function visibleParty(direction: Direction): 'payer' | 'receiver' {
  return direction === 'out' ? 'receiver' : 'payer';
}

export interface PartyValue {
  userId: number | null;
  label: string;
}

export interface PartyState {
  payer: PartyValue;
  receiver: PartyValue;
}

const EMPTY: PartyValue = { userId: null, label: '' };

function isEmpty(v: PartyValue): boolean {
  return !v.userId && !v.label.trim();
}

/**
 * جابه‌جاییِ مقدار هنگامِ تغییرِ جهت.
 *
 * ⚠️ مقدار به خانهٔ **نمایان** منتقل می‌شود (فقط اگر خالی باشد) و خانهٔ پنهان
 * پاک می‌گردد. بدونِ این، کاربر «مالک» را به‌عنوانِ پرداخت‌کننده می‌نوشت،
 * جهت را به برداشت عوض می‌کرد، و ردیف با یک پرداخت‌کنندهٔ **نامرئی** ذخیره
 * می‌شد — دقیقاً همان چیزی که کامنتِ نسخهٔ قبلی دربارهٔ «مقدارِ کهنه در خانهٔ
 * اشتباه» هشدار می‌دهد.
 */
export function relocateParty(state: PartyState, next: Direction): PartyState {
  const showing = visibleParty(next);
  const from = showing === 'receiver' ? state.payer : state.receiver;
  const to = showing === 'receiver' ? state.receiver : state.payer;

  const moved = isEmpty(to) && !isEmpty(from) ? from : to;

  return showing === 'receiver'
    ? { payer: EMPTY, receiver: moved }
    : { payer: moved, receiver: EMPTY };
}

/* ------------------------------------------------------------------ *
 * R-FORM-02 — «قابلِ بازپرداخت از کارفرما»
 * ------------------------------------------------------------------ */

/**
 * چک‌باکسِ بازپرداخت فقط وقتی معنا دارد که: **برداشت** باشد، **پروژه** داشته
 * باشد، و دریافت‌کننده **عضوِ همان پروژه نباشد**.
 *
 * ⚠️ شرطِ سوم مهم‌ترین است: پرداخت به عضو یک **دستمزد** است، نه هزینه‌ای که
 * از کارفرما پس گرفته شود. بدونِ آن، دستمزدِ عضو دوباره به کارفرما صورت‌حساب
 * می‌شد.
 */
export function showsBillable(input: {
  direction: Direction;
  projectId: number | null;
  receiverUserId: number | null;
  projectMemberIds: readonly number[];
}): boolean {
  if (input.direction !== 'out') return false;
  if (!input.projectId) return false;
  if (input.receiverUserId && input.projectMemberIds.includes(input.receiverUserId)) return false;
  return true;
}

/* ------------------------------------------------------------------ *
 * R-FORM-03 — هزینهٔ دوره‌ای فقط برای برداشت
 * ------------------------------------------------------------------ */

export function showsRecurring(direction: Direction): boolean {
  return direction === 'out';
}

/* ------------------------------------------------------------------ *
 * R-FORM-04 — تگ‌های دفتر با جهت فیلتر می‌شوند
 * ------------------------------------------------------------------ */

export interface DirectionalTag {
  id: number;
  name: string;
  /** `both` | `in` | `out` */
  dir: string;
}

/**
 * آیا این تگ در این جهت قابلِ **انتخاب** است؟
 *
 * ⚠️ تگی که همین حالا انتخاب شده، حتی اگر با جهتِ تازه نخواند، **می‌ماند** —
 * وگرنه عوض‌کردنِ جهت هنگامِ ویرایش، تگِ ذخیره‌شده را بی‌صدا می‌انداخت.
 * کاربر خودش با × برش می‌دارد.
 */
export function isTagSelectable(tag: DirectionalTag, direction: Direction, isSelected: boolean): boolean {
  if (isSelected) return true;
  const dir = tag.dir || 'both';
  return dir === 'both' || dir === direction;
}

export function selectableTags(
  tags: readonly DirectionalTag[],
  direction: Direction,
  selectedIds: readonly number[],
): DirectionalTag[] {
  return tags.filter((t) => isTagSelectable(t, direction, selectedIds.includes(t.id)));
}

/* ------------------------------------------------------------------ *
 * R-FORM-05 — بلوکِ «معادل» و ارزِ هدفش
 * ------------------------------------------------------------------ */

/** بلوکِ معادل فقط وقتی پروژه انتخاب شده باشد دیده می‌شود. */
export function showsSettled(projectId: number | null): boolean {
  return Boolean(projectId);
}

/**
 * ارزِ پیش‌فرضِ بلوکِ معادل.
 *
 * ترتیبِ اولویت — دقیقاً مثلِ `computeSettled()`:
 *  ۱. برداشت + دریافت‌کنندهٔ عضو ← ارزِ **قراردادِ همان عضو در همان پروژه**
 *  ۲. وگرنه ارزِ پروژه
 *  ۳. وگرنه ارزِ پیش‌فرضِ سامانه
 */
export function settledCurrencyId(input: {
  direction: Direction;
  projectId: number | null;
  receiverUserId: number | null;
  memberCurrency: ReadonlyMap<string, number>;
  projectCurrency: ReadonlyMap<number, number>;
  defaultCurrencyId: number | null;
}): number | null {
  if (!input.projectId) return null;

  if (input.direction === 'out' && input.receiverUserId) {
    const key = `${input.projectId}:${input.receiverUserId}`;
    const memberCur = input.memberCurrency.get(key);
    if (memberCur) return memberCur;
  }

  return input.projectCurrency.get(input.projectId) ?? input.defaultCurrencyId ?? null;
}

/**
 * نرخِ تبدیلِ دوطرفه: «۱ واحدِ معادل = نرخ واحدِ حساب»، پس
 * `مبلغ = معادل × نرخ`.
 *
 * ⚠️ گردکردن تا شش رقم، وگرنه تایپ در یک فیلد، فیلدِ دیگر را با دنبالهٔ
 * اعشارِ شناور پر می‌کند و کاربر فکر می‌کند عدد خراب شده.
 */
export function fxRound(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

/**
 * ⚠️ `settled <= 0` هم رد می‌شود، نه فقط `rate <= 0` — قرینهٔ
 * `rateFromAmounts`، که این گارد را از اول داشت.
 *
 * بدونِ آن «معادلِ» خالی `Number('') === 0` می‌شد و حاصل‌ضرب یک صفرِ
 * **معتبر** برمی‌گرداند؛ یعنی کاربر مبلغ را می‌نوشت، بعد در «نرخ» یک رقم
 * می‌زد و مبلغش بی‌صدا «۰» می‌شد. از بیرون شبیهِ «فیلدِ مبلغ چیزی
 * نمی‌پذیرد» دیده می‌شد.
 */
export function amountFromSettled(settled: number, rate: number): number | null {
  if (!Number.isFinite(settled) || !Number.isFinite(rate)) return null;
  if (settled <= 0 || rate <= 0) return null;
  return fxRound(settled * rate);
}

/**
 * معادل از مبلغ و نرخ: `معادل = مبلغ ÷ نرخ` — پورتِ «rate typed → settled = amount ÷ rate».
 *
 * ⚠️ فرم هرگز **مبلغ** را بازنویسی نمی‌کند (پورتِ افزونه): مبلغ همان است که
 * از حساب رفته؛ معادل و نرخ از آن مشتق می‌شوند، نه برعکس. پیش از این تایپِ
 * معادل یا نرخ، مبلغِ بانکیِ نوشته‌شده را عوض می‌کرد.
 */
export function settledFromAmount(amount: number, rate: number): number | null {
  if (!Number.isFinite(amount) || !Number.isFinite(rate)) return null;
  if (amount <= 0 || rate <= 0) return null;
  return fxRound(amount / rate);
}

export function rateFromAmounts(amount: number, settled: number): number | null {
  if (!Number.isFinite(amount) || !Number.isFinite(settled) || settled <= 0) return null;
  return fxRound(amount / settled);
}

/* ------------------------------------------------------------------ *
 * R-FORM-06 — انتخابگرِ کارکرد
 * ------------------------------------------------------------------ */

/**
 * فهرستِ کارکردِ پرداخت‌نشده فقط وقتی نشان داده می‌شود که: برداشت +
 * دریافت‌کنندهٔ عضو + پروژهٔ انتخاب‌شده.
 */
export function showsUnitPicker(input: {
  direction: Direction;
  projectId: number | null;
  receiverUserId: number | null;
}): boolean {
  return input.direction === 'out' && Boolean(input.projectId) && Boolean(input.receiverUserId);
}

/* ------------------------------------------------------------------ *
 * R-FORM-08 — روشن‌تر کردنِ مبلغ‌ها (۲.۲۴.۰)
 * ------------------------------------------------------------------ */

/**
 * بلوکِ «معادل برای محاسبهٔ پروژه/عضو» فقط وقتی لازم است که ارزِ مبلغ با ارزِ
 * قرارداد (ارزِ معادل) فرق کند — وگرنه همان مبلغ به حسابِ عضو/پروژه می‌رود و
 * فیلدِ خالیِ «معادل» فقط گیج می‌کند. ردیفی که از قبل معادل دارد یا کارکردی
 * انتخاب کرده، بلوک را باز نگه می‌دارد تا مقدارش دیده و ذخیره شود.
 */
export function showsEquivalent(input: {
  projectId: number | null;
  entryCurrencyId: number | null;
  settledCurrencyId: number | null;
  hasSettled: boolean;
  pickedUnit: boolean;
}): boolean {
  if (!input.projectId) return false;
  if (input.hasSettled || input.pickedUnit) return true;
  if (!input.entryCurrencyId || !input.settledCurrencyId) return false;
  return input.entryCurrencyId !== input.settledCurrencyId;
}

/**
 * نرخِ مؤثر: «۱ ارزِ مبلغ = چند ارزِ حساب» از مبلغ و مبلغِ واقعیِ حساب — کارمزدِ
 * انتقال همین‌جا دیده می‌شود. ورودیِ نامعتبر `null`.
 */
export function effectiveRateOf(amount: number, accountAmount: number): number | null {
  if (!Number.isFinite(amount) || !Number.isFinite(accountAmount) || amount <= 0 || accountAmount <= 0) return null;
  return Math.round((accountAmount / amount) * 10000) / 10000;
}

/* ------------------------------------------------------------------ *
 * R-FORM-09 — «از طلبِ … کم شود» با نرخِ روزِ پرداخت (۲.۲۵.۰)
 * ------------------------------------------------------------------ */

/** یک ردیفِ تاریخچهٔ نرخ: «۱ from = rate to» از تاریخِ date. */
export interface DatedRate {
  from: number;
  to: number;
  rate: string;
  date: string;
}

/**
 * نرخِ «۱ ارزِ قرارداد = چند ارزِ مبلغ» در **روزِ پرداخت**: تازه‌ترین نرخِ ثبت‌شده
 * در همان روز یا پیش از آن (مستقیم یا معکوس). نرخِ بعد از تاریخ هرگز برداشته
 * نمی‌شود — پرداختِ دیروز با نرخِ فردا حساب نمی‌شود.
 *
 * ⚠️ نه «آخرین نرخ»: پرداختی که سه روز بعد ثبت شود باید نرخِ روزِ واریز را بگیرد.
 */
export function rateOnDate(
  rates: readonly DatedRate[],
  from: number | null,
  to: number | null,
  date: string,
): { rate: number; date: string } | null {
  if (!from || !to || from === to || !date) return null;
  let best: { rate: number; date: string; direct: boolean } | null = null;
  for (const r of rates) {
    if (r.date > date) continue;
    const value = Number(r.rate);
    if (!(value > 0)) continue;
    const direct = r.from === from && r.to === to;
    const inverse = r.from === to && r.to === from;
    if (!direct && !inverse) continue;
    // تاریخِ تازه‌تر می‌برد؛ در همان روز، جفتِ مستقیم بر معکوس مقدم است.
    if (best && (r.date < best.date || (r.date === best.date && (best.direct || !direct)))) continue;
    best = { rate: fxRound(direct ? value : 1 / value), date: r.date, direct };
  }
  return best ? { rate: best.rate, date: best.date } : null;
}

/** چند روز بینِ دو تاریخِ ISO (b − a). */
export function daysBetween(a: string, b: string): number {
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.round(ms / 86_400_000) : 0;
}

/**
 * عددی که از طلب/قرارداد کم می‌شود: `مبلغ ÷ نرخ`، گردشده به دو رقمِ اعشار —
 * پولِ قرارداد است، نه نرخ؛ ۱۰۵٫۲۶۳۱۵۸ یورو فقط کاربر را گیج می‌کند.
 */
export function deductionFromRate(amount: number, rate: number): number | null {
  if (!Number.isFinite(amount) || !Number.isFinite(rate) || amount <= 0 || rate <= 0) return null;
  return Math.round((amount / rate) * 100) / 100;
}

/**
 * هزینهٔ انتقالِ به عهدهٔ عضو (۲.۲۵.۰): آنچه به دستش رسید (خالص) ← آنچه از طلبش
 * کم می‌شود: `خالص ÷ (۱ − درصد/۱۰۰)`. ۹۸٫۴ با ۱۸٪ ← ۱۲۰. درصدِ نامعتبر = بی‌هزینه.
 */
export function grossFromNet(net: number, feePct: number): number | null {
  if (!Number.isFinite(net) || net <= 0) return null;
  const pct = Number.isFinite(feePct) && feePct > 0 && feePct < 100 ? feePct : 0;
  return Math.round((net / (1 - pct / 100)) * 100) / 100;
}

/**
 * پرداخت به عضو با هزینهٔ انتقال: از مبلغِ حساب ← عددِ کسر از طلب و رسیده (۳.۳۴.۰).
 *
 * مبلغ همیشه همان است که از حساب رفت. هزینه فقط طلب را عوض می‌کند:
 * · به عهدهٔ **عضو**: کسر = رسیده + هزینه
 * · به عهدهٔ **شرکت**: کسر = رسیده (هزینه از طلبش کم نمی‌شود)
 *
 * `landed`: مبلغ همان است که به دستش رسید، چون هزینه پیش‌تر در راهِ رسیدن به این
 * حساب کم شده (تومان از Blue — `isLandedAmount`). وگرنه مبلغِ حواله است و هزینه
 * در راهِ عضو از آن کم می‌شود: ۱۰۰ یورو با ۱۰٪ ← ۹۰ رسیده.
 */
export function memberDeduction(
  amount: number,
  { differs, landed, rate, feePct, by }: {
    differs: boolean; landed: boolean; rate: number | null; feePct: number; by: FeeBearer;
  },
): { net: number | null; deduction: number | null } {
  const value = differs ? deductionFromRate(amount, rate ?? 0) : (Number.isFinite(amount) && amount > 0 ? amount : null);
  if (value === null) return { net: null, deduction: null };
  const net = landed ? value : netAfterFee(value, feePct);
  if (net === null || by === 'company') return { net, deduction: net };
  return { net, deduction: landed ? grossFromNet(net, feePct) : value };
}

/** رسیده از روی عددِ کسرشده: کسرِ عضو هزینه را در خود دارد، کسرِ شرکت نه. */
export function netFromDeduction(deduction: number, feePct: number, by: FeeBearer): number | null {
  if (by === 'member') return netAfterFee(deduction, feePct);
  return Number.isFinite(deduction) && deduction > 0 ? deduction : null;
}

/** ارزشِ خودِ مبلغِ حساب به ارزِ قرارداد، از روی کسر — پایهٔ نرخ و سهمِ پروژه‌ها. */
export function sentFromDeduction(
  deduction: number,
  { landed, feePct, by }: { landed: boolean; feePct: number; by: FeeBearer },
): number | null {
  const net = netFromDeduction(deduction, feePct, by);
  if (net === null || landed) return net;
  return by === 'member' ? deduction : grossFromNet(net, feePct);
}

/**
 * «یک واریز برای چند پروژه» با یوروی هر پروژه (۲.۲۸.۰).
 *
 * ورودی: مبلغِ کلِ حساب (تومانِ رسید)، و برای هر پروژه یوروی کسر از طلب و درصدِ
 * هزینهٔ انتقالش. یوروی رسیده = کسر × (۱ − درصد). نرخ = تومانِ کل ÷ جمعِ یوروی
 * رسیده (یا نرخی که کاربر نوشته)، و تومانِ هر پروژه = یوروی رسیده × نرخ.
 * ⚠️ وقتی نرخ از همین دو عدد درمی‌آید، آخرین سهم باقی‌مانده را می‌گیرد تا جمعِ
 * سهم‌ها **دقیقاً** مبلغِ کل شود (ماندهٔ حساب با رسید بخواند). با نرخِ دستی
 * جمع ممکن است نخواند — فراخوان اختلاف را نشان می‌دهد.
 */
export function splitByDeduction(
  total: number,
  rows: ReadonlyArray<{ deduction: number; feePct: number }>,
  typedRate: number | null = null,
): { rate: number | null; nets: number[]; shares: number[] } {
  const nets = rows.map((r) => {
    const pct = Number.isFinite(r.feePct) && r.feePct > 0 && r.feePct < 100 ? r.feePct : 0;
    return Number.isFinite(r.deduction) && r.deduction > 0 ? Math.round(r.deduction * (1 - pct / 100) * 100) / 100 : 0;
  });
  const netSum = nets.reduce((s, n) => s + n, 0);
  const rate = typedRate && typedRate > 0 ? typedRate : (total > 0 && netSum > 0 ? total / netSum : null);
  if (rate === null) return { rate: null, nets, shares: nets.map(() => 0) };
  const shares = nets.map((n) => Math.round(n * rate * 100) / 100);
  if (!(typedRate && typedRate > 0) && shares.length > 0) {
    const others = shares.slice(0, -1).reduce((s, x) => s + x, 0);
    shares[shares.length - 1] = Math.round((total - others) * 100) / 100;
  }
  return { rate: fxRound(rate), nets, shares };
}

/** آیا یکی از دسته‌های انتخاب‌شده «پیش‌فرض قابلِ بازپرداخت» است؟ */
export function billableFromTags(
  selected: readonly number[],
  categories: ReadonlyArray<{ id: number; billable?: boolean }>,
): boolean {
  const set = new Set(selected);
  return categories.some((c) => c.billable === true && set.has(c.id));
}
