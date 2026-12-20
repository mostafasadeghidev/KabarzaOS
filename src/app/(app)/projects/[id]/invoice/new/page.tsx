import { notFound, redirect } from 'next/navigation';
import { currentActor } from '@/server/auth';
import { getInvoice } from '@/server/finance/invoice-service';
import { invoiceFormData } from '@/server/finance/official-invoice';
import { ForbiddenError } from '@/domain/access/guard';
import { primeTranslations, t } from '@/i18n/server';
import { pageTitle } from '@/i18n/page-title';
import { PageHeader, PageShell } from '@/components/page-shell';
import { EmptyState } from '@/components/ui/empty-state';
import { InvoiceForm } from './invoice-form';

export const generateMetadata = pageTitle('صدورِ فاکتور');

/** صدورِ فاکتورِ رسمی (۳.۳۱.۰) — فرم، پیش‌نمایش، صدور. */
export default async function NewInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await primeTranslations();
  const actor = await currentActor();
  if (!actor) redirect('/login');
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const header = <PageHeader back={{ href: `/projects/${id}/invoice`, label: t('فاکتور') }} title={t('صدورِ فاکتور')} />;
  let data;
  try {
    const [form, live] = await Promise.all([invoiceFormData(actor, id), getInvoice(actor, id)]);
    data = {
      ...form,
      price: live.charges[0]?.amount ?? '0',
      expenses: live.expenses,
      paid: live.totals.paid,
      rateMissing: live.rateMissing,
    };
  } catch (error) {
    if (!(error instanceof ForbiddenError)) throw error;
    return (
      <PageShell>
        {header}
        <EmptyState title={t('دسترسی ندارید')} description={t('صدورِ فاکتور مجوزِ مدیریتِ مالی یا پروژه می‌خواهد.')} />
      </PageShell>
    );
  }
  return (
    <PageShell className="print:block print:p-0">
      <div className="print:hidden">{header}</div>
      <InvoiceForm data={data} />
    </PageShell>
  );
}
