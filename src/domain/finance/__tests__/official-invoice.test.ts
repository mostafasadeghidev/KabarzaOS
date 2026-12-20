import { describe, expect, it } from 'vitest';
import {
  addDays, buildInvoice, buildStorno, cleanDecimal, computeTotals, docDate, docMoney, docNumber, invoiceProblems,
  nextSeq, officialNumber, splitTaxIds, type InvoiceInput, type InvoiceIssuer,
} from '../official-invoice';

const issuer: InvoiceIssuer = {
  name: 'Agency', address: 'Musterstraße 1\n10115 Berlin', taxId: '12/345/67890', vatId: '', email: '', phone: '',
  website: '', bank: '', footer: '', logo: null,
};
const input = (patch: Partial<InvoiceInput> = {}): InvoiceInput => ({
  lang: 'de', vatMode: 'standard', vatRate: '19', vatNote: '', pricesIncludeVat: false,
  recipient: { name: 'Kunde', address: 'Weg 5', vatId: '' },
  serviceFrom: '2026-11-01', serviceTo: '2026-12-01', dueDays: 14, paid: '', note: '',
  lines: [{ kind: 'project', description: 'Website', quantity: '1', unitPrice: '1000.0000' }],
  ...patch,
});
const ctx = { number: 'RE-2026-0001', issuedOn: '2026-12-19', project: 'P', currency: { code: 'EUR', decimals: 2 }, issuer };

describe('عددِ ورودی', () => {
  it('ممیزِ آلمانی و انگلیسی و رقمِ فارسی', () => {
    expect(cleanDecimal('1.250,50')).toBe('1250.50');
    expect(cleanDecimal('1,250.50')).toBe('1250.50');
    expect(cleanDecimal('7,5')).toBe('7.5');
    expect(cleanDecimal('۱۹')).toBe('19');
    expect(cleanDecimal('12,500')).toBe('12500');
  });
  it('نامعتبر و منفی رد می‌شود', () => {
    for (const bad of ['', 'abc', '-5', '1..2']) expect(cleanDecimal(bad)).toBeNull();
  });
});

describe('جمعِ فاکتور', () => {
  const one = (unitPrice: string, quantity = '1') => [{ quantity, unitPrice }];
  it('مالیات روی مبلغِ خالص', () => {
    expect(computeTotals(one('1000'), { mode: 'standard', rate: '19', included: false }, 2))
      .toMatchObject({ net: '1000.00', vat: '190.00', gross: '1190.00' });
  });
  it('⚠️ مبلغِ شاملِ مالیات: خالص + مالیات دقیقاً همان مبلغ می‌ماند', () => {
    for (const price of ['1190', '99.99', '0.01', '12665.50']) {
      const t = computeTotals(one(price), { mode: 'standard', rate: '19', included: true }, 2);
      expect((Number(t.net) + Number(t.vat)).toFixed(2)).toBe(t.gross);
      expect(t.gross).toBe(Number(price).toFixed(2));
    }
    expect(computeTotals(one('1190'), { mode: 'standard', rate: '19', included: true }, 2).net).toBe('1000.00');
  });
  it('بی‌مالیات: درصدِ جامانده اثری ندارد', () => {
    expect(computeTotals(one('100'), { mode: 'small_business', rate: '19', included: true }, 2))
      .toMatchObject({ net: '100.00', vat: '0.00', gross: '100.00' });
  });
  it('تعدادِ اعشاری و ارزِ بی‌اعشار', () => {
    expect(computeTotals(one('85.50', '7,5'), { mode: 'other', rate: '0', included: false }, 2).gross).toBe('641.25');
    expect(computeTotals(one('1001', '1.5'), { mode: 'other', rate: '0', included: false }, 0).gross).toBe('1502');
  });
});

describe('پیش‌نیازهای صدور', () => {
  it('ورودیِ کامل خطایی ندارد', () => { expect(invoiceProblems(input(), issuer, 2)).toEqual([]); });
  it('⚠️ موردهای اجباریِ قانون بی‌استثنا خواسته می‌شوند', () => {
    const empty = { ...issuer, name: '', address: '', taxId: '' };
    expect(invoiceProblems(input({ recipient: { name: '', address: '', vatId: '' }, vatMode: '', lines: [] }), empty, 2)).toHaveLength(7);
    expect(invoiceProblems(input({ vatRate: '0' }), issuer, 2)).toEqual(['درصدِ مالیات را درست بنویسید.']);
    expect(invoiceProblems(input({ vatMode: 'other' }), issuer, 2)).toEqual(['دلیلِ نبودِ مالیات را بنویسید.']);
    expect(invoiceProblems(input({ vatMode: 'reverse_charge' }), issuer, 2)).toHaveLength(2);
    expect(invoiceProblems(input({ vatMode: 'reverse_charge', recipient: { name: 'K', address: 'W', vatId: 'ATU1' } }), { ...issuer, vatId: 'DE1' }, 2)).toEqual([]);
    expect(invoiceProblems(input({ serviceTo: '2026-10-01' }), issuer, 2)).toHaveLength(1);
  });
});

describe('سند', () => {
  it('پرداختی کم می‌شود و مانده منفی نمی‌شود', () => {
    expect(buildInvoice(input({ paid: '500' }), ctx).totals).toMatchObject({ gross: '1190.00', paid: '500.00', open: '690.00' });
    expect(buildInvoice(input({ paid: '5000' }), ctx).totals.open).toBe('0.00');
    expect(buildInvoice(input(), ctx).totals.open).toBeNull();
  });
  it('ابطال مبلغ‌ها را منفی می‌کند و به فاکتورِ اصلی اشاره دارد', () => {
    const doc = buildInvoice(input(), ctx);
    const storno = buildStorno(doc, { number: 'RE-2026-0002', issuedOn: '2026-12-20' });
    expect(storno.totals).toMatchObject({ net: '-1000.00', vat: '-190.00', gross: '-1190.00', open: null });
    expect(storno.cancels).toEqual({ number: 'RE-2026-0001', issuedOn: '2026-12-19' });
    expect(doc.totals.gross).toBe('1190.00');
  });
  it('مهلتِ پرداخت از سال رد می‌شود', () => { expect(addDays('2026-12-19', 14)).toBe('2027-01-02'); });
});

describe('شماره', () => {
  it('پیاپی در سال؛ شمارهٔ شروع فقط پیش از نخستین فاکتور', () => {
    expect(nextSeq(null, false, 57)).toBe(57);
    expect(nextSeq(57, true, 900)).toBe(58);
    expect(nextSeq(null, true, 57)).toBe(1);
    expect(officialNumber('RE-', 2026, 7)).toBe('RE-2026-0007');
  });
});

describe('نمایش به رسمِ زبانِ سند', () => {
  const de = { lang: 'de' as const, currency: ctx.currency };
  it('عدد و تاریخ', () => {
    expect(docMoney('-12306.25', de)).toBe('-12.306,25');
    expect(docMoney('12306.25', { ...de, lang: 'en' })).toBe('12,306.25');
    expect(docNumber('7.50', 'de')).toBe('7,5');
    expect(docNumber('100', 'de')).toBe('100');
    expect(docDate('2026-12-19', 'de')).toBe('19.12.2026');
  });
  it('USt-IdNr ِ نوشته‌شده در خانهٔ قدیمی با نامِ درستش می‌آید', () => {
    expect(splitTaxIds({ taxId: 'DE123456789', vatId: '' })).toEqual({ taxNumber: '', vatId: 'DE123456789' });
    expect(splitTaxIds({ taxId: '12/345', vatId: 'DE1' })).toEqual({ taxNumber: '12/345', vatId: 'DE1' });
  });
});
