import { fromUnits, toUnits } from '@/domain/money/money';

/**
 * فاکتورِ رسمی (۳.۳۱.۰) — به شکلِ فاکتورِ شرکت‌های آلمانی (§14 UStG بندِ ۴).
 *
 * ⚠️ تابعِ خالص: همان محاسبه‌ای که پیش‌نمایشِ مرورگر نشان می‌دهد، روی سرور سند را
 * می‌سازد؛ پس آنچه مدیر پیش از صدور دید همانی است که ثبت می‌شود.
 */

export const INVOICE_LANGS = ['de', 'en', 'fa'] as const;
export type InvoiceLang = (typeof INVOICE_LANGS)[number];
export const INVOICE_LANG_LABELS: Record<InvoiceLang, string> = { de: 'آلمانی', en: 'انگلیسی', fa: 'فارسی' };

/**
 * حالتِ مالیات:
 *  · standard        — درصدِ عادی، با تفکیکِ خالص و مالیات
 *  · small_business  — کسب‌وکارِ کوچک، §19 UStG (بی‌مالیات)
 *  · reverse_charge  — مالیات بر عهدهٔ مشتری
 *  · other           — بی‌مالیات با جملهٔ دلخواهِ مدیر
 */
export const VAT_MODES = ['standard', 'small_business', 'reverse_charge', 'other'] as const;
export type VatMode = (typeof VAT_MODES)[number];

export const VAT_MODE_LABELS: Record<VatMode, string> = {
  standard: 'مالیاتِ عادی (درصدی)',
  small_business: 'کسب‌وکارِ کوچک، بی‌مالیات (Kleinunternehmer §19)',
  reverse_charge: 'مالیات بر عهدهٔ مشتری (Reverse Charge)',
  other: 'بی‌مالیات، به دلیلِ دیگر',
};

export interface InvoiceIssuer {
  name: string; address: string; taxId: string; vatId: string;
  email: string; phone: string; website: string; bank: string; footer: string;
  /** لوگو به‌شکلِ `data:` داخلِ خودِ سند — عوض شدنِ لوگوی شرکت فاکتورِ قدیمی را عوض نمی‌کند. */
  logo: string | null;
}

export interface InvoiceLineInput {
  kind: 'project' | 'work' | 'expense';
  description: string;
  /** شرحِ ریزِ کارها زیرِ عنوانِ ردیف — وقتی کارها مبلغِ جدا ندارند. */
  details?: string[];
  quantity: string;
  unitPrice: string;
  /** ردیفِ هزینهٔ پروژه که به این سطر رسیده — تا دو بار فاکتور نشود. */
  paymentId?: number | null;
}

export interface InvoiceInput {
  lang: InvoiceLang;
  vatMode: VatMode | '';
  /** درصد، مثلِ `19` یا `7.5`. فقط در حالتِ standard. */
  vatRate: string;
  vatNote: string;
  pricesIncludeVat: boolean;
  recipient: { name: string; address: string; vatId: string };
  serviceFrom: string;
  serviceTo: string;
  dueDays: number;
  lines: InvoiceLineInput[];
  /** مبلغِ پرداخت‌شده‌ای که روی فاکتور کم می‌شود؛ خالی = نشان داده نشود. */
  paid: string;
  note: string;
}

export interface InvoiceDocLine extends InvoiceLineInput { amount: string }

export interface InvoiceDoc {
  v: 1;
  kind: 'invoice' | 'storno';
  lang: InvoiceLang;
  number: string;
  issuedOn: string;
  dueOn: string | null;
  serviceFrom: string;
  serviceTo: string;
  project: string;
  currency: { code: string; decimals: number };
  issuer: InvoiceIssuer;
  recipient: { name: string; address: string; vatId: string };
  lines: InvoiceDocLine[];
  vat: { mode: VatMode; rate: string; note: string; included: boolean };
  totals: { net: string; vat: string; gross: string; paid: string | null; open: string | null };
  note: string;
  /** فقط سندِ ابطال: فاکتورِ باطل‌شده. */
  cancels?: { number: string; issuedOn: string };
}

/** رقمِ فارسی/عربی و ممیزِ ویرگولی به شکلِ قابلِ محاسبه. ورودیِ نامعتبر = null. */
export function cleanDecimal(value: string): string | null {
  let s = value.trim()
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/٫/g, '.').replace(/[٬\s']/g, '');
  const comma = s.lastIndexOf(','), dot = s.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    // هر کدام آخر آمده ممیز است: «1.250,50» و «1,250.50».
    s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (comma >= 0) {
    s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  }
  return /^\d{1,15}(\.\d{1,6})?$/.test(s) ? s : null;
}

/** مبلغ × تعداد، گردِ half-up به اعشارِ ارز. تعداد تا دو رقمِ اعشار. */
function lineUnits(quantity: string, unitPrice: string, decimals: number): bigint {
  const product = toUnits(quantity, 2) * toUnits(unitPrice, decimals);
  return (product + 50n) / 100n;
}

/** جمع‌ها با واحدِ صحیح — هیچ عددِ اعشاریِ JS در محاسبهٔ پول نیست (G2). */
export function computeTotals(
  lines: ReadonlyArray<{ quantity: string; unitPrice: string }>,
  vat: { mode: VatMode | ''; rate: string; included: boolean },
  decimals: number,
): { amounts: string[]; net: string; vat: string; gross: string } {
  const units = lines.map((l) => lineUnits(cleanDecimal(l.quantity) ?? '0', cleanDecimal(l.unitPrice) ?? '0', decimals));
  const sum = units.reduce((a, b) => a + b, 0n);
  const bp = vat.mode === 'standard' ? toUnits(cleanDecimal(vat.rate) ?? '0', 2) : 0n;
  let net = sum, tax: bigint;
  if (vat.included && bp > 0n) {
    const base = 10000n + bp;
    net = (sum * 10000n * 2n + base) / (base * 2n);
    tax = sum - net;
  } else {
    tax = (sum * bp + 5000n) / 10000n;
  }
  const out = (u: bigint) => fromUnits(u, decimals);
  return { amounts: units.map(out), net: out(net), vat: out(tax), gross: out(net + tax) };
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/**
 * چه چیزهایی برای صدور کم است؟ متن‌ها کلیدِ ترجمه‌اند.
 * ⚠️ این‌ها همان موردهای اجباریِ قانون‌اند؛ بی آنها شماره مصرف نمی‌شود.
 */
export function invoiceProblems(input: InvoiceInput, issuer: InvoiceIssuer, decimals: number): string[] {
  const out: string[] = [];
  if (!issuer.name.trim()) out.push('نامِ شرکت در تنظیمات ثبت نشده است.');
  if (!issuer.address.trim()) out.push('نشانیِ شرکت در تنظیمات ثبت نشده است.');
  if (!issuer.taxId.trim() && !issuer.vatId.trim()) out.push('شمارهٔ مالیاتیِ شرکت در تنظیمات ثبت نشده است.');
  if (!input.recipient.name.trim()) out.push('نامِ مشتری را بنویسید.');
  if (!input.recipient.address.trim()) out.push('نشانیِ مشتری را بنویسید.');
  if (!isDay(input.serviceFrom)) out.push('تاریخِ انجامِ کار را مشخص کنید.');
  else if (input.serviceTo && (!isDay(input.serviceTo) || input.serviceTo < input.serviceFrom)) {
    out.push('پایانِ دورهٔ کار پیش از شروعِ آن است.');
  }
  if (!VAT_MODES.includes(input.vatMode as VatMode)) out.push('نوعِ مالیات را انتخاب کنید.');
  const rate = cleanDecimal(input.vatRate);
  if (input.vatMode === 'standard' && (!rate || Number(rate) <= 0 || Number(rate) > 100)) out.push('درصدِ مالیات را درست بنویسید.');
  if (input.vatMode === 'other' && !input.vatNote.trim()) out.push('دلیلِ نبودِ مالیات را بنویسید.');
  // ⚠️ §14a UStG: در Reverse Charge شناسهٔ هر دو طرف باید روی فاکتور باشد.
  if (input.vatMode === 'reverse_charge') {
    if (!splitTaxIds(issuer).vatId) out.push('برای Reverse Charge شناسهٔ مالیات بر ارزش افزودهٔ شرکت (USt-IdNr) باید در تنظیمات باشد.');
    if (!input.recipient.vatId.trim()) out.push('برای Reverse Charge شناسهٔ مالیات بر ارزش افزودهٔ مشتری لازم است. اگر مشتری بیرون از اتحادیهٔ اروپاست، «بی‌مالیات، به دلیلِ دیگر» را انتخاب کنید.');
  }
  if (input.lines.length === 0) out.push('دست‌کم یک ردیف لازم است.');
  if (input.lines.some((l) => !l.description.trim())) out.push('شرحِ یکی از ردیف‌ها خالی است.');
  if (input.lines.some((l) => !(Number(cleanDecimal(l.quantity) ?? '0') > 0) || cleanDecimal(l.unitPrice) === null)) {
    out.push('مبلغ یا تعدادِ یکی از ردیف‌ها درست نیست.');
  } else if (input.lines.length > 0 && Number(computeTotals(input.lines, { mode: input.vatMode, rate: input.vatRate, included: input.pricesIncludeVat }, decimals).gross) <= 0) {
    out.push('جمعِ فاکتور صفر است.');
  }
  if (input.paid.trim() && cleanDecimal(input.paid) === null) out.push('مبلغِ پرداخت‌شده درست نیست.');
  return out;
}

export function buildInvoice(input: InvoiceInput, ctx: {
  number: string; issuedOn: string; project: string;
  currency: { code: string; decimals: number }; issuer: InvoiceIssuer;
}): InvoiceDoc {
  const { decimals } = ctx.currency;
  const mode = (input.vatMode || 'other') as VatMode;
  const rate = mode === 'standard' ? (cleanDecimal(input.vatRate) ?? '0') : '0';
  const included = mode === 'standard' && input.pricesIncludeVat;
  const totals = computeTotals(input.lines, { mode, rate, included }, decimals);
  const paidClean = input.paid.trim() ? cleanDecimal(input.paid) : null;
  const paidUnits = paidClean === null ? null : toUnits(paidClean, decimals);
  const openUnits = paidUnits === null ? null : toUnits(totals.gross, decimals) - paidUnits;
  return {
    v: 1,
    kind: 'invoice',
    lang: input.lang,
    number: ctx.number,
    issuedOn: ctx.issuedOn,
    dueOn: addDays(ctx.issuedOn, Math.max(0, Math.trunc(input.dueDays) || 0)),
    serviceFrom: input.serviceFrom,
    serviceTo: input.serviceTo || input.serviceFrom,
    project: ctx.project,
    currency: ctx.currency,
    issuer: ctx.issuer,
    recipient: {
      name: input.recipient.name.trim(), address: input.recipient.address.trim(), vatId: input.recipient.vatId.trim(),
    },
    lines: input.lines.map((l, i) => ({
      kind: l.kind,
      description: l.description.trim(),
      details: (l.details ?? []).map((d) => d.trim()).filter(Boolean),
      quantity: cleanDecimal(l.quantity) ?? '0',
      unitPrice: cleanDecimal(l.unitPrice) ?? '0',
      paymentId: l.paymentId ?? null,
      amount: totals.amounts[i]!,
    })),
    vat: { mode, rate, note: input.vatNote.trim(), included },
    totals: {
      net: totals.net, vat: totals.vat, gross: totals.gross,
      paid: paidUnits === null ? null : fromUnits(paidUnits, decimals),
      // ⚠️ ماندهٔ منفی صفر می‌شود، مثلِ `invoiceTotals`.
      open: openUnits === null ? null : fromUnits(openUnits > 0n ? openUnits : 0n, decimals),
    },
    note: input.note.trim(),
  };
}

const negate = (v: string) => (Number(v) === 0 ? v : v.startsWith('-') ? v.slice(1) : `-${v}`);

/**
 * سندِ ابطال — فاکتورِ صادرشده پاک یا ویرایش نمی‌شود؛ سندی با شمارهٔ خودش و
 * مبلغ‌های منفی آن را خنثی می‌کند (Stornorechnung).
 */
export function buildStorno(doc: InvoiceDoc, ctx: { number: string; issuedOn: string }): InvoiceDoc {
  return {
    ...doc,
    kind: 'storno',
    number: ctx.number,
    issuedOn: ctx.issuedOn,
    dueOn: null,
    lines: doc.lines.map((l) => ({ ...l, unitPrice: negate(l.unitPrice), amount: negate(l.amount) })),
    totals: { net: negate(doc.totals.net), vat: negate(doc.totals.vat), gross: negate(doc.totals.gross), paid: null, open: null },
    note: '',
    cancels: { number: doc.number, issuedOn: doc.issuedOn },
  };
}

export function officialNumber(prefix: string, year: number, seq: number): string {
  return `${prefix.trim()}${year}-${String(seq).padStart(4, '0')}`;
}

/** شمارهٔ بعدی: پیاپی در همان سال؛ `start` فقط وقتی هنوز هیچ فاکتوری صادر نشده. */
export function nextSeq(maxThisYear: number | null, anyIssued: boolean, start: number): number {
  if (maxThisYear !== null) return maxThisYear + 1;
  return anyIssued ? 1 : Math.max(1, Math.trunc(start) || 1);
}

/**
 * «شناسهٔ مالیاتی» ِ قدیمی یک خانه بود و بعضی در آن USt-IdNr نوشته‌اند (DE123456789)؛
 * روی سند باید با نامِ درستِ خودش بیاید.
 */
export function splitTaxIds(issuer: Pick<InvoiceIssuer, 'taxId' | 'vatId'>): { taxNumber: string; vatId: string } {
  const tax = issuer.taxId.trim(), vat = issuer.vatId.trim();
  if (!vat && /^[A-Za-z]{2}[\s]?[0-9A-Za-z]{8,12}$/.test(tax)) return { taxNumber: '', vatId: tax };
  return { taxNumber: tax === vat ? '' : tax, vatId: vat };
}

/** جداکننده‌ها به رسمِ زبانِ سند: آلمانی «1.234,56»، بقیه «1,234.56». */
export function docMoney(value: string, doc: Pick<InvoiceDoc, 'lang' | 'currency'>): string {
  const plain = fromUnits(toUnits(value, doc.currency.decimals), doc.currency.decimals);
  const negative = plain.startsWith('-');
  const [int = '0', frac] = plain.replace('-', '').split('.');
  const [group, point] = doc.lang === 'de' ? ['.', ','] : [',', '.'];
  return `${negative ? '-' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, group)}${frac ? point + frac : ''}`;
}

/** تعداد و درصد — صفرِ اضافهٔ اعشار نمی‌آید: ۱، ۱٫۵، ۱۹. */
export function docNumber(value: string, lang: InvoiceLang): string {
  const s = value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value;
  return lang === 'de' ? s.replace('.', ',') : s;
}

export function docDate(iso: string, lang: InvoiceLang): string {
  const [y, m, d] = iso.split('-');
  if (lang === 'de') return `${d}.${m}.${y}`;
  if (lang === 'en') {
    const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return `${Number(d)} ${names[Number(m) - 1]} ${y}`;
  }
  return iso;
}

/**
 * متن‌های سند — ⚠️ جدا از ترجمهٔ برنامه: زبانِ فاکتور زبانِ **مشتری** است و با
 * زبانِ کسی که صفحه را باز کرده عوض نمی‌شود.
 */
export const INVOICE_TEXT = {
  de: {
    invoice: 'Rechnung', storno: 'Stornorechnung', draft: 'Entwurf',
    number: 'Rechnungsnummer', date: 'Rechnungsdatum', due: 'Fällig am', service: 'Leistungszeitraum', serviceDay: 'Leistungsdatum',
    customerVat: 'USt-IdNr. des Kunden', project: 'Projekt',
    intro: 'Für unsere Leistungen berechnen wir Ihnen folgende Positionen:',
    cancels: 'Diese Rechnung storniert die Rechnung {number} vom {date} vollständig.',
    pos: 'Pos.', description: 'Beschreibung', qty: 'Menge', unit: 'Einzelpreis', amount: 'Gesamt',
    grossHint: 'Einzelpreise und Positionsbeträge inkl. Umsatzsteuer.',
    expenses: 'Auslagen', net: 'Nettobetrag', vat: 'zzgl. {rate} % Umsatzsteuer', vatIncl: 'darin enthaltene Umsatzsteuer {rate} %', gross: 'Gesamtbetrag',
    paid: 'Bereits erhaltene Zahlungen', open: 'Offener Betrag',
    pay: 'Bitte überweisen Sie {amount} bis zum {date} unter Angabe der Rechnungsnummer {number}.',
    settled: 'Der Rechnungsbetrag ist bereits vollständig beglichen.',
    taxNumber: 'Steuernummer', vatId: 'USt-IdNr.', bank: 'Bankverbindung', contact: 'Kontakt',
    small_business: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet (Kleinunternehmerregelung).',
    reverse_charge: 'Steuerschuldnerschaft des Leistungsempfängers (Reverse Charge).',
  },
  en: {
    invoice: 'Invoice', storno: 'Cancellation invoice', draft: 'Draft',
    number: 'Invoice number', date: 'Invoice date', due: 'Due date', service: 'Service period', serviceDay: 'Date of service',
    customerVat: 'Customer VAT ID', project: 'Project',
    intro: 'We invoice you for the following services:',
    cancels: 'This document fully cancels invoice {number} dated {date}.',
    pos: 'No.', description: 'Description', qty: 'Qty', unit: 'Unit price', amount: 'Amount',
    grossHint: 'Unit prices and line amounts include VAT.',
    expenses: 'Expenses', net: 'Net amount', vat: 'plus {rate}% VAT', vatIncl: 'VAT included ({rate}%)', gross: 'Total amount',
    paid: 'Payments received', open: 'Amount due',
    pay: 'Please transfer {amount} by {date}, quoting invoice number {number}.',
    settled: 'This invoice has already been paid in full.',
    taxNumber: 'Tax number', vatId: 'VAT ID', bank: 'Bank details', contact: 'Contact',
    small_business: 'No VAT is charged in accordance with § 19 UStG (German small business scheme).',
    reverse_charge: 'Reverse charge: VAT is payable by the recipient of the service.',
  },
  fa: {
    invoice: 'فاکتور', storno: 'فاکتورِ ابطال', draft: 'پیش‌نویس',
    number: 'شمارهٔ فاکتور', date: 'تاریخِ صدور', due: 'مهلتِ پرداخت', service: 'دورهٔ انجامِ کار', serviceDay: 'تاریخِ انجامِ کار',
    customerVat: 'شناسهٔ مالیاتیِ مشتری', project: 'پروژه',
    intro: 'بابتِ خدماتِ زیر صورت‌حساب صادر شده است:',
    cancels: 'این سند فاکتورِ {number} به تاریخِ {date} را کامل باطل می‌کند.',
    pos: 'ردیف', description: 'شرح', qty: 'تعداد', unit: 'قیمتِ واحد', amount: 'مبلغ',
    grossHint: 'قیمتِ واحد و مبلغِ ردیف‌ها شاملِ مالیات است.',
    expenses: 'هزینه‌ها', net: 'مبلغِ خالص', vat: 'مالیات {rate}٪', vatIncl: 'مالیاتِ داخلِ مبلغ {rate}٪', gross: 'مبلغِ کل',
    paid: 'پرداخت‌های دریافت‌شده', open: 'ماندهٔ قابلِ پرداخت',
    pay: 'لطفاً {amount} را تا {date} با ذکرِ شمارهٔ فاکتور {number} واریز کنید.',
    settled: 'مبلغِ این فاکتور کامل پرداخت شده است.',
    taxNumber: 'شمارهٔ مالیاتی', vatId: 'شناسهٔ مالیات بر ارزش افزوده', bank: 'اطلاعاتِ بانکی', contact: 'تماس',
    small_business: 'طبقِ §19 UStG مالیات بر ارزش افزوده محاسبه نمی‌شود.',
    reverse_charge: 'پرداختِ مالیات بر عهدهٔ دریافت‌کنندهٔ خدمت است (Reverse Charge).',
  },
} as const satisfies Record<InvoiceLang, Record<string, string>>;

export const fillDoc = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? '');
