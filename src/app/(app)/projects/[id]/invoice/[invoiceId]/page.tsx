import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { currentActor } from '@/server/auth';
import { canIssueInvoice, getIssuedInvoice } from '@/server/finance/official-invoice';
import { ForbiddenError } from '@/domain/access/guard';
import { primeTranslations, t } from '@/i18n/server';
import { pageTitle } from '@/i18n/page-title';
import { PageHeader, PageShell } from '@/components/page-shell';
import { PrintButton } from '@/components/print-button';
import { Button } from '@/components/ui/button';
import { InvoiceSheet } from '../invoice-sheet';
import { CancelInvoiceButton } from '../cancel-button';

export const generateMetadata = pageTitle('فاکتور');

/** سندِ صادرشده — فقط از عکسِ ثبت‌شده، نه دادهٔ زندهٔ پروژه. */
export default async function IssuedInvoicePage({ params }: { params: Promise<{ id: string; invoiceId: string }> }) {
  await primeTranslations();
  const actor = await currentActor();
  if (!actor) redirect('/login');
  const raw = await params;
  const id = Number(raw.id);
  const invoiceId = Number(raw.invoiceId);
  if (!Number.isInteger(id) || !Number.isInteger(invoiceId) || id <= 0 || invoiceId <= 0) notFound();

  const found = await getIssuedInvoice(actor, id, invoiceId).catch((error: unknown) => {
    // ⚠️ بی‌دسترسی هم «پیدا نشد» می‌گیرد تا وجودِ فاکتور لو نرود.
    if (error instanceof ForbiddenError) return null;
    throw error;
  });
  if (!found) notFound();

  return (
    <PageShell className="print:block print:p-0">
      <div className="print:hidden">
        <PageHeader
          back={{ href: `/projects/${id}/invoice`, label: t('فاکتور') }}
          title={found.doc.number}
          actions={
            <>
              <Button asChild size="sm" variant="outline"><Link href={`/projects/${id}/invoice`}>{t('همهٔ فاکتورها')}</Link></Button>
              {canIssueInvoice(actor) && !actor.viewOnly && !found.isStorno && !found.cancelled && (
                <CancelInvoiceButton projectId={id} invoiceId={invoiceId} number={found.doc.number} />
              )}
              <PrintButton />
            </>
          }
        />
      </div>
      <div className="mx-auto w-full max-w-4xl print:max-w-none">
        <InvoiceSheet doc={found.doc} cancelled={found.cancelled} />
      </div>
    </PageShell>
  );
}
