import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ChevronDown, FilePlus2 } from 'lucide-react';
import { currentActor } from '@/server/auth';
import { getInvoice } from '@/server/finance/invoice-service';
import { canIssueInvoice, listInvoices, type IssuedInvoice } from '@/server/finance/official-invoice';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ForbiddenError } from '@/domain/access/guard';
import { format, type Currency } from '@/domain/money/money';
import { EmptyState } from '@/components/ui/empty-state';
import { primeTranslations, t } from '@/i18n/server';
import { ltr } from '@/i18n/bidi';
import { PrintButton } from '@/components/print-button';
import { PageHeader, PageShell, Section } from '@/components/page-shell';
import { pageTitle } from '@/i18n/page-title';

export const generateMetadata = pageTitle('فاکتور');

/**
 * فاکتورهای پروژه: فهرستِ فاکتورهای رسمیِ صادرشده، دکمهٔ صدور، و زیرش صورت‌حسابِ زنده.
 *
 * ⚠️ صورت‌حسابِ زنده فاکتورِ رسمی **نیست** (۳.۳۱.۰): با هر تغییرِ قیمت عوض می‌شود و شمارهٔ
 * پیاپی ندارد؛ برای همین عنوانش «صورت‌حساب» است و شماره‌اش «مرجع».
 *
 * ⚠️ صفحهٔ جدا و ساده است تا `Ctrl+P` سندِ تمیز بدهد: بدونِ سایدبار،
 * بدونِ دکمه (کلاسِ `print:hidden`)، و با جدولی که در چاپ نمی‌شکند.
 */
export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  /**
   * ⚠️ هر صفحه **خودش** ترجمه را آماده می‌کند و به چیدمان تکیه نمی‌کند:
   * در ناوبریِ سمتِ کلاینت، Next فقط بخشِ صفحه را دوباره رندر می‌کند و
   * چیدمان را از درختِ کش‌شده برمی‌دارد — پس `primeTranslations()` ِ
   * چیدمان اجرا نمی‌شود و `t()` رشتهٔ فارسیِ مبدأ را برمی‌گرداند.
   * `cache()` تضمین می‌کند در هر درخواست فقط یک بار اجرا شود.
   */
  await primeTranslations();

  const actor = await currentActor();
  if (!actor) redirect('/login');

  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  let data, issued;
  try {
    data = await getInvoice(actor, id);
    issued = await listInvoices(actor, id);
  } catch (error) {
    if (error instanceof ForbiddenError) {
      // پورتِ افزونه: شناسهٔ ناموجود «پروژه یافت نشد» می‌گوید، نه «دسترسی ندارید».
      if (error.required === 'project.not_found') {
        return <PageShell><PageHeader back={{ href: `/projects/${id}`, label: t('پروژه') }} title={t('فاکتور')} /><EmptyState title={t("پروژه یافت نشد")} /></PageShell>;
      }
      return (
        <PageShell>
          <PageHeader back={{ href: `/projects/${id}`, label: t('پروژه') }} title={t('فاکتور')} />
          <EmptyState title={t("دسترسی ندارید")} description={t("دیدنِ فاکتور مجوزِ مالی می‌خواهد.")} />
        </PageShell>
      );
    }
    throw error;
  }

  // باطل‌شده و سندِ ابطالش در کارِ روزمره به کار نمی‌آیند؛ بسته می‌مانند.
  const voided = issued.filter((r) => r.cancelled || r.kind === 'storno');
  const active = issued.filter((r) => !voided.includes(r));

  const cur = data.currencyCode ?? '';
  // پورتِ `Money::format`: اعشار از خودِ ارز (تومان = ۰).
  const currency = { id: 0, code: cur, symbol: '', decimals: data.currencyDecimals } as Currency;
  const money = (v: string) => `${format(v, currency)} ${cur}`.trim();

  return (
    <main className="mx-auto grid w-full max-w-3xl gap-6 p-6 print:max-w-none print:p-0">
      <section className="grid gap-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">{t('فاکتورهای رسمی')}</h2>
          {canIssueInvoice(actor) && !actor.viewOnly && (
            <Button asChild size="sm">
              <Link href={`/projects/${id}/invoice/new`}><FilePlus2 />{t('صدورِ فاکتور')}</Link>
            </Button>
          )}
        </div>
        {issued.length === 0 ? (
          <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">{t('هنوز فاکتوری برای این پروژه صادر نشده است.')}</p>
        ) : (
          <>
            {active.length > 0 && <InvoiceList projectId={id} rows={active} />}
            {voided.length > 0 && (
              <details className="group" open={active.length === 0}>
                <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-md py-1 text-sm text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
                  <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
                  {t('باطل‌شده‌ها و سندهای ابطال ({n})', { n: voided.length })}
                </summary>
                <div className="mt-2"><InvoiceList projectId={id} rows={voided} /></div>
              </details>
            )}
          </>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <h2 className="text-base font-semibold">{t('صورت‌حسابِ پروژه')}</h2>
        <div className="flex items-center gap-3">
          {!data.issuable && (
            <span className="text-xs text-amber-700 dark:text-amber-500">
              {t("این پروژه کارفرما یا مبلغی ندارد؛ این صفحه صرفاً پیش‌نمایش است.")}
            </span>
          )}
          {data.rateMissing > 0 && (
            <span className="text-xs text-destructive">
              {t('{n} ردیف نرخِ تبدیل به ارزِ پروژه ندارد و با مبلغِ اسمی شمرده شده.', { n: data.rateMissing })}
            </span>
          )}
          <PrintButton />
        </div>
      </div>

      {/*
        ⚠️ برگهٔ سفید روی کاغذِ زمینه — فاکتور سند است و باید مثلِ یک برگ دیده شود.
        در چاپ قاب و زمینه برداشته می‌شود تا روی کاغذِ واقعی خطِ اضافه نیفتد.
      */}
      <article className="grid gap-6 rounded-xl border bg-card p-6 md:p-10 print:rounded-none print:border-0 print:bg-transparent print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
          <div className="grid gap-0.5">
            {/*
              ⚠️ لوگو از مسیرِ گیت‌شدهٔ فایل می‌آید (D-009)، نه لینکِ مستقیمِ
              ذخیره‌گاه. `next/image` اینجا لازم نیست: فاکتور چاپ می‌شود و
              بهینه‌سازیِ تصویر فقط یک لایهٔ اضافه است.
            */}
            {data.issuer.logoFileId && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/files/${data.issuer.logoFileId}`}
                alt={data.issuer.name}
                className="mb-2 h-14 w-auto max-w-[12rem] object-contain"
              />
            )}
            {data.issuer.name && <p className="text-lg font-bold">{data.issuer.name}</p>}
            {data.issuer.address && (
              <p className="text-xs whitespace-pre-line text-muted-foreground">{data.issuer.address}</p>
            )}
            {data.issuer.taxId && (
              <p className="text-xs text-muted-foreground">{t('شناسهٔ مالیاتی: {id}', { id: ltr(data.issuer.taxId) })}</p>
            )}
            {(data.issuer.phone || data.issuer.email) && (
              <p className="text-xs text-muted-foreground">
                {[data.issuer.phone, data.issuer.email].filter(Boolean).join(' · ')}
              </p>
            )}
            {data.issuer.website && (
              <p className="text-xs text-muted-foreground">{data.issuer.website}</p>
            )}
          </div>

          <table className="text-sm">
            <tbody>
              <tr>
                <td className="pe-3 text-muted-foreground">{t("شمارهٔ مرجع")}</td>
                <td className="num font-semibold" dir="ltr">{data.number}</td>
              </tr>
              <tr>
                <td className="pe-3 text-muted-foreground">{t("تاریخ")}</td>
                <td className="num" dir="ltr">{data.issuedOn}</td>
              </tr>
            </tbody>
          </table>
        </header>

        <section className="grid gap-0.5">
          <p className="text-xs text-muted-foreground">{t("صورت‌حساب برای")}</p>
          {data.clients.length > 0 && (
            <p className="font-medium">{data.clients.join(t('، '))}</p>
          )}
          <p className="text-sm text-muted-foreground">{t('پروژه: {title}', { title: data.project.title })}</p>
        </section>

        <section>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-start">
                <th className="py-2 text-start font-medium">{t("شرح")}</th>
                <th className="py-2 text-start font-medium">{t("تاریخ")}</th>
                <th className="py-2 text-end font-medium">{t("مبلغ")}</th>
              </tr>
            </thead>
            <tbody>
              {data.charges.map((line, i) => (
                <tr key={i} className="border-b last:border-0">
                  <td className="py-2">{t(line.description)}</td>
                  <td className="num py-2" dir="ltr">{line.date ?? '—'}</td>
                  <td className="num py-2 text-end">{money(line.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2">
                <th colSpan={2} className="py-2 text-start">{t("مجموع صورت‌حساب")}</th>
                <th className="num py-2 text-end">{money(data.totals.totalDue)}</th>
              </tr>
            </tfoot>
          </table>
        </section>

        {data.receipts.length > 0 && (
          <Section title={t("پرداخت‌های دریافت‌شده")}>
            <table className="w-full text-sm">
              <tbody>
                {data.receipts.map((line, i) => (
                  <tr key={i} className="border-b last:border-0">
                    <td className="py-2">{t(line.description)}</td>
                    <td className="num py-2" dir="ltr">{line.date ?? '—'}</td>
                    <td className="num py-2 text-end">{money(line.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        )}

        <section className="flex justify-end">
          <table className="min-w-72 text-sm">
            <tbody>
              <tr>
                <td className="py-1.5 text-muted-foreground">{t("مجموع صورت‌حساب")}</td>
                <td className="num py-1.5 text-end">{money(data.totals.totalDue)}</td>
              </tr>
              <tr>
                <td className="py-1.5 text-muted-foreground">{t("پرداخت‌شده")}</td>
                <td className="num py-1.5 text-end">{money(data.totals.paid)}</td>
              </tr>
              <tr className="border-t-2">
                <td className="py-2 font-bold text-destructive">{t("ماندهٔ قابل پرداخت")}</td>
                <td className="num py-2 text-end text-base font-bold text-destructive">
                  {money(data.totals.remaining)}
                </td>
              </tr>
            </tbody>
          </table>
        </section>

        {data.issuer.bank && (
          <section className="grid gap-1 border-t pt-4">
            <h2 className="text-sm font-semibold">{t("اطلاعاتِ پرداخت")}</h2>
            <p className="text-xs whitespace-pre-line text-muted-foreground">{data.issuer.bank}</p>
          </section>
        )}

        {data.issuer.footer && (
          <p className="border-t pt-4 text-xs whitespace-pre-line text-muted-foreground">
            {data.issuer.footer}
          </p>
        )}
      </article>
    </main>
  );
}

function InvoiceList({ projectId, rows }: { projectId: number; rows: IssuedInvoice[] }) {
  return (
    <ul className="divide-y rounded-xl border bg-card">
      {rows.map((row) => (
        <li key={row.id}>
          <Link href={`/projects/${projectId}/invoice/${row.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm transition-colors hover:bg-accent/50">
            <bdi className="num font-semibold">{row.number}</bdi>
            <span className="num text-muted-foreground" dir="ltr">{row.issuedOn}</span>
            {row.kind === 'storno' && <Badge variant="outline">{t('ابطالِ {number}', { number: ltr(row.relatedNumber ?? '') })}</Badge>}
            {row.cancelled && <Badge variant="outline" className="text-destructive">{t('باطل‌شده')}</Badge>}
            {!row.sent && !row.cancelled && row.kind === 'invoice' && (
              <Badge variant="outline" className="text-amber-700 dark:text-amber-400">{t('فرستاده نشده')}</Badge>
            )}
            <span dir="ltr" className={`num ms-auto font-medium${row.cancelled ? ' text-muted-foreground line-through' : ''}`}>
              {format(row.gross, { id: 0, code: row.currency.code, symbol: '', decimals: row.currency.decimals })} {row.currency.code}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
