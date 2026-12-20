import {
  docDate, docMoney, docNumber, fillDoc, INVOICE_TEXT, splitTaxIds, type InvoiceDoc,
} from '@/domain/finance/official-invoice';

/**
 * برگهٔ فاکتور — چیدمانِ رایجِ نامهٔ تجاریِ آلمانی (سبکِ DIN 5008): سربرگ، نشانیِ
 * گیرنده روبه‌روی مشخصاتِ سند، جدولِ ردیف‌ها، جمع‌ها، و پانویسِ سه‌ستونه.
 *
 * ⚠️ رنگ‌ها ثابت‌اند و به تمِ برنامه وابسته نیستند: این یک کاغذ است و در حالتِ
 * تیره هم باید همان‌طور دیده شود که چاپ می‌شود.
 * ⚠️ متن‌ها از `INVOICE_TEXT` (زبانِ سند) می‌آیند، نه از `t()` (زبانِ بیننده).
 */
export function InvoiceSheet({ doc, draft = false, cancelled = false }: {
  doc: InvoiceDoc;
  draft?: boolean;
  /** نشانِ «باطل‌شده» — روی خودِ سندِ قدیمی، بی دست‌زدن به محتوایش. */
  cancelled?: boolean;
}) {
  const x = INVOICE_TEXT[doc.lang];
  const code = doc.currency.code;
  const money = (v: string) => docMoney(v, doc);
  const full = (v: string) => `${money(v)} ${code}`;
  const ids = splitTaxIds(doc.issuer);
  const senderLine = [doc.issuer.name, ...doc.issuer.address.split('\n')].map((s) => s.trim()).filter(Boolean).join(' · ');
  const oneDay = doc.serviceFrom === doc.serviceTo;
  const title = doc.kind === 'storno' ? x.storno : x.invoice;
  const facts: Array<[string, string]> = [
    [x.number, draft ? x.draft : doc.number],
    [x.date, docDate(doc.issuedOn, doc.lang)],
    [oneDay ? x.serviceDay : x.service, oneDay
      ? docDate(doc.serviceFrom, doc.lang)
      : `${docDate(doc.serviceFrom, doc.lang)} – ${docDate(doc.serviceTo, doc.lang)}`],
    ...(doc.dueOn ? [[x.due, docDate(doc.dueOn, doc.lang)] as [string, string]] : []),
    ...(doc.recipient.vatId ? [[x.customerVat, doc.recipient.vatId] as [string, string]] : []),
  ];
  const work = doc.lines.filter((l) => l.kind !== 'expense');
  const expenses = doc.lines.filter((l) => l.kind === 'expense');
  const rate = docNumber(doc.vat.rate, doc.lang);
  const legal = doc.vat.mode === 'small_business' ? x.small_business : doc.vat.mode === 'reverse_charge' ? x.reverse_charge : '';
  const payable = doc.totals.open ?? doc.totals.gross;

  const row = (l: InvoiceDoc['lines'][number], no: number) => (
    <tr key={no} className="border-b border-neutral-200 align-top break-inside-avoid">
      <td className="py-2.5 pe-2 text-neutral-500 tabular-nums">{no}</td>
      <td className="py-2.5 pe-3">
        <span className="font-medium whitespace-pre-line">{l.description}</span>
        {l.details && l.details.length > 0 && (
          <ul className="mt-1 list-disc ps-4 text-[0.92em] leading-relaxed text-neutral-600">
            {l.details.map((d, i) => <li key={i}>{d}</li>)}
          </ul>
        )}
        {/* روی برگهٔ باریک (گوشی) تعداد و قیمتِ واحد زیرِ شرح می‌آیند. */}
        <span className="mt-0.5 block text-[0.92em] text-neutral-500 tabular-nums @lg/sheet:hidden" dir="ltr">
          {docNumber(l.quantity, doc.lang)} × {money(l.unitPrice)}
        </span>
      </td>
      <td className="hidden py-2.5 pe-3 text-end tabular-nums @lg/sheet:table-cell" dir="ltr">{docNumber(l.quantity, doc.lang)}</td>
      <td className="hidden py-2.5 pe-3 text-end whitespace-nowrap tabular-nums @lg/sheet:table-cell" dir="ltr">{money(l.unitPrice)}</td>
      <td className="py-2.5 text-end whitespace-nowrap tabular-nums" dir="ltr">{money(l.amount)}</td>
    </tr>
  );

  return (
    <div className="@container/sheet">
      <article
        data-invoice-sheet
        lang={doc.lang}
        dir={doc.lang === 'fa' ? 'rtl' : 'ltr'}
        className="relative flex min-h-[60rem] flex-col text-start gap-8 print:gap-5 print:[&_td]:py-1 rounded-lg border border-neutral-200 bg-white p-5 text-[13px] leading-normal text-neutral-900 shadow-sm @lg/sheet:p-12 print:min-h-[260mm] print:rounded-none print:border-0 print:p-0 print:text-[9.5pt] print:shadow-none"
      >
        {cancelled && (
          <p className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-center font-semibold text-red-700">
            {doc.lang === 'de' ? 'Storniert' : doc.lang === 'en' ? 'Cancelled' : 'باطل‌شده'}
          </p>
        )}

        <header className="flex items-start justify-between gap-6">
          <div className="min-w-0">
            {doc.issuer.logo
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={doc.issuer.logo} alt={doc.issuer.name} className="h-14 w-auto max-w-[13rem] object-contain" />
              : <p className="text-xl font-bold">{doc.issuer.name}</p>}
          </div>
          <div className="text-end text-[0.9em] leading-relaxed text-neutral-600">
            {doc.issuer.logo && <p className="font-semibold text-neutral-900">{doc.issuer.name}</p>}
            <p className="whitespace-pre-line">{doc.issuer.address}</p>
          </div>
        </header>

        <section className="grid gap-6 @lg/sheet:grid-cols-[1fr_auto] @lg/sheet:gap-10">
          <div className="min-w-0">
            <p className="mb-2 w-fit max-w-full border-b border-neutral-300 pb-0.5 text-[0.72em] text-neutral-500">{senderLine}</p>
            <p className="font-semibold whitespace-pre-line">{doc.recipient.name || '—'}</p>
            <p className="whitespace-pre-line">{doc.recipient.address}</p>
          </div>
          <table className="h-fit text-[0.95em]">
            <tbody>
              {facts.map(([label, value]) => (
                <tr key={label}>
                  <td className="py-0.5 pe-6 text-neutral-500">{label}</td>
                  <td className="py-0.5 text-end font-medium whitespace-nowrap tabular-nums"><bdi>{value}</bdi></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="grid gap-2">
          <h1 className="text-xl font-bold">{title} <bdi className="whitespace-nowrap">{draft ? '' : doc.number}</bdi></h1>
          {doc.project && <p className="text-neutral-600">{x.project}: <bdi>{doc.project}</bdi></p>}
          <p>
            {doc.cancels
              ? fillDoc(x.cancels, { number: doc.cancels.number, date: docDate(doc.cancels.issuedOn, doc.lang) })
              : x.intro}
          </p>
        </section>

        <section>
          <table className="w-full">
            <thead>
              <tr className="border-y border-neutral-900 text-[0.92em]">
                <th className="w-9 py-2 pe-2 text-start font-semibold">{x.pos}</th>
                <th className="py-2 pe-3 text-start font-semibold">{x.description}</th>
                <th className="hidden py-2 pe-3 text-end font-semibold @lg/sheet:table-cell">{x.qty}</th>
                <th className="hidden py-2 pe-3 text-end font-semibold whitespace-nowrap @lg/sheet:table-cell">{x.unit} ({code})</th>
                <th className="py-2 text-end font-semibold whitespace-nowrap">{x.amount} ({code})</th>
              </tr>
            </thead>
            <tbody>
              {work.map((l, i) => row(l, i + 1))}
              {expenses.length > 0 && work.length > 0 && (
                <tr className="border-b border-neutral-200 bg-neutral-50">
                  <td colSpan={5} className="px-2 py-1.5 text-[0.92em] font-semibold text-neutral-600">{x.expenses}</td>
                </tr>
              )}
              {expenses.map((l, i) => row(l, work.length + i + 1))}
            </tbody>
          </table>
          {doc.vat.included && <p className="mt-1.5 text-[0.85em] text-neutral-500">{x.grossHint}</p>}

          <div className="mt-4 flex justify-end break-inside-avoid">
            <table className="w-full max-w-sm">
              <tbody>
                <TotalRow label={x.net} value={full(doc.totals.net)} />
                {doc.vat.mode === 'standard' && (
                  <TotalRow label={fillDoc(doc.vat.included ? x.vatIncl : x.vat, { rate })} value={full(doc.totals.vat)} />
                )}
                <TotalRow label={x.gross} value={full(doc.totals.gross)} strong />
                {doc.totals.paid !== null && <TotalRow label={x.paid} value={full(doc.totals.paid.startsWith('-') || Number(doc.totals.paid) === 0 ? doc.totals.paid : `-${doc.totals.paid}`)} />}
                {doc.totals.open !== null && <TotalRow label={x.open} value={full(doc.totals.open)} strong />}
              </tbody>
            </table>
          </div>
        </section>

        <section className="grid gap-2 break-inside-avoid">
          {legal && <p className="font-medium">{legal}</p>}
          {doc.vat.note && <p className="whitespace-pre-line">{doc.vat.note}</p>}
          {doc.kind === 'invoice' && (Number(payable) > 0
            ? doc.dueOn && <p>{fillDoc(x.pay, { amount: `\u2068${full(payable)}\u2069`, date: docDate(doc.dueOn, doc.lang), number: draft ? '…' : doc.number })}</p>
            : <p>{x.settled}</p>)}
          {doc.note && <p className="whitespace-pre-line">{doc.note}</p>}
          {doc.issuer.footer && <p className="whitespace-pre-line text-neutral-600">{doc.issuer.footer}</p>}
        </section>

        <footer className="mt-auto grid gap-4 border-t border-neutral-300 pt-3 text-[0.78em] leading-relaxed text-neutral-600 break-inside-avoid @lg/sheet:grid-cols-3">
          <div>
            <p className="font-semibold text-neutral-800">{doc.issuer.name}</p>
            <p className="whitespace-pre-line">{doc.issuer.address}</p>
            {ids.taxNumber && <p>{x.taxNumber}: <bdi>{ids.taxNumber}</bdi></p>}
            {ids.vatId && <p>{x.vatId}: <bdi>{ids.vatId}</bdi></p>}
          </div>
          <div>
            {(doc.issuer.phone || doc.issuer.email || doc.issuer.website) && <p className="font-semibold text-neutral-800">{x.contact}</p>}
            {[doc.issuer.phone, doc.issuer.email, doc.issuer.website].filter(Boolean).map((v) => <p key={v}><bdi>{v}</bdi></p>)}
          </div>
          <div>
            {doc.issuer.bank && <><p className="font-semibold text-neutral-800">{x.bank}</p><p className="whitespace-pre-line">{doc.issuer.bank}</p></>}
          </div>
        </footer>
      </article>
      {/* کاغذِ A4 با حاشیهٔ ثابت — فقط در صفحه‌ای که برگه روی آن است. */}
      <style>{'@media print { @page { size: A4; margin: 15mm; } }'}</style>
    </div>
  );
}

function TotalRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <tr className={strong ? 'border-t border-neutral-900 text-[1.08em] font-bold' : undefined}>
      <td className="py-1.5 pe-4">{label}</td>
      <td className="py-1.5 text-end whitespace-nowrap tabular-nums" dir="ltr">{value}</td>
    </tr>
  );
}
