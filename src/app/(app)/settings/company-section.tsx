'use client';

import { startTransition, useActionState, useState } from 'react';
import { removeCompanyLogoAction, saveCompanyAction, setCompanyLogoAction, type ProfileState } from '../profile/_form/actions';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Input } from '@/components/ui/input';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { useActionToast } from '@/components/ui/toast';
import { useT } from '@/i18n/client';
import { Panel } from '@/components/page-shell';
import { FileInput } from '@/components/ui/file-input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { VAT_MODE_LABELS, VAT_MODES } from '@/domain/finance/official-invoice';

export interface CompanyView {
  name: string; address: string; taxId: string; email: string; phone: string;
  website: string; bank: string; invoiceFooter: string; logoFileId: number | null;
  vatId: string; vatMode: string; vatRate: string; vatNote: string; pricesIncludeVat: boolean;
  invoicePrefix: string; invoiceStart: number; invoiceDueDays: number;
}

/**
 * مشخصاتِ شرکت — روی فاکتور و سربرگ می‌نشیند.
 *
 * ⚠️ اینجا و نه در پروفایل: پروفایل دربارهٔ **خودِ کاربر** است و مشخصاتِ
 * شرکت دادهٔ سازمان است، نه شخصی. جای درستش تنظیماتِ سامانه است.
 */
export function CompanySection({ company, isOwner }: {
  /** حذفِ لوگو فقط برای مالک (همان گاردِ سرور). */
  isOwner: boolean;
  company: CompanyView;
}) {
  const t = useT();
  const tr = useT();
  const [companyState, saveCompany, saving] = useActionState(saveCompanyAction, {} as ProfileState);
  useActionToast(companyState);
  const [logoState, setLogoState] = useState<ProfileState>({});
  const [vatMode, setVatMode] = useState(company.vatMode);
  const data = { company };

  return (
      <div className="grid max-w-4xl grid-cols-1 gap-4">
        {/*
          لوگو — فرمِ **جدا** از مشخصات، چون آپلود فایل است نه متن و
          ذخیره‌اش هم مستقل است. ⚠️ فایل از مسیرِ گیت‌شده سِرو می‌شود
          (D-009)، پس اینجا هم `/api/files/…` است نه لینکِ مستقیم.
        */}
        <Panel title={tr('لوگوی شرکت')}>
          <form
            data-tour="settings-company-logo"
            action={async (fd) => { setLogoState(await setCompanyLogoAction(fd)); }}
            className="flex flex-wrap items-center gap-3"
          >
            {data.company.logoFileId ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/files/${data.company.logoFileId}`}
                alt={tr('لوگوی شرکت')}
                className="h-12 w-auto max-w-[10rem] rounded border object-contain"
              />
            ) : (
              <span className="text-xs text-muted-foreground">{tr('لوگویی ثبت نشده')}</span>
            )}
            <FileInput name="logo" accept="image/*" />
            <Button type="submit" size="sm" variant="outline">{tr('بارگذاری لوگو')}</Button>
            {/* حذفِ لوگو فقط برای مالک — همان گاردِ سرور. */}
            {data.company.logoFileId && isOwner && (
              <Button
                type="button" size="sm" variant="ghost"
                onClick={async () => { setLogoState(await removeCompanyLogoAction()); }}
              >
                {tr('حذفِ لوگو')}
              </Button>
            )}
            {logoState.error && <span className="text-sm text-destructive">{t(logoState.error)}</span>}
            {logoState.message && (
              <span className="text-sm text-muted-foreground">{t(logoState.message)}</span>
            )}
          </form>
        </Panel>

      <Panel title={tr('مشخصاتِ شرکت')} description={tr("این مشخصات روی فاکتورها چاپ می‌شود.")}>
        {/*
          ⚠️ `onSubmit` و نه `action`: React 19 پس از هر اکشن فرم را ریست می‌کند و با خطای
          «درصدِ مالیات» همهٔ چیزهای تایپ‌شده می‌پرید.
        */}
        <form
          data-tour="settings-company-form"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            startTransition(() => saveCompany(fd));
          }}
          className="grid gap-3"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="c-name">{tr("نامِ شرکت")}</FieldLabel>
              <Input id="c-name" name="name" defaultValue={data.company.name} />
              <FieldDescription>{tr("همین نام بالای منو، در صفحه‌های ورود و روی فاکتور دیده می‌شود.")}</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="c-tax">{tr("شمارهٔ مالیاتی (Steuernummer)")}</FieldLabel>
              <Input id="c-tax" name="taxId" className="num" dir="ltr" maxLength={60} defaultValue={data.company.taxId} />
            </Field>
            <Field>
              <FieldLabel htmlFor="c-vat-id">{tr("شناسهٔ مالیات بر ارزش افزوده (USt-IdNr)")}</FieldLabel>
              <Input id="c-vat-id" name="vatId" className="num" dir="ltr" maxLength={60} placeholder="DE123456789" defaultValue={data.company.vatId} />
            </Field>
            <Field>
              <FieldLabel htmlFor="c-email">{tr("ایمیل")}</FieldLabel>
              <Input id="c-email" name="email" type="email" defaultValue={data.company.email} />
            </Field>
            <Field>
              <FieldLabel htmlFor="c-phone">{tr("تلفن")}</FieldLabel>
              <Input id="c-phone" name="phone" className="num" defaultValue={data.company.phone} />
            </Field>
            <Field>
              <FieldLabel htmlFor="c-web">{tr("وب‌سایت")}</FieldLabel>
              {/* ⚠️ متنِ ساده، نه type=url — اجبارِ https:// آدرس را روی فاکتور شلوغ می‌کند. */}
              <Input id="c-web" name="website" defaultValue={data.company.website} placeholder="example.com" />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="c-address">{tr("نشانی")}</FieldLabel>
            <Textarea id="c-address" name="address" dir="auto" rows={2} defaultValue={data.company.address} />
          </Field>
          <Field>
            <FieldLabel htmlFor="c-bank">{tr("اطلاعاتِ حسابِ شرکت")}</FieldLabel>
            <Textarea id="c-bank" name="bank" dir="auto" rows={2} defaultValue={data.company.bank} />
          </Field>
          <Field>
            <FieldLabel htmlFor="c-footer">{tr("پانویسِ فاکتور")}</FieldLabel>
            <Textarea id="c-footer" name="invoiceFooter" dir="auto" rows={2} defaultValue={data.company.invoiceFooter} />
          </Field>

          {/* پیش‌فرض‌های فاکتورِ رسمی (۳.۳۱.۰) — هنگامِ صدور برای هر فاکتور عوض می‌شوند. */}
          <div className="grid gap-3 border-t pt-4">
            <div className="grid gap-0.5">
              <h4 className="text-sm font-semibold">{tr('مالیات و شمارهٔ فاکتور')}</h4>
              <p className="text-[13px] text-muted-foreground">{tr('این‌ها پیش‌فرض‌اند؛ هنگامِ صدورِ هر فاکتور می‌شود عوضشان کرد.')}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="c-vat-mode">{tr('نوعِ مالیات')}</FieldLabel>
                <NativeSelect id="c-vat-mode" name="vatMode" containerClassName="w-full" value={vatMode} onChange={(e) => setVatMode(e.target.value)}>
                  <NativeSelectOption value="">{tr('هنوز مشخص نشده')}</NativeSelectOption>
                  {VAT_MODES.map((m) => <NativeSelectOption key={m} value={m}>{tr(VAT_MODE_LABELS[m])}</NativeSelectOption>)}
                </NativeSelect>
              </Field>
              {vatMode === 'standard' ? (
                <>
                  <Field>
                    <FieldLabel htmlFor="c-vat-rate">{tr('درصدِ مالیات')}</FieldLabel>
                    <Input
                      id="c-vat-rate" name="vatRate" className="num" dir="ltr" maxLength={6} placeholder="19"
                      defaultValue={Number(data.company.vatRate) > 0 ? String(Number(data.company.vatRate)) : ''}
                    />
                  </Field>
                  <Field className="sm:col-span-2">
                    <FieldLabel htmlFor="c-vat-incl">{tr('قیمتِ پروژه‌ها')}</FieldLabel>
                    <NativeSelect id="c-vat-incl" name="pricesIncludeVat" containerClassName="w-full" defaultValue={data.company.pricesIncludeVat ? '1' : '0'}>
                      <NativeSelectOption value="0">{tr('خالص‌اند؛ مالیات به آن‌ها اضافه می‌شود')}</NativeSelectOption>
                      <NativeSelectOption value="1">{tr('شاملِ مالیات‌اند؛ مالیات از دلِ آن‌ها جدا می‌شود')}</NativeSelectOption>
                    </NativeSelect>
                  </Field>
                </>
              ) : (
                <input type="hidden" name="pricesIncludeVat" value={data.company.pricesIncludeVat ? '1' : '0'} />
              )}
              <Field>
                <FieldLabel htmlFor="c-inv-prefix">{tr('پیشوندِ شمارهٔ فاکتور')}</FieldLabel>
                <Input id="c-inv-prefix" name="invoicePrefix" className="num" dir="ltr" maxLength={20} defaultValue={data.company.invoicePrefix} />
              </Field>
              <Field>
                <FieldLabel htmlFor="c-inv-start">{tr('شمارهٔ نخستین فاکتور')}</FieldLabel>
                <Input id="c-inv-start" name="invoiceStart" type="number" min={1} className="num" dir="ltr" defaultValue={data.company.invoiceStart} />
                <FieldDescription>{tr('فقط پیش از صدورِ نخستین فاکتور اثر دارد؛ بعد از آن شماره‌ها پشتِ سرِ هم جلو می‌روند.')}</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="c-inv-due">{tr('مهلتِ پرداخت (روز)')}</FieldLabel>
                <Input id="c-inv-due" name="invoiceDueDays" type="number" min={0} max={365} className="num" dir="ltr" defaultValue={data.company.invoiceDueDays} />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="c-vat-note">{tr('جملهٔ مالیاتیِ فاکتور')}</FieldLabel>
              <Textarea id="c-vat-note" name="vatNote" dir="auto" rows={2} maxLength={500} defaultValue={data.company.vatNote} />
              <FieldDescription>{tr('اختیاری. جملهٔ رسمیِ کسب‌وکارِ کوچک و Reverse Charge خودکار نوشته می‌شود؛ این متن زیرِ آن می‌آید.')}</FieldDescription>
            </Field>
          </div>
          <div className="flex items-center gap-3">
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? <><Spinner />{tr('در حالِ ذخیره…')}</> : tr('ذخیره مشخصات')}
            </Button>
          </div>
        </form>
      </Panel>
      </div>
  );
}
