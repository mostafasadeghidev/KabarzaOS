import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, sql } from '../client';
import { company, currencies, projectClients, projectPayments, projects, userRoles, users } from '../schema';
import {
  cancelInvoice, deleteInvoice, getIssuedInvoice, InvoiceError, invoiceFormData, issueInvoice, listInvoices, markInvoiceSent,
} from '@/server/finance/official-invoice';
import { ForbiddenError } from '@/domain/access/guard';
import type { Actor } from '@/domain/access/permissions';
import type { InvoiceInput } from '@/domain/finance/official-invoice';

const owner: Actor = { id: 1, roles: ['owner'], permissions: [], privateAccess: false };
const member: Actor = { id: 2, roles: ['member'], permissions: [], privateAccess: false };
const client: Actor = { id: 3, roles: ['client'], permissions: [], privateAccess: false };
const otherClient: Actor = { id: 4, roles: ['client'], permissions: [], privateAccess: false };
let P = 0, Q = 0, expense = 0;

const input = (patch: Partial<InvoiceInput> = {}): InvoiceInput => ({
  lang: 'de', vatMode: 'standard', vatRate: '19', vatNote: '', pricesIncludeVat: false,
  recipient: { name: 'Kunde GmbH', address: 'Weg 5\nMünchen', vatId: '' },
  serviceFrom: '2026-11-01', serviceTo: '2026-12-01', dueDays: 14, paid: '', note: '',
  lines: [
    { kind: 'project', description: 'Website', quantity: '1', unitPrice: '1000' },
    { kind: 'expense', description: 'Domain', quantity: '1', unitPrice: '50', paymentId: expense },
  ],
  ...patch,
});

beforeAll(async () => {
  await sql`truncate table invoices, audit_log, project_payments, project_clients, projects, user_roles, users, currencies, company
    restart identity cascade`;
  const [eur] = await db.insert(currencies).values({ code: 'EUR', name: 'یورو', symbol: '€', isDefault: true }).returning({ id: currencies.id });
  await db.insert(users).values(['o', 'm', 'c', 'd'].map((x) => ({ email: `${x}@t`, name: x })));
  await db.insert(userRoles).values([
    { userId: 1, role: 'owner' }, { userId: 2, role: 'member' }, { userId: 3, role: 'client' }, { userId: 4, role: 'client' },
  ]);
  const made = await db.insert(projects).values([
    { title: 'P', price: '1000', currencyId: eur!.id }, { title: 'Q', price: '200', currencyId: eur!.id },
  ]).returning({ id: projects.id });
  [P, Q] = [made[0]!.id, made[1]!.id];
  await db.insert(projectClients).values([{ projectId: P, userId: 3 }, { projectId: Q, userId: 3 }]);
  const [e] = await db.insert(projectPayments).values({ projectId: P, direction: 'project_expense', amount: '50', currencyId: eur!.id, note: 'Domain', paidAt: '2026-11-02' })
    .returning({ id: projectPayments.id });
  expense = e!.id;
});

afterAll(async () => { await sql.end(); });

describe('فاکتورِ رسمی', () => {
  it('بی مشخصاتِ شرکت صادر نمی‌شود و شماره نمی‌سوزد', async () => {
    await expect(issueInvoice(owner, P, input())).rejects.toBeInstanceOf(InvoiceError);
    expect(await listInvoices(owner, P)).toEqual([]);
    await db.insert(company).values({ id: 1, name: 'Agency', address: 'Berlin', taxId: '12/345', invoiceStart: 41 });
  });

  it('⚠️ صدورِ هم‌زمان شمارهٔ تکراری یا جاافتاده نمی‌دهد', async () => {
    const ids = await Promise.all([P, Q, P].map((p) => issueInvoice(owner, p, input())));
    const numbers = [...await listInvoices(owner, P), ...await listInvoices(owner, Q)].map((r) => r.number.slice(-4)).sort();
    expect(numbers).toEqual(['0041', '0042', '0043']);
    expect(new Set(ids).size).toBe(3);
  });

  it('⚠️ سندِ صادرشده با تغییرِ پروژه و شرکت عوض نمی‌شود', async () => {
    const id = (await listInvoices(owner, Q))[0]!.id;
    const before = (await getIssuedInvoice(owner, Q, id))!.doc;
    await db.update(projects).set({ price: '9999', title: 'changed' }).where(eq(projects.id, Q));
    await db.update(company).set({ name: 'Other', address: 'X' });
    const after = (await getIssuedInvoice(owner, Q, id))!.doc;
    expect(after).toEqual(before);
    expect(after.totals).toMatchObject({ net: '1050.00', vat: '199.50', gross: '1249.50' });
  });

  it('فرم نشانیِ مشتری و هزینه‌های فاکتورشده را به یاد دارد', async () => {
    const form = await invoiceFormData(owner, P);
    expect(form.recipient.name).toBe('Kunde GmbH');
    expect(form.invoicedPaymentIds).toContain(expense);
    expect(form.invoicedWork).toBe(2000);
  });

  it('⚠️ تا «فرستاده شد» نخورده، کارفرما نه در فهرست می‌بیند نه با نشانیِ مستقیم', async () => {
    const rows = await listInvoices(owner, P);
    expect(await listInvoices(client, P)).toEqual([]);
    for (const r of rows) {
      expect(r.sent).toBe(false);
      expect(await getIssuedInvoice(client, P, r.id)).toBeNull();
      await expect(markInvoiceSent(client, P, r.id)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(deleteInvoice(client, P, r.id)).rejects.toBeInstanceOf(ForbiddenError);
      await markInvoiceSent(owner, P, r.id);
    }
    expect(await listInvoices(client, P)).toHaveLength(rows.length);
    // فرستاده‌شده دیگر پاک نمی‌شود، حتی اگر آخرین شماره باشد.
    for (const r of rows) await expect(deleteInvoice(owner, P, r.id)).rejects.toBeInstanceOf(InvoiceError);
  });

  it('دسترسی: کارفرمای همان پروژه می‌بیند ولی صادر نمی‌کند؛ عضو و کارفرمای دیگر هیچ', async () => {
    const id = (await listInvoices(client, P))[0]!.id;
    expect((await getIssuedInvoice(client, P, id))!.doc.kind).toBe('invoice');
    await expect(issueInvoice(client, P, input())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(cancelInvoice(client, P, id)).rejects.toBeInstanceOf(ForbiddenError);
    for (const actor of [member, otherClient]) {
      await expect(listInvoices(actor, P)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(getIssuedInvoice(actor, P, id)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(invoiceFormData(actor, P)).rejects.toBeInstanceOf(ForbiddenError);
    }
    // شناسهٔ فاکتورِ یک پروژه از راهِ پروژهٔ دیگر باز نمی‌شود.
    expect(await getIssuedInvoice(owner, Q, id)).toBeNull();
  });

  it('ابطال: سندِ منفی با شمارهٔ خودش، فقط یک بار، و هزینه دوباره آزاد می‌شود', async () => {
    const rows = await listInvoices(owner, P);
    const tries = await Promise.allSettled([cancelInvoice(owner, P, rows[0]!.id), cancelInvoice(owner, P, rows[0]!.id)]);
    expect(tries.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    await cancelInvoice(owner, P, rows[1]!.id);
    const after = await listInvoices(owner, P);
    const storno = after[0]!;
    expect(storno).toMatchObject({ kind: 'storno', relatedNumber: rows[1]!.number });
    expect(storno.number.slice(-4)).toBe('0045');
    expect(Number(storno.gross)).toBe(-1249.5);
    await expect(cancelInvoice(owner, P, storno.id)).rejects.toBeInstanceOf(InvoiceError);
    expect((await invoiceFormData(owner, P)).invoicedPaymentIds).toEqual([]);
    // فاکتور فرستاده شده بود، پس کارفرما سندِ ابطال را هم می‌بیند.
    expect((await listInvoices(client, P)).filter((r) => r.kind === 'storno')).toHaveLength(2);
  });

  it('⚠️ حذفِ فرستاده‌نشده: فقط آخرین شماره، و همان شماره دوباره داده می‌شود', async () => {
    const a = await issueInvoice(owner, P, input());
    const b = await issueInvoice(owner, P, input());
    const numberOf = async (id: number) => (await getIssuedInvoice(owner, P, id))!.doc.number;
    const freed = await numberOf(b);
    expect((await getIssuedInvoice(owner, P, a))!.deletable).toBe(false);
    await expect(deleteInvoice(owner, P, a)).rejects.toBeInstanceOf(InvoiceError);
    await deleteInvoice(owner, P, b);
    expect(await getIssuedInvoice(owner, P, b)).toBeNull();
    const c = await issueInvoice(owner, P, input());
    expect(await numberOf(c)).toBe(freed);
    // میانی فقط باطل می‌شود و کارفرما نه خودش را می‌بیند نه سندِ ابطالش را.
    const before = (await listInvoices(client, P)).length;
    const storno = await cancelInvoice(owner, P, a);
    expect(await getIssuedInvoice(client, P, storno)).toBeNull();
    expect(await listInvoices(client, P)).toHaveLength(before);
    await expect(markInvoiceSent(owner, P, a)).rejects.toBeInstanceOf(InvoiceError);
    await expect(deleteInvoice(owner, P, storno)).rejects.toBeInstanceOf(InvoiceError);
  });

  it('حذف و «فرستاده شد» ِ هم‌زمان: فقط یکی انجام می‌شود', async () => {
    const id = await issueInvoice(owner, P, input());
    const tries = await Promise.allSettled([markInvoiceSent(owner, P, id), deleteInvoice(owner, P, id)]);
    expect(tries.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  });
});
