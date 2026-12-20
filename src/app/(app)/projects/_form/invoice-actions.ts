'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireActor } from '@/server/auth';
import { cancelInvoice, deleteInvoice, InvoiceError, issueInvoice, markInvoiceSent } from '@/server/finance/official-invoice';
import { INVOICE_LANGS, VAT_MODES } from '@/domain/finance/official-invoice';
import { ForbiddenError } from '@/domain/access/guard';

/** صدور و ابطالِ فاکتورِ رسمی (۳.۳۱.۰). گاردها و بررسی‌ها همه در سرویس‌اند. */

export type InvoiceActionResult = { ok: true; id: number } | { ok: false; errors: string[] };

const text = (max: number) => z.string().max(max);
const Input = z.object({
  lang: z.enum(INVOICE_LANGS),
  vatMode: z.union([z.enum(VAT_MODES), z.literal('')]),
  vatRate: text(20),
  vatNote: text(500),
  pricesIncludeVat: z.boolean(),
  recipient: z.object({ name: text(300), address: text(1000), vatId: text(60) }),
  serviceFrom: text(10),
  serviceTo: text(10),
  dueDays: z.number().int().min(0).max(365),
  lines: z.array(z.object({
    kind: z.enum(['project', 'work', 'expense']),
    description: text(500),
    details: z.array(text(500)).max(100).optional(),
    quantity: text(20),
    unitPrice: text(30),
    paymentId: z.number().int().positive().nullish(),
  })).max(200),
  paid: text(30),
  note: text(2000),
});

function fail(error: unknown): InvoiceActionResult {
  if (error instanceof InvoiceError) return { ok: false, errors: error.problems };
  if (error instanceof ForbiddenError) return { ok: false, errors: ['اجازهٔ صدورِ فاکتورِ این پروژه را ندارید.'] };
  return { ok: false, errors: ['ذخیره نشد.'] };
}

export async function issueInvoiceAction(projectId: number, input: unknown): Promise<InvoiceActionResult> {
  const parsed = Input.safeParse(input);
  if (!parsed.success || !Number.isInteger(projectId)) return { ok: false, errors: ['یکی از فیلدها بیش از اندازه بلند یا نادرست است.'] };
  try {
    const id = await issueInvoice(await requireActor(), projectId, parsed.data);
    revalidatePath(`/projects/${projectId}/invoice`);
    return { ok: true, id };
  } catch (error) {
    return fail(error);
  }
}

async function onPending(run: typeof deleteInvoice, projectId: number, invoiceId: number): Promise<InvoiceActionResult> {
  if (!Number.isInteger(projectId) || !Number.isInteger(invoiceId)) return { ok: false, errors: ['فاکتور پیدا نشد.'] };
  try {
    await run(await requireActor(), projectId, invoiceId);
    revalidatePath(`/projects/${projectId}/invoice`);
    return { ok: true, id: invoiceId };
  } catch (error) {
    return fail(error);
  }
}

/** «به مشتری فرستاده شد» — از این لحظه کارفرما می‌بیند و سند قفل است. */
export async function markInvoiceSentAction(projectId: number, invoiceId: number): Promise<InvoiceActionResult> {
  return onPending(markInvoiceSent, projectId, invoiceId);
}

export async function deleteInvoiceAction(projectId: number, invoiceId: number): Promise<InvoiceActionResult> {
  return onPending(deleteInvoice, projectId, invoiceId);
}

export async function cancelInvoiceAction(projectId: number, invoiceId: number): Promise<InvoiceActionResult> {
  if (!Number.isInteger(projectId) || !Number.isInteger(invoiceId)) return { ok: false, errors: ['فاکتور پیدا نشد.'] };
  try {
    const id = await cancelInvoice(await requireActor(), projectId, invoiceId);
    revalidatePath(`/projects/${projectId}/invoice`);
    return { ok: true, id };
  } catch (error) {
    return fail(error);
  }
}
