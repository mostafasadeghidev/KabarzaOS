'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
import { useFormStatus } from 'react-dom';
import { CalendarClock, Pencil, Plus, Settings2, Trash2 } from 'lucide-react';
import {
  deleteBillingItemAction, saveBillingConfigAction, saveBillingItemAction, type BillingActionState,
} from '../_form/billing-actions';
import {
  BILLING_INTERVAL_LABELS, BILLING_INTERVALS, baseFor, itemAmount, nextPeriodStart, type BillingConfig, type BillingPeriod,
} from '@/domain/projects/billing';
import { formatIn } from '@/domain/money/money';
import { Amount } from '@/components/amount-privacy';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Spinner } from '@/components/ui/spinner';
import { Input } from '@/components/ui/input';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { DatePicker } from '@/components/ui/date-picker';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { EmptyState } from '@/components/ui/empty-state';
import { StatCard } from '@/components/stat-card';
import { Panel, Section } from '@/components/page-shell';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Table, TableActionsCell, TableActionsHead, TableBody, TableCell, TableDateCell, TableHead, TableHeader,
  TableNumericCell, TableRow,
} from '@/components/ui/table';
import { useConfirm } from '@/components/ui/confirm';
import { useActionToast, useToast } from '@/components/ui/toast';
import { useLocale, useT } from '@/i18n/client';

export interface BillingItemRow {
  id: number;
  date: string;
  quantity: string;
  amount: string;
  description: string;
}

/** دادهٔ تب — از `getBilling`؛ `enabled: false` یعنی پروژه هنوز قیمتِ ثابت دارد. */
export type BillingData =
  | {
    enabled: false;
    canEdit: boolean;
    currencyCode: string | null;
    today: string;
    /** قراردادِ خاموش‌شده — دیالوگ با آن پیش‌پر می‌شود. */
    previous: BillingConfig | null;
  }
  | {
    enabled: true;
    canEdit: boolean;
    currencyCode: string | null;
    config: BillingConfig;
    today: string;
    periods: BillingPeriod[];
    items: BillingItemRow[];
    total: number;
    credit: number;
  };

/**
 * واحدهای پیشنهادی — واحدِ دلخواه هم پذیرفته می‌شود.
 * ⚠️ با زبانِ بیننده ذخیره می‌شود (کاربرِ انگلیسی «hour» می‌نویسد)، پس هنگامِ نمایش ترجمه نمی‌شود.
 * ⚠️ از `t('ساعت')` استفاده نمی‌شود: آن کلیدها جای دیگر جمع/عنوان‌اند («Hours»، «tasks»)
 * و وسطِ «{rate} per {unit}» غلط درمی‌آمدند. اینجا اسمِ مفرد و ساده لازم است.
 * ⚠️ نامِ نگاشت عمداً `*_NAMES`/`*_LABELS` نیست: استخراج‌گرِ i18n مقدارهای آن نگاشت‌ها را کلیدِ ترجمه می‌شمارد.
 */
const UNIT_WORDS: Record<string, [string, string, string, string]> = {
  fa: ['ساعت', 'جلسه', 'تسک', 'صفحه'],
  en: ['hour', 'meeting', 'task', 'page'],
  de: ['Stunde', 'Meeting', 'Aufgabe', 'Seite'],
  fr: ['heure', 'réunion', 'tâche', 'page'],
  es: ['hora', 'reunión', 'tarea', 'página'],
  pt: ['hora', 'reunião', 'tarefa', 'página'],
  tr: ['saat', 'toplantı', 'görev', 'sayfa'],
  ar: ['ساعة', 'اجتماع', 'مهمة', 'صفحة'],
  ckb: ['کاتژمێر', 'کۆبوونەوە', 'ئەرک', 'پەڕە'],
};

function Submit({ label }: { label: string }) {
  const t = useT();
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? <><Spinner />{t('در حالِ ذخیره…')}</> : label}
    </Button>
  );
}

/* ------------------------------------------------------------------ *
 * تنظیمِ قرارداد
 * ------------------------------------------------------------------ */

/** دیالوگِ قرارداد — روشن‌کردن و ویرایشِ پرداختِ دوره‌ای. */
export function BillingConfigDialog({
  projectId,
  config,
  today,
  open,
  onOpenChange,
}: {
  projectId: number;
  config: BillingConfig | null;
  today: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const [state, action] = useActionState<BillingActionState, FormData>(saveBillingConfigAction, {});
  useActionToast(state, { success: 'قرارداد ذخیره شد.' });
  useEffect(() => { if (state.ok) onOpenChange(false); }, [state, onOpenChange]);
  /**
   * ⚠️ همهٔ فیلدها کنترل‌شده‌اند: React 19 پس از هر اکشن (حتی با خطا) فرم را ریست
   * می‌کند و فیلدهای کنترل‌نشده به مقدارِ ذخیره‌شده برمی‌گشتند — کاربر تاریخِ
   * غلط را می‌دید که پاک شده و مبلغِ تایپ‌شده مانده.
   * ⚠️ ریست فقط با **بازشدن**: وابستگی به شیءِ `config` با هر رفرشِ صفحه (مثلاً
   * زنگِ اعلان) فیلدها را وسطِ تایپ برمی‌گرداند.
   */
  const initial = () => ({
    amount: config?.amount && Number(config.amount) > 0 ? String(Number(config.amount)) : '',
    interval: config?.interval ?? 'month',
    start: config?.start ?? today,
    end: config?.end ?? '',
    unit: config?.unitName ?? '',
    rate: config?.unitRate && Number(config.unitRate) > 0 ? String(Number(config.unitRate)) : '',
    from: 'next',
  });
  const [f, setF] = useState(initial);
  const set = (k: keyof ReturnType<typeof initial>) => (v: string) => setF((prev) => ({ ...prev, [k]: v }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) setF(initial()); }, [open]);
  /**
   * قراردادی که دوره‌اش شروع شده: تغییرها از دورهٔ بعد اثر می‌کنند (۳.۲۲.۰). «هر چند وقت»
   * و «تاریخِ شروع» کلِ گذشته را از نو می‌چینند، پس فقط با «اصلاحِ اشتباه» باز می‌شوند.
   */
  const started = !!config && config.start <= today;
  const locked = started && f.from === 'next';
  const nextStart = config ? nextPeriodStart({ ...config, end: null }, today) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{config ? t('قراردادِ دوره‌ای') : t('پرداختِ دوره‌ای')}</DialogTitle>
          <DialogDescription>
            {t('کارفرما هر دوره دست‌کم «مبلغِ هر دوره» را می‌پردازد؛ اگر کارکردِ آن دوره بیشتر شد، همان حساب می‌شود.')}
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="grid gap-3">
          <input type="hidden" name="projectId" value={projectId} />
          <input type="hidden" name="enabled" value="1" />
          {started && (
            <Field>
              <FieldLabel htmlFor="b-from">{t('تغییرها از کی حساب شوند؟')}</FieldLabel>
              <NativeSelect id="b-from" name="amountFrom" containerClassName="w-full" value={f.from} onChange={(e) => set('from')(e.target.value)}>
                <NativeSelectOption value="next">
                  {nextStart ? t('از دورهٔ بعد ({date})', { date: nextStart }) : t('از دورهٔ بعد')}
                </NativeSelectOption>
                <NativeSelectOption value="all">{t('همهٔ دوره‌ها، از اول (اصلاحِ اشتباه)')}</NativeSelectOption>
              </NativeSelect>
              <FieldDescription>
                {f.from === 'next'
                  ? t('دوره‌های گذشته و دورهٔ جاری همان‌طور می‌مانند. «هر چند وقت» و «تاریخِ شروع» فقط با «اصلاحِ اشتباه» عوض می‌شوند.')
                  : t('همهٔ دوره‌ها از اولِ قرارداد با مقدارهای تازه دوباره حساب می‌شوند — فقط برای اصلاحِ اشتباه.')}
              </FieldDescription>
            </Field>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="b-amount">{t('مبلغِ هر دوره (حداقل)')}</FieldLabel>
              <Input id="b-amount" name="amount" inputMode="decimal" className="num" value={f.amount} onChange={(e) => set('amount')(e.target.value)} placeholder="200" />
            </Field>
            <Field>
              <FieldLabel htmlFor="b-interval">{t('هر چند وقت')}</FieldLabel>
              <NativeSelect id="b-interval" name="interval" containerClassName="w-full" value={f.interval} disabled={locked} onChange={(e) => set('interval')(e.target.value)}>
                {BILLING_INTERVALS.map((i) => (
                  <NativeSelectOption key={i} value={i}>{t(BILLING_INTERVAL_LABELS[i])}</NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="b-start">{t('تاریخِ شروع')}</FieldLabel>
              <DatePicker id="b-start" name="start" required value={f.start} disabled={locked} onChange={set('start')} />
            </Field>
            <Field>
              <FieldLabel htmlFor="b-end">{t('تاریخِ پایان (اختیاری)')}</FieldLabel>
              <DatePicker id="b-end" name="end" value={f.end} onChange={set('end')} />
            </Field>
          </div>

          <Field>
            <FieldLabel htmlFor="b-unit">{t('واحدِ کارکرد (اختیاری)')}</FieldLabel>
            <Input id="b-unit" name="unitName" value={f.unit} onChange={(e) => set('unit')(e.target.value)} placeholder={t('مثلاً: ساعت')} maxLength={60} />
            <div className="flex flex-wrap gap-1.5">
              {(UNIT_WORDS[locale] ?? UNIT_WORDS.fa!).map((u) => (
                <Button key={u} type="button" size="xs" variant={f.unit === u ? 'secondary' : 'outline'} onClick={() => set('unit')(u)}>
                  {u}
                </Button>
              ))}
            </div>
            <FieldDescription>
              {t('اگر برای هر ساعت، جلسه یا صفحه جدا پول می‌گیرید، واحد و نرخش را بنویسید. خالی بماند یعنی فقط مبلغِ ثابتِ هر دوره.')}
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="b-rate">{t('نرخِ هر واحد')}</FieldLabel>
            <Input id="b-rate" name="unitRate" inputMode="decimal" className="num" value={f.rate} onChange={(e) => set('rate')(e.target.value)} placeholder="10" />
          </Field>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('انصراف')}</Button>
            <Submit label={t('ذخیره')} />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** کارتِ «تبدیل به پرداختِ دوره‌ای» در تبِ مالیِ پروژهٔ قیمت‌ثابت — فقط برای کسی که قرارداد را عوض می‌کند. */
export function BillingOffer({ projectId, previous, today }: { projectId: number; previous: BillingConfig | null; today: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <Panel
      icon={<CalendarClock />}
      title={t('پرداختِ دوره‌ای')}
      description={t('برای قراردادِ ماهانه یا دوره‌ای: هر دوره یک حداقلِ مبلغ، و در صورتِ نیاز نرخِ هر ساعت، جلسه یا صفحه.')}
      actions={<Button size="sm" variant="outline" onClick={() => setOpen(true)}>{t('تنظیمِ پرداختِ دوره‌ای')}</Button>}
    >
      <p className="text-sm text-muted-foreground">
        {t('با روشن‌شدنش، قیمتِ پروژه خودکار جمعِ دوره‌ها تا امروز می‌شود و تبِ «دوره‌ها» به پروژه اضافه می‌شود.')}
      </p>
      <BillingConfigDialog projectId={projectId} config={previous} today={today} open={open} onOpenChange={setOpen} />
    </Panel>
  );
}

/* ------------------------------------------------------------------ *
 * کارکرد
 * ------------------------------------------------------------------ */

function ItemDialog({
  projectId,
  config,
  item,
  today,
  open,
  onOpenChange,
}: {
  projectId: number;
  config: BillingConfig;
  item: BillingItemRow | null;
  today: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const [state, action] = useActionState<BillingActionState, FormData>(saveBillingItemAction, {});
  useActionToast(state, { success: 'کارکرد ثبت شد.' });
  useEffect(() => { if (state.ok) onOpenChange(false); }, [state, onOpenChange]);
  const [quantity, setQuantity] = useState(item?.quantity ?? '1');
  useEffect(() => { if (open) setQuantity(item ? String(Number(item.quantity)) : '1'); }, [open, item]);
  const hasRate = Number(config.unitRate) > 0;
  const suggested = hasRate && Number(quantity) > 0 ? itemAmount(quantity, config.unitRate) : '';
  const manualDefault = item && (!hasRate || Number(item.amount) !== Number(itemAmount(item.quantity, config.unitRate)))
    ? String(Number(item.amount)) : '';
  const unit = config.unitName || t('واحد');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{item ? t('ویرایشِ کارکرد') : t('ثبتِ کارکرد')}</DialogTitle>
          <DialogDescription>
            {hasRate
              ? t('مبلغ خودکار «تعداد × نرخ» است؛ برای مبلغِ دیگر آن را دستی بنویسید.')
              : t('نرخِ واحد تعیین نشده؛ مبلغ را دستی بنویسید.')}
          </DialogDescription>
        </DialogHeader>
        <form key={`${item?.id ?? 'new'}-${open}`} action={action} className="grid gap-3">
          <input type="hidden" name="projectId" value={projectId} />
          {item && <input type="hidden" name="itemId" value={item.id} />}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="bi-date">{t('تاریخ')}</FieldLabel>
              <DatePicker id="bi-date" name="date" required defaultValue={item?.date ?? today} min={config.start} max={config.end ?? undefined} />
            </Field>
            <Field>
              <FieldLabel htmlFor="bi-qty">{t('تعداد ({unit})', { unit })}</FieldLabel>
              <Input id="bi-qty" name="quantity" inputMode="decimal" className="num" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="bi-amount">{hasRate ? t('مبلغ (اختیاری)') : t('مبلغ')}</FieldLabel>
            <Input id="bi-amount" name="amount" inputMode="decimal" className="num" defaultValue={manualDefault} placeholder={suggested} required={!hasRate} />
          </Field>
          <Field>
            <FieldLabel htmlFor="bi-desc">{t('توضیح (اختیاری)')}</FieldLabel>
            <Input id="bi-desc" name="description" defaultValue={item?.description ?? ''} maxLength={500} placeholder={t('مثلاً: جلسهٔ بررسیِ طراحی')} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('انصراف')}</Button>
            <Submit label={item ? t('ذخیره') : t('ثبت')} />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ *
 * تب
 * ------------------------------------------------------------------ */

/**
 * تبِ «دوره‌ها» (۳.۲۱.۰) — قرارداد، صورت‌حسابِ هر دوره و کارکردها.
 * کارفرما همین تب را فقط‌خواندنی می‌بیند؛ دکمه‌ها فقط برای مدیرِ سراسری/مالی.
 */
export function BillingTab({ projectId, data, isFrozen }: { projectId: number; data: BillingData; isFrozen: boolean }) {
  const t = useT();
  const confirm = useConfirm();
  const { show } = useToast();
  const [configOpen, setConfigOpen] = useState(false);
  const [itemOpen, setItemOpen] = useState(false);
  const [editing, setEditing] = useState<BillingItemRow | null>(null);
  const [pending, startTransition] = useTransition();
  const [offState, offAction] = useActionState<BillingActionState, FormData>(saveBillingConfigAction, {});
  const [offPending, startOff] = useTransition();
  useActionToast(offState, { success: 'پرداختِ دوره‌ای خاموش شد.' });

  if (!data.enabled) return null;
  const { config, periods, items, currencyCode } = data;
  const canEdit = data.canEdit && !isFrozen;
  const money = (v: string | number) => <Amount>{`${formatIn(String(v), currencyCode)}${currencyCode ? ` ${currencyCode}` : ''}`}</Amount>;
  const unit = config.unitName;
  const hasUnits = Boolean(config.unitName) || items.length > 0;
  const paid = periods.reduce((s, p) => s + p.paid, 0) + data.credit;
  const remaining = periods.reduce((s, p) => s + p.remaining, 0);
  const qtyText = (n: number | string) => `${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}${unit ? ` ${unit}` : ''}`;
  /**
   * «۲۵ ساعت» — ⚠️ عدد و واحد در جهتِ متن (راست‌به‌چپ) کنارِ هم؛ داخلِ سلولِ عددی
   * (چپ‌به‌راست) «ساعت 25» می‌شد.
   */
  const qty = (n: number | string) => (
    <bdi dir="auto" className="whitespace-nowrap">
      <span className="num">{Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}</span>
      {unit ? ` ${unit}` : ''}
    </bdi>
  );

  const removeItem = async (it: BillingItemRow) => {
    if (!(await confirm({ title: t('این کارکرد حذف شود؟'), description: `${it.date} — ${qtyText(it.quantity)}`, destructive: true }))) return;
    startTransition(async () => {
      const res = await deleteBillingItemAction(it.id);
      if (res.error) show(t(res.error), 'error');
      else show(t('کارکرد حذف شد.'), 'success');
    });
  };

  // ⚠️ هر مبلغ و تاریخ در جزیرهٔ چپ‌به‌راست (LRI…PDI): وسطِ جملهٔ فارسی «EUR 200.00» می‌شد.
  const ltr = (v: string) => `⁦${v}⁩`;
  const withCode = (v: string) => ltr(`${formatIn(v, currencyCode)}${currencyCode ? ` ${currencyCode}` : ''}`);
  // مبلغِ امروز ممکن است با مبلغِ ذخیره‌شده فرق کند: افزایش از دورهٔ بعد اثر می‌کند.
  const currentBase = baseFor(config, data.today);
  const pendingRaise = (config.history ?? []).find((h) => h.before > data.today && h.before !== '9999-12-31');
  const summary = [
    currentBase > 0 ? `${t(BILLING_INTERVAL_LABELS[config.interval])}: ${withCode(String(currentBase))}` : t(BILLING_INTERVAL_LABELS[config.interval]),
    pendingRaise ? t('از {date}: {amount}', { date: ltr(pendingRaise.before), amount: withCode(config.amount) }) : null,
    config.unitName && Number(config.unitRate) > 0 ? t('هر {unit} {rate}', { unit, rate: withCode(config.unitRate) }) : null,
    config.end
      ? t('از {start} تا {end}', { start: ltr(config.start), end: ltr(config.end) })
      : t('از {start}', { start: ltr(config.start) }),
  ].filter(Boolean).join(' · ');

  return (
    <div className="grid gap-6">
      <Section
        title={t('قراردادِ دوره‌ای')}
        description={summary}
        actions={canEdit && (
          <>
            <Button size="sm" variant="outline" onClick={() => setConfigOpen(true)}>
              <Settings2 />
              {t('تنظیمِ قرارداد')}
            </Button>
            {/*
              ⚠️ تأیید پیش از اکشن، و اکشن مستقیم: الگوی `preventDefault` + `requestSubmit`
              دوباره همین onSubmit را صدا می‌زد — تأیید بی‌پایان تکرار می‌شد و React با
              رویدادِ `defaultPrevented` اکشن را هرگز اجرا نمی‌کرد.
            */}
            <Button
              size="sm"
              variant="ghost"
              disabled={offPending}
              onClick={async () => {
                if (!(await confirm({
                  title: t('پرداختِ دوره‌ای خاموش شود؟'),
                  description: t('قیمتِ پروژه روی جمعِ دوره‌ها تا امروز می‌ماند و کارکردها پاک نمی‌شوند. اگر دوباره روشنش کنید، قرارداد از همان‌جا ادامه می‌یابد.'),
                }))) return;
                const fd = new FormData();
                fd.set('projectId', String(projectId));
                fd.set('enabled', '0');
                startOff(() => offAction(fd));
              }}
            >
              {t('خاموش‌کردن')}
            </Button>
          </>
        )}
      >
        <div className="grid grid-cols-2 gap-4 @xl/main:grid-cols-4">
          <StatCard label={t('جمعِ دوره‌ها تا امروز')} value={money(data.total)} />
          <StatCard label={t('پرداختی')} value={money(paid)} />
          <StatCard label={t('مانده')} value={money(remaining)} tone={remaining > 0.001 ? 'warning' : 'default'} />
          <StatCard
            label={data.credit > 0.001 ? t('بستانکاریِ کارفرما') : t('دوره‌ها')}
            value={data.credit > 0.001 ? money(data.credit) : periods.length}
          />
        </div>
      </Section>

      <Section title={t('صورت‌حسابِ دوره‌ها')} description={t('پرداخت‌های کارفرما به قدیمی‌ترین دورهٔ پرداخت‌نشده می‌خورند.')}>
        {periods.length === 0 ? (
          <EmptyState icon={<CalendarClock />} title={t('قرارداد هنوز شروع نشده')} description={t('اولین دوره از {start} شروع می‌شود.', { start: config.start })} />
        ) : (
          <Table stack>
            <TableHeader>
              <TableRow>
                <TableHead>{t('دوره')}</TableHead>
                {hasUnits && <TableHead numeric>{t('کارکردِ دوره')}</TableHead>}
                <TableHead numeric>{t('مبلغِ دوره')}</TableHead>
                <TableHead numeric>{t('پرداخت‌شده')}</TableHead>
                <TableHead numeric>{t('مانده')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {periods.map((p) => (
                <TableRow key={p.start}>
                  <TableCell className="whitespace-nowrap">
                    {/* در جهتِ متن: شروع اول (سمتِ راست در فارسی)، بعد پایان. */}
                    <span className="num">{p.start}</span>
                    <span className="mx-1 text-muted-foreground">–</span>
                    <span className="num">{p.end}</span>
                    {p.current && <Badge variant="success" className="ms-2 text-[10px]">{t('دورهٔ جاری')}</Badge>}
                  </TableCell>
                  {hasUnits && (
                    <TableNumericCell data-label={t('کارکردِ دوره')}>
                      {p.itemCount === 0 ? '—' : <><span className="text-muted-foreground">{qty(p.quantity)} · </span>{money(p.usage)}</>}
                    </TableNumericCell>
                  )}
                  <TableNumericCell data-label={t('مبلغِ دوره')}>
                    {money(p.charge)}
                    {p.usage < p.base && p.itemCount > 0 && <span className="block text-[11px] text-muted-foreground">{t('حداقلِ دوره')}</span>}
                  </TableNumericCell>
                  <TableNumericCell data-label={t('پرداخت‌شده')}>{money(p.paid)}</TableNumericCell>
                  <TableNumericCell data-label={t('مانده')}>
                    {p.remaining > 0.001 ? money(p.remaining) : <span className="text-emerald-700 dark:text-emerald-400">{t('تسویه')}</span>}
                  </TableNumericCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>

      {(hasUnits || canEdit) && (
        <Section
          title={t('کارکردهای ثبت‌شده')}
          description={config.unitName ? t('هر {unit} که برای کارفرما انجام شده — به دورهٔ همان تاریخ می‌خورد.', { unit }) : t('کارِ اضافه بر مبلغِ ثابتِ دوره — به دورهٔ همان تاریخ می‌خورد.')}
          actions={canEdit && (
            <Button size="sm" onClick={() => { setEditing(null); setItemOpen(true); }}>
              <Plus />
              {t('ثبتِ کارکرد')}
            </Button>
          )}
        >
          {items.length === 0 ? (
            <EmptyState title={t('کارکردی ثبت نشده')} description={canEdit ? t('با «ثبتِ کارکرد» ساعت، جلسه یا صفحه‌ای را که انجام شده ثبت کنید.') : undefined} />
          ) : (
            <Table stack>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('تاریخ')}</TableHead>
                  <TableHead>{t('شرح')}</TableHead>
                  <TableHead numeric>{t('تعداد')}</TableHead>
                  <TableHead numeric>{t('مبلغ')}</TableHead>
                  {canEdit && <TableActionsHead />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((it) => (
                  <TableRow key={it.id}>
                    <TableDateCell>{it.date}</TableDateCell>
                    <TableCell data-label={t('شرح')}>{it.description ? <bdi>{it.description}</bdi> : '—'}</TableCell>
                    <TableNumericCell data-label={t('تعداد')}>{qty(it.quantity)}</TableNumericCell>
                    <TableNumericCell data-label={t('مبلغ')}>{money(it.amount)}</TableNumericCell>
                    {canEdit && (
                      <TableActionsCell>
                        <IconButton variant="ghost" label={t('ویرایشِ کارکرد')} onClick={() => { setEditing(it); setItemOpen(true); }}>
                          <Pencil className="size-3.5" />
                        </IconButton>
                        <IconButton variant="ghost" label={t('حذفِ کارکرد')} disabled={pending} onClick={() => removeItem(it)}>
                          <Trash2 className="size-3.5" />
                        </IconButton>
                      </TableActionsCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Section>
      )}

      {canEdit && (
        <>
          <BillingConfigDialog projectId={projectId} config={config} today={data.today} open={configOpen} onOpenChange={setConfigOpen} />
          <ItemDialog projectId={projectId} config={config} item={editing} today={data.today} open={itemOpen} onOpenChange={setItemOpen} />
        </>
      )}
    </div>
  );
}
