'use client';

import { useState } from 'react';
import { useFormStatus } from 'react-dom';
import { CircleAlert, Paperclip } from 'lucide-react';
import type { AccountOption } from './ledger-view';
import { rateOnDate, type DatedRate } from '@/domain/ledger/form-rules';
import { arrivedFromRate, isRateInverted, netAfterFee, rateFromArrived } from '@/domain/ledger/transfer-fee';
import { humanSize, MAX_SIZE } from '@/domain/files/upload';
import { groupDigits } from '@/lib/number-input';
import { useT } from '@/i18n/client';
import { ltr } from '@/i18n/bidi';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { DialogFooter } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { FileInput } from '@/components/ui/file-input';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@/components/ui/input-group';
import { NativeSelectOption } from '@/components/ui/native-select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Spinner } from '@/components/ui/spinner';

function SubmitButton() {
  const { pending } = useFormStatus();
  const t = useT();
  return <Button type="submit" disabled={pending}>{pending ? <><Spinner />{t('در حالِ ثبت…')}</> : t('ثبتِ انتقال')}</Button>;
}

/**
 * فرمِ انتقالِ بینِ حساب‌ها (۳.۳۳.۰): مبلغِ خروجی ← درصدِ هزینه ← خالص ← مبلغِ رسیده.
 *
 * · ارزِ یکسان: مبلغِ رسیده همان خالص است، تا وقتی کاربر عددِ دیگری ننویسد.
 * · ارزِ متفاوت: عددِ رسیدِ بانک نوشته می‌شود و نرخ از آن درمی‌آید، یا برعکس.
 * ⚠️ نرخِ ثبت‌شده فقط راهنمای کم‌رنگ است؛ خانه را پر نمی‌کند، چون عددی که به حساب
 * می‌نشیند باید از رسید بیاید، نه از حدس.
 */
export function TransferForm({
  accounts, accountLabel, fromAccountId, rates, today, action, error, onCancel,
}: {
  accounts: AccountOption[];
  accountLabel: (a: AccountOption) => string;
  fromAccountId: number;
  rates: DatedRate[];
  today: string;
  action: (formData: FormData) => void;
  error?: string;
  onCancel: () => void;
}) {
  const t = useT();
  const [fromId, setFromId] = useState(String(fromAccountId));
  const [toId, setToId] = useState(String(accounts.find((a) => a.id !== fromAccountId)?.id ?? ''));
  const [amount, setAmount] = useState('');
  const [fee, setFee] = useState('');
  const [arrived, setArrived] = useState('');
  const [rate, setRate] = useState('');
  /** کدام خانه را کاربر نوشته — دیگری از آن حساب می‌شود. */
  const [mode, setMode] = useState<'auto' | 'arrived' | 'rate'>('auto');
  const [entryDate, setEntryDate] = useState(today);
  const [description, setDescription] = useState('');

  const from = accounts.find((a) => String(a.id) === fromId);
  const to = accounts.find((a) => String(a.id) === toId);
  const fromCode = from?.currencyCode ?? '';
  const toCode = to?.currencyCode ?? '';
  const differs = Boolean(from && to) && from!.currencyId !== to!.currencyId;

  const feeNum = Number(fee) > 0 && Number(fee) < 100 ? Number(fee) : 0;
  const net = netAfterFee(Number(amount), feeNum);
  const suggested = differs ? rateOnDate(rates, from!.currencyId, to!.currencyId, entryDate) : null;
  const inverted = isRateInverted(suggested?.rate ?? null);
  const suggestedRate = suggested ? (inverted ? 1 / suggested.rate : suggested.rate) : null;

  const text = (n: number | null) => (n === null ? '' : String(n));
  const shownArrived = mode === 'arrived' ? arrived
    : differs ? (mode === 'rate' ? text(arrivedFromRate(net ?? 0, Number(rate), inverted)) : '')
    : text(net);
  const shownRate = mode === 'rate' ? rate : text(rateFromArrived(net ?? 0, Number(shownArrived), inverted));

  // ارزِ مقصد یا مبدأ عوض شد: عددِ ارزِ قبلی معنا ندارد.
  const changeAccount = (set: (id: string) => void) => (id: string) => {
    set(id);
    setMode('auto'); setArrived(''); setRate('');
  };

  return (
    <form action={action} className="grid gap-3">
      <div data-tour="finance-transfer-fields" className="grid gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="t-from">{t('از حساب')}</FieldLabel>
          <SearchableSelect id="t-from" name="fromAccountId" containerClassName="w-full" value={fromId} onValueChange={changeAccount(setFromId)}>
            {accounts.map((a) => (
              <NativeSelectOption key={a.id} value={a.id}>{accountLabel(a)}</NativeSelectOption>
            ))}
          </SearchableSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor="t-to">{t('به حساب')}</FieldLabel>
          <SearchableSelect id="t-to" name="toAccountId" containerClassName="w-full" value={toId} onValueChange={changeAccount(setToId)}>
            <NativeSelectOption value="">{t('— انتخاب —')}</NativeSelectOption>
            {accounts.map((a) => (
              <NativeSelectOption key={a.id} value={a.id}>{accountLabel(a)}</NativeSelectOption>
            ))}
          </SearchableSelect>
        </Field>

        <Field>
          <FieldLabel htmlFor="t-famount">{t('مبلغِ خروجی')}</FieldLabel>
          <InputGroup dir="ltr">
            <InputGroupInput
              id="t-famount" name="fromAmount" inputMode="decimal" className="num" required
              value={amount} onChange={(e) => setAmount(e.target.value)}
            />
            <InputGroupAddon align="inline-end"><InputGroupText className="num">{fromCode}</InputGroupText></InputGroupAddon>
          </InputGroup>
        </Field>
        <Field>
          <FieldLabel htmlFor="t-fee">{t('هزینهٔ انتقال')}</FieldLabel>
          <InputGroup dir="ltr">
            <InputGroupInput
              id="t-fee" name="feePct" inputMode="decimal" className="num" placeholder="0"
              value={fee} onChange={(e) => setFee(e.target.value)}
            />
            <InputGroupAddon align="inline-end"><InputGroupText>%</InputGroupText></InputGroupAddon>
          </InputGroup>
        </Field>

        {feeNum > 0 && net !== null && (
          <FieldDescription className="sm:col-span-2" aria-live="polite">
            {t('هزینه: {fee} · پس از کسرِ هزینه: {net}', {
              fee: ltr(`${groupDigits(String(Math.round((Number(amount) - net) * 100) / 100))} ${fromCode}`),
              net: ltr(`${groupDigits(String(net))} ${fromCode}`),
            })}
          </FieldDescription>
        )}

        <Field className={differs ? undefined : 'sm:col-span-2'}>
          <FieldLabel htmlFor="t-tamount">{t('مبلغِ رسیده')}</FieldLabel>
          <InputGroup dir="ltr">
            <InputGroupInput
              id="t-tamount" name="toAmount" inputMode="decimal" className="num" required
              value={shownArrived} onChange={(e) => { setArrived(e.target.value); setMode('arrived'); }}
            />
            <InputGroupAddon align="inline-end"><InputGroupText className="num">{toCode}</InputGroupText></InputGroupAddon>
          </InputGroup>
        </Field>
        {differs && (
          <Field>
            <FieldLabel htmlFor="t-rate">{t('نرخ')}</FieldLabel>
            <InputGroup dir="ltr">
              <InputGroupAddon>
                <InputGroupText className="num">1 {inverted ? toCode : fromCode} =</InputGroupText>
              </InputGroupAddon>
              <InputGroupInput
                id="t-rate" inputMode="decimal" className="num"
                placeholder={suggestedRate ? groupDigits(String(Math.round(suggestedRate * 100) / 100)) : ''}
                value={shownRate} onChange={(e) => { setRate(e.target.value); setMode('rate'); }}
              />
              <InputGroupAddon align="inline-end">
                <InputGroupText className="num">{inverted ? fromCode : toCode}</InputGroupText>
              </InputGroupAddon>
            </InputGroup>
          </Field>
        )}
        {differs && (
          <FieldDescription className="sm:col-span-2">
            {t('یکی را بنویسید، دیگری حساب می‌شود. همان «مبلغِ رسیده» به حساب می‌نشیند.')}
          </FieldDescription>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="t-date">{t('تاریخ')}</FieldLabel>
          <DatePicker id="t-date" name="entryDate" value={entryDate} onChange={setEntryDate} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="t-desc">{t('توضیحات')}</FieldLabel>
          <Input
            id="t-desc" name="description" placeholder={t('مثلاً: شارژِ حسابِ دلاری')}
            value={description} onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
      </div>

      {/* رسیدِ انتقال (یک فایل) — روی هر دو لِگ می‌نشیند (پورتِ فیلدِ رسیدِ فرمِ انتقال). */}
      <Field data-tour="finance-transfer-receipt">
        <FieldLabel htmlFor="t-receipt" className="flex items-center gap-1.5">
          <Paperclip className="size-3.5" />
          {t('رسید')}
        </FieldLabel>
        <FileInput id="t-receipt" name="receipt" accept="image/*,application/pdf" />
        <FieldDescription>
          {t('روی هر دو لِگِ انتقال می‌نشیند — تصویر یا PDF تا {size}.', { size: humanSize(MAX_SIZE.receipt, t) })}
        </FieldDescription>
      </Field>

      {error && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>{t(error)}</AlertDescription>
        </Alert>
      )}

      <DialogFooter data-tour="finance-transfer-submit">
        <Button type="button" variant="outline" onClick={onCancel}>{t('انصراف')}</Button>
        <SubmitButton />
      </DialogFooter>
    </form>
  );
}
