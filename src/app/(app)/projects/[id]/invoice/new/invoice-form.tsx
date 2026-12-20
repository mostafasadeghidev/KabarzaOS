'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Eye, FileCheck2, Pencil, Plus, Trash2 } from 'lucide-react';
import { issueInvoiceAction } from '../../../_form/invoice-actions';
import { InvoiceSheet } from '../invoice-sheet';
import {
  buildInvoice, computeTotals, INVOICE_LANG_LABELS, INVOICE_LANGS, INVOICE_TEXT, invoiceProblems, VAT_MODE_LABELS, VAT_MODES,
  type InvoiceInput, type InvoiceIssuer, type InvoiceLang, type InvoiceLineInput, type VatMode,
} from '@/domain/finance/official-invoice';
import { format } from '@/domain/money/money';
import { Panel } from '@/components/page-shell';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useConfirm } from '@/components/ui/confirm';
import { DatePicker } from '@/components/ui/date-picker';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useT } from '@/i18n/client';

export interface InvoiceFormData {
  project: { id: number; title: string; regDate: string | null };
  currency: { code: string; decimals: number };
  issuer: InvoiceIssuer;
  today: string;
  recipient: { name: string; address: string; vatId: string };
  lang: InvoiceLang;
  defaults: { vatMode: VatMode | ''; vatRate: string; vatNote: string; pricesIncludeVat: boolean; dueDays: number };
  previous: Array<{ number: string; gross: string }>;
  invoicedPaymentIds: number[];
  invoicedWork: number;
  price: string;
  expenses: Array<{ id: number; note: string; date: string | null; amount: string }>;
  paid: string;
  rateMissing: number;
}

interface WorkRow { key: number; text: string; quantity: string; price: string }

/**
 * فرمِ صدور: «قیمتِ کلِ پروژه» یا «کارهای انجام‌شده»، به‌علاوهٔ هزینه‌ها.
 *
 * ⚠️ پیش‌نمایش با همان `buildInvoice` ِ سرور ساخته می‌شود؛ شماره تا لحظهٔ صدور گرفته
 * نمی‌شود، پس رها کردنِ فرم شماره‌ای را نمی‌سوزاند.
 */
export function InvoiceForm({ data }: { data: InvoiceFormData }) {
  const t = useT();
  const router = useRouter();
  const confirm = useConfirm();
  const [pending, start] = useTransition();
  const { currency } = data;
  const money = (v: string) => `${format(v, { id: 0, symbol: '', ...currency })} ${currency.code}`.trim();

  const [lang, setLang] = useState<InvoiceLang>(data.lang);
  const [recipient, setRecipient] = useState(data.recipient);
  const [mode, setMode] = useState<'total' | 'works'>('total');
  const [total, setTotal] = useState({
    text: '', price: Math.max(0, Number(data.price) - data.invoicedWork).toFixed(currency.decimals),
  });
  const nextKey = useRef(1);
  const [works, setWorks] = useState<WorkRow[]>([{ key: 0, text: '', quantity: '1', price: '' }]);
  const [expenses, setExpenses] = useState(() => data.expenses.map((e) => {
    const done = data.invoicedPaymentIds.includes(e.id);
    return { ...e, text: e.note, on: !done, done };
  }));
  const [vat, setVat] = useState({
    mode: data.defaults.vatMode,
    rate: Number(data.defaults.vatRate) > 0 ? String(Number(data.defaults.vatRate)) : '',
    note: data.defaults.vatNote,
    included: data.defaults.pricesIncludeVat,
  });
  const [from, setFrom] = useState(data.project.regDate && data.project.regDate <= data.today ? data.project.regDate : data.today);
  const [to, setTo] = useState(data.today);
  const [dueDays, setDueDays] = useState(String(data.defaults.dueDays));
  // ⚠️ با فاکتورِ دوم، جمعِ پرداخت‌های کلِ پروژه دیگر مالِ همین سند نیست؛ پس خاموش شروع می‌شود.
  const [showPaid, setShowPaid] = useState(Number(data.paid) > 0 && data.previous.length === 0);
  const [paid, setPaid] = useState(data.paid);
  const [note, setNote] = useState('');
  const [view, setView] = useState<'form' | 'preview'>('form');
  const [errors, setErrors] = useState<string[]>([]);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (errors.length > 0) errorRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [errors]);

  const defaultTitle = data.project.title;
  const filled = works.filter((w) => w.text.trim() || w.price.trim());
  const priced = filled.filter((w) => w.price.trim());
  /** کارها مبلغِ جدا ندارند ← یک ردیف با قیمتِ پروژه و فهرستِ کارها زیرش. */
  const worksPlain = mode === 'works' && priced.length === 0;
  const halfPriced = mode === 'works' && priced.length > 0 && priced.length < filled.length;

  const lines: InvoiceLineInput[] = [];
  if (mode === 'total' || worksPlain) {
    // ⚠️ مبلغِ صفر یعنی «این فاکتور فقط هزینه‌ها» — ردیفِ صفر روی سند نمی‌آید.
    if (Number(total.price) > 0 || worksPlain) {
      lines.push({
        kind: 'project', description: total.text.trim() || defaultTitle, quantity: '1', unitPrice: total.price || '0',
        details: worksPlain ? filled.map((w) => w.text) : [],
      });
    }
  } else {
    for (const w of filled) lines.push({ kind: 'work', description: w.text, quantity: w.quantity, unitPrice: w.price });
  }
  for (const e of expenses) {
    if (e.on) lines.push({ kind: 'expense', description: e.text.trim() || INVOICE_TEXT[lang].expenses, quantity: '1', unitPrice: e.amount, paymentId: e.id });
  }

  const input: InvoiceInput = {
    lang, vatMode: vat.mode, vatRate: vat.rate, vatNote: vat.note, pricesIncludeVat: vat.mode === 'standard' && vat.included,
    recipient, serviceFrom: from, serviceTo: to, dueDays: Math.min(365, Math.max(0, Math.trunc(Number(dueDays)) || 0)),
    lines, paid: showPaid ? paid : '', note,
  };
  const totals = computeTotals(lines, { mode: vat.mode, rate: vat.rate, included: input.pricesIncludeVat }, currency.decimals);

  function preview() {
    const found = currency.code ? [] : ['پروژه ارز ندارد؛ اول ارزِ پروژه را مشخص کنید.'];
    if (mode === 'works' && filled.length === 0) found.push('کارهای انجام‌شده را بنویسید.');
    if (halfPriced) found.push('یا برای همهٔ کارها مبلغ بنویسید یا برای هیچ‌کدام.');
    else found.push(...invoiceProblems(input, data.issuer, currency.decimals));
    setErrors(found);
    if (found.length > 0) return;
    setView('preview');
    window.scrollTo({ top: 0 });
  }

  async function issue() {
    const yes = await confirm({
      title: t('فاکتور صادر شود؟'),
      description: t('فاکتور شمارهٔ رسمی می‌گیرد. تا وقتی «به مشتری فرستاده شد» را نزده‌اید، کارفرما آن را نمی‌بیند و اگر اشتباه بود می‌شود پاکش کرد.'),
      confirmLabel: t('صدورِ فاکتور'),
      destructive: false,
    });
    if (!yes) return;
    start(async () => {
      const result = await issueInvoiceAction(data.project.id, input);
      if (result.ok) router.push(`/projects/${data.project.id}/invoice/${result.id}`);
      else { setErrors(result.errors); setView('form'); }
    });
  }

  if (view === 'preview') {
    const doc = buildInvoice(input, { number: '', issuedOn: data.today, project: data.project.title, currency, issuer: data.issuer });
    return (
      <div className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
          <p className="text-sm text-muted-foreground">{t('پیش‌نمایش است؛ هنوز هیچ فاکتوری صادر نشده.')}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setView('form')} disabled={pending}><Pencil />{t('برگشت به ویرایش')}</Button>
            <Button type="button" onClick={issue} disabled={pending}>
              {pending ? <><Spinner />{t('در حالِ صدور…')}</> : <><FileCheck2 />{t('صدورِ فاکتور')}</>}
            </Button>
          </div>
        </div>
        <InvoiceSheet doc={doc} draft />
      </div>
    );
  }

  const { issuer } = data;
  const missingCompany = !issuer.name.trim() || !issuer.address.trim() || (!issuer.taxId.trim() && !issuer.vatId.trim());
  const worksSum = computeTotals(
    priced.map((w) => ({ quantity: w.quantity, unitPrice: w.price })), { mode: '', rate: '0', included: false }, currency.decimals,
  ).net;
  const setWork = (key: number, patch: Partial<WorkRow>) => setWorks(works.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  return (
    <form
      className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-4"
      onSubmit={(e) => { e.preventDefault(); preview(); }}
      noValidate
    >
      {errors.length > 0 && (
        <Alert variant="destructive" ref={errorRef}>
          <AlertTitle>{t('پیش از صدور این‌ها را کامل کنید:')}</AlertTitle>
          <AlertDescription><ul className="list-disc ps-4">{errors.map((e) => <li key={e}>{t(e)}</li>)}</ul></AlertDescription>
        </Alert>
      )}
      {missingCompany && (
        <Alert>
          <AlertTitle>{t('مشخصاتِ شرکت کامل نیست')}</AlertTitle>
          <AlertDescription>
            <p>{t('نام، نشانی و شمارهٔ مالیاتیِ شرکت باید روی فاکتور باشد.')}</p>
            <Link className="font-medium text-foreground underline underline-offset-4" href="/settings?tab=company">{t('مشخصاتِ شرکت')}</Link>
          </AlertDescription>
        </Alert>
      )}
      {data.previous.length > 0 && (
        <Alert>
          <AlertTitle>{t('برای این پروژه پیش‌تر فاکتور صادر شده است')}</AlertTitle>
          <AlertDescription>
            <ul>
              {data.previous.map((p) => (
                <li key={p.number} className="num"><bdi>{p.number}</bdi> — <bdi>{money(p.gross)}</bdi></li>
              ))}
            </ul>
            <p>{t('مبلغِ پیشنهادیِ پایین، قیمتِ پروژه منهای مبلغِ فاکتورشده است.')}</p>
          </AlertDescription>
        </Alert>
      )}
      {data.rateMissing > 0 && (
        <p className="text-sm text-destructive">
          {t('{n} ردیف نرخِ تبدیل به ارزِ پروژه ندارد و با مبلغِ اسمی شمرده شده.', { n: data.rateMissing })}
        </p>
      )}

      <Panel title={t('مشتری')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="i-name">{t('نامِ شرکت یا شخص')}</FieldLabel>
            <Input id="i-name" maxLength={300} value={recipient.name} onChange={(e) => setRecipient({ ...recipient, name: e.target.value })} />
          </Field>
          <Field>
            <FieldLabel htmlFor="i-vat">{vat.mode === 'reverse_charge' ? t('شناسهٔ مالیات بر ارزش افزوده') : t('شناسهٔ مالیاتیِ مشتری (اختیاری)')}</FieldLabel>
            <Input id="i-vat" className="num" dir="ltr" maxLength={60} value={recipient.vatId} onChange={(e) => setRecipient({ ...recipient, vatId: e.target.value })} />
          </Field>
          <Field className="sm:col-span-2">
            <FieldLabel htmlFor="i-address">{t('نشانیِ کامل')}</FieldLabel>
            <Textarea id="i-address" rows={3} maxLength={1000} dir="auto" value={recipient.address} onChange={(e) => setRecipient({ ...recipient, address: e.target.value })} />
            <FieldDescription>{t('برای فاکتورِ بعدیِ همین مشتری به یاد می‌ماند.')}</FieldDescription>
          </Field>
        </div>
      </Panel>

      <Panel title={t('چه چیزی فاکتور شود؟')}>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t('چه چیزی فاکتور شود؟')}>
          <Choice checked={mode === 'total'} onPick={() => setMode('total')} label={t('قیمتِ کلِ پروژه')} hint={t('یک ردیفِ ساده با مبلغِ پروژه')} />
          <Choice checked={mode === 'works'} onPick={() => setMode('works')} label={t('کارهای انجام‌شده')} hint={t('فهرستِ کارها، با مبلغِ جدا یا بی آن')} />
        </div>

        {mode === 'works' && (
          <div className="grid gap-2">
            {works.map((w, i) => (
              <div key={w.key} className="grid grid-cols-[4.5rem_1fr_auto] items-start gap-2 border-b pb-2 last:border-0 sm:grid-cols-[1fr_5rem_10rem_auto] sm:border-0 sm:pb-0">
                <Input
                  className="col-span-3 sm:col-span-1" dir="auto" maxLength={500} value={w.text}
                  aria-label={t('شرحِ کار')} placeholder={t('شرحِ کار')}
                  onChange={(e) => setWork(w.key, { text: e.target.value })}
                />
                <Input
                  className="num" dir="ltr" maxLength={10} value={w.quantity}
                  aria-label={t('تعداد')} placeholder={t('تعداد')}
                  onChange={(e) => setWork(w.key, { quantity: e.target.value })}
                />
                <Input
                  className="num" inputMode="decimal" value={w.price}
                  aria-label={t('قیمتِ واحد (اختیاری)')} placeholder={t('قیمتِ واحد (اختیاری)')}
                  onChange={(e) => setWork(w.key, { price: e.target.value })}
                />
                <IconButton
                  type="button" variant="ghost" label={t('حذفِ ردیفِ {n}', { n: i + 1 })} disabled={works.length === 1}
                  onClick={() => setWorks(works.filter((x) => x.key !== w.key))}
                >
                  <Trash2 />
                </IconButton>
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button" size="sm" variant="outline"
                onClick={() => setWorks([...works, { key: nextKey.current++, text: '', quantity: '1', price: '' }])}
              >
                <Plus />{t('افزودنِ کار')}
              </Button>
              {priced.length > 0 && (
                <p className="text-[13px] text-muted-foreground">
                  {t('جمعِ کارها')}: <bdi className="num">{money(worksSum)}</bdi> · {t('قیمتِ پروژه')}: <bdi className="num">{money(data.price)}</bdi>
                </p>
              )}
            </div>
          </div>
        )}

        {(mode === 'total' || worksPlain) && (
          <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
            <Field>
              <FieldLabel htmlFor="i-total-text">{t('عنوانِ ردیف')}</FieldLabel>
              <Input id="i-total-text" dir="auto" maxLength={500} placeholder={defaultTitle} value={total.text} onChange={(e) => setTotal({ ...total, text: e.target.value })} />
            </Field>
            <Field>
              <FieldLabel htmlFor="i-total-price">{t('مبلغ ({code})', { code: currency.code })}</FieldLabel>
              <Input id="i-total-price" className="num" inputMode="decimal" value={total.price} onChange={(e) => setTotal({ ...total, price: e.target.value })} />
            </Field>
            {worksPlain && (
              <p className="text-[13px] text-muted-foreground sm:col-span-2">
                {t('تا وقتی برای کارها قیمت ننویسید، فهرستشان زیرِ همین ردیف و با همین مبلغ می‌آید.')}
              </p>
            )}
          </div>
        )}
      </Panel>

      {expenses.length > 0 && (
        <Panel title={t('هزینه‌های پروژه')} description={t('هر هزینه‌ای که تیک دارد روی فاکتور می‌آید.')}>
          <div className="grid gap-2">
            {expenses.map((e) => {
              const change = (patch: Partial<typeof e>) => setExpenses(expenses.map((x) => (x.id === e.id ? { ...x, ...patch } : x)));
              return (
                <div key={e.id} className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1">
                  <Checkbox checked={e.on} onCheckedChange={(v) => change({ on: v === true })} aria-label={e.note || t('هزینهٔ پروژه')} />
                  <Input
                    dir="auto" maxLength={500} value={e.text} disabled={!e.on} placeholder={INVOICE_TEXT[lang].expenses}
                    aria-label={t('شرحِ هزینه')} onChange={(ev) => change({ text: ev.target.value })}
                  />
                  <bdi className="num text-sm whitespace-nowrap">{money(e.amount)}</bdi>
                  {e.done && <p className="col-start-2 text-xs text-muted-foreground">{t('در فاکتورِ قبلی آمده است')}</p>}
                </div>
              );
            })}
          </div>
        </Panel>
      )}

      <Panel title={t('مالیات')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="i-vat-mode">{t('نوعِ مالیات')}</FieldLabel>
            <NativeSelect id="i-vat-mode" containerClassName="w-full" value={vat.mode} onChange={(e) => setVat({ ...vat, mode: e.target.value as VatMode | '' })}>
              <NativeSelectOption value="">{t('هنوز مشخص نشده')}</NativeSelectOption>
              {VAT_MODES.map((m) => <NativeSelectOption key={m} value={m}>{t(VAT_MODE_LABELS[m])}</NativeSelectOption>)}
            </NativeSelect>
          </Field>
          {vat.mode === 'standard' && (
            <>
              <Field>
                <FieldLabel htmlFor="i-vat-rate">{t('درصدِ مالیات')}</FieldLabel>
                <Input id="i-vat-rate" className="num" dir="ltr" maxLength={6} placeholder="19" value={vat.rate} onChange={(e) => setVat({ ...vat, rate: e.target.value })} />
              </Field>
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor="i-vat-incl">{t('مبلغ‌های بالا')}</FieldLabel>
                <NativeSelect id="i-vat-incl" containerClassName="w-full" value={vat.included ? '1' : '0'} onChange={(e) => setVat({ ...vat, included: e.target.value === '1' })}>
                  <NativeSelectOption value="0">{t('خالص‌اند؛ مالیات به آن‌ها اضافه می‌شود')}</NativeSelectOption>
                  <NativeSelectOption value="1">{t('شاملِ مالیات‌اند؛ مالیات از دلِ آن‌ها جدا می‌شود')}</NativeSelectOption>
                </NativeSelect>
              </Field>
            </>
          )}
          <Field className="sm:col-span-2">
            <FieldLabel htmlFor="i-vat-note">
              {vat.mode === 'other' ? t('دلیلِ نبودِ مالیات (روی فاکتور می‌آید)') : t('جملهٔ مالیاتیِ اضافه (اختیاری)')}
            </FieldLabel>
            <Textarea id="i-vat-note" rows={2} dir="auto" maxLength={500} value={vat.note} onChange={(e) => setVat({ ...vat, note: e.target.value })} />
          </Field>
        </div>
      </Panel>

      <Panel title={t('تاریخ، زبان و پرداخت')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="i-from">{t('شروعِ کار')}</FieldLabel>
            <DatePicker id="i-from" value={from} onChange={setFrom} className="w-full" />
          </Field>
          <Field>
            <FieldLabel htmlFor="i-to">{t('پایانِ کار')}</FieldLabel>
            <DatePicker id="i-to" value={to} onChange={setTo} className="w-full" />
          </Field>
          <Field>
            <FieldLabel htmlFor="i-lang">{t('زبانِ فاکتور')}</FieldLabel>
            <NativeSelect id="i-lang" containerClassName="w-full" value={lang} onChange={(e) => setLang(e.target.value as InvoiceLang)}>
              {INVOICE_LANGS.map((l) => <NativeSelectOption key={l} value={l}>{t(INVOICE_LANG_LABELS[l])}</NativeSelectOption>)}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel htmlFor="i-due">{t('مهلتِ پرداخت (روز)')}</FieldLabel>
            <Input id="i-due" type="number" min={0} max={365} className="num" dir="ltr" value={dueDays} onChange={(e) => setDueDays(e.target.value)} />
          </Field>
          <div className="grid gap-2 sm:col-span-2">
            <label className="flex w-fit items-center gap-2 text-sm">
              <Checkbox checked={showPaid} onCheckedChange={(v) => setShowPaid(v === true)} />
              {t('پرداخت‌های دریافت‌شده روی فاکتور بیاید و از مبلغ کم شود')}
            </label>
            {showPaid && (
              <Input className="num sm:max-w-48" inputMode="decimal" aria-label={t('مبلغِ پرداخت‌شده')} value={paid} onChange={(e) => setPaid(e.target.value)} />
            )}
          </div>
          <Field className="sm:col-span-2">
            <FieldLabel htmlFor="i-note">{t('یادداشت برای مشتری (اختیاری)')}</FieldLabel>
            <Textarea id="i-note" rows={2} dir="auto" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      </Panel>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
        <p className="text-sm">
          {t('جمعِ فاکتور')}: <bdi className="num text-base font-bold">{money(totals.gross)}</bdi>
          {vat.mode === 'standard' && (
            <span className="text-muted-foreground">
              {' '}({t('خالص')} <bdi className="num">{money(totals.net)}</bdi> + {t('مالیات')} <bdi className="num">{money(totals.vat)}</bdi>)
            </span>
          )}
        </p>
        <Button type="submit"><Eye />{t('پیش‌نمایش')}</Button>
      </div>
    </form>
  );
}

function Choice({ checked, onPick, label, hint }: { checked: boolean; onPick: () => void; label: string; hint: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5">
      <input type="radio" name="what" className="mt-1 accent-primary" checked={checked} onChange={onPick} />
      <span className="grid gap-0.5">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-[13px] text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}
