'use client';

import { shortName } from '@/lib/short-name';
import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import Link from 'next/link';
import { Clock, Lock, Pause, Pencil, Play, Trash2 } from 'lucide-react';
import {
  confirmPendingAction, deleteLogAction, discardPendingAction, logHoursAction,
  resumePendingAction, startTimerAction, stopTimerAction, updateLogAction,
  type HoursState,
} from './_form/actions';
import { hoursLabel } from '@/domain/timelogs/timer';
import { WEEKDAYS, weekdayOfDate } from '@/domain/availability/weekly';
import { HOURS_PER_PAGE, hoursQuery } from '@/domain/timelogs/hours-filter';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Input } from '@/components/ui/input';
import { Field, FieldLabel } from '@/components/ui/field';
import { EmptyState } from '@/components/ui/empty-state';
import { Table, TableActionsCell, TableActionsHead, TableBody, TableCell, TableHead, TableHeader, TableNumericCell, TableRow } from '@/components/ui/table';
import { useActionToast, useToast } from '@/components/ui/toast';
import { useT } from '@/i18n/client';
import { ltr } from '@/i18n/bidi';
import { useConfirm } from '@/components/ui/confirm';
import { NativeSelectOption } from '@/components/ui/native-select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { DatePicker } from '@/components/ui/date-picker';
import { StatCard } from '@/components/stat-card';
import { Panel } from '@/components/page-shell';
import { IconButton } from '@/components/ui/icon-button';
import { Pager } from '@/components/ui/pager';

export interface LogRow {
  id: number;
  projectId: number | null;
  /** ردیفِ کارکردِ این ساعت (۲.۲۱.۰) — خالی = ساعتِ کلِ پروژه. */
  unitEntryId: number | null;
  projectTitle: string | null;
  logDate: string;
  minutes: number;
  description: string;
  editable: boolean;
}

export interface HoursData {
  running: { projectTitle: string | null; minutes: number } | null;
  pending: { projectTitle: string | null; minutes: number; logDate: string } | null;
  /** پروژه‌ها و ردیف‌های کارکردِ نام‌دارِ کاربر؛ `unitEntryId` یعنی «پروژه - نامِ ردیف». */
  projects: Array<{ id: number; title: string; unitEntryId?: number }>;
  logs: LogRow[];
  /** صفحه‌بندیِ ۱۵تایی با حفظِ فیلتر (پورتِ افزونه). */
  pager: { page: number; pages: number; total: number };
  /** جمعِ بازه — فقط وقتی فیلتری فعال است. */
  rangeMinutes: number | null;
  filter: { from: string; to: string; project: string };
  /** عنوانِ پروژه‌هایی که رویشان ساعت زده — پیشنهادِ فیلترِ نام. */
  projectTitles: string[];
  totals: { week: number; month: number };
  /** «بدون پروژه (کارِ عمومی)» فقط برای کسی که مجازش است (پورتِ `can_log_general`). */
  canLogGeneral: boolean;
  today: string;
}


function Submit({ children, variant }: { children: React.ReactNode; variant?: 'outline' | 'default' }) {
  const { pending } = useFormStatus();
  const tr = useT();
  return (
    <Button type="submit" size="sm" variant={variant} disabled={pending}>
      {pending ? <><Spinner />{tr('صبر کنید…')}</> : children}
    </Button>
  );
}

/** انتخابگرِ پروژه — مقدارِ خالی یعنی «کارِ عمومی» (فقط وقتی مجاز است). */
/**
 * گزینه‌های پروژهٔ فرمِ ویرایش، با هدفِ **فعلیِ** همین ثبت (۳.۲۵.۰).
 *
 * ⚠️ پروژهٔ «تمام‌شده» یا ردیفِ کارکردِ بسته از گزینه‌های ثبتِ تازه بیرون می‌روند. وقتی هدفِ فعلی
 * در گزینه‌ها نبود، انتخابگر گزینهٔ اول را می‌فرستاد («بدون پروژه») و فقط اصلاحِ توضیح، ساعت را
 * بی‌صدا از پروژه به کارِ عمومی منتقل می‌کرد.
 */
function withCurrentTarget(projects: HoursData['projects'], log: LogRow): HoursData['projects'] {
  if (log.projectId === null) return projects;
  const has = projects.some((p) => p.id === log.projectId && (p.unitEntryId ?? null) === log.unitEntryId);
  if (has) return projects;
  return [
    { id: log.projectId, title: log.projectTitle ?? `#${log.projectId}`, ...(log.unitEntryId !== null ? { unitEntryId: log.unitEntryId } : {}) },
    ...projects,
  ];
}

function ProjectSelect({
  projects,
  id,
  allowGeneral,
  defaultValue = '',
}: {
  projects: HoursData['projects'];
  id: string;
  allowGeneral: boolean;
  defaultValue?: string;
}) {
  const t = useT();
  return (
    <SearchableSelect id={id} name="projectId" containerClassName="w-full" defaultValue={defaultValue} required={!allowGeneral}>
      {/* ⚠️ ساعتِ عمومی یک گزینهٔ واقعی است، نه «انتخاب نشده» — ولی فقط برای کسی که مجازش است. */}
      {allowGeneral && <NativeSelectOption value="">{t("بدون پروژه (کارِ عمومی)")}</NativeSelectOption>}
      {projects.map((p) => {
        // مقدارِ ردیفِ کارکرد «پروژه:ردیف» است؛ پروژه فقط شناسه (`parseHoursTarget`).
        const value = p.unitEntryId === undefined ? String(p.id) : `${p.id}:${p.unitEntryId}`;
        return <NativeSelectOption key={value} value={value}>{p.title}</NativeSelectOption>;
      })}
    </SearchableSelect>
  );
}

/**
 * فرمِ «شروعِ تایمر» — جدا تا داشبوردِ عضو هم همین را بگذارد (پورتِ
 * `time_logging_section()` که نسخهٔ قبلی روی داشبورد هم رندر می‌کرد).
 */
export function StartTimerForm({ projects, canLogGeneral }: {
  projects: HoursData['projects'];
  canLogGeneral: boolean;
}) {
  const t = useT();
  const [state, start] = useActionState(startTimerAction, {});
  useActionToast(state);
  return (
    <form action={start} className="flex flex-wrap items-end gap-2" data-tour="hours-timer-start">
      <Field className="flex-1">
        <FieldLabel htmlFor="start-project">{t("پروژه")}</FieldLabel>
        <ProjectSelect projects={projects} id="start-project" allowGeneral={canLogGeneral} />
      </Field>
      <Submit>
        <Play className="size-3.5" />
        {t("شروع")}
      </Submit>
    </form>
  );
}

/** فرمِ «ثبتِ دستی» — همان جداسازیِ بالا. */
export function ManualLogForm({ projects, canLogGeneral, today }: {
  projects: HoursData['projects'];
  canLogGeneral: boolean;
  today: string;
}) {
  const t = useT();
  const [state, log] = useActionState(logHoursAction, {});
  useActionToast(state);
  return (
    // ستون‌بندی با عرضِ **خودِ فرم** (container ِ log)، نه صفحه — در کارتِ کوچکِ داشبورد زیرِ هم می‌آید.
    <form action={log} className="@container/log grid gap-3" data-tour="hours-manual">
      <div className="grid gap-2 @xl/log:grid-cols-4">
        <Field className="@xl/log:col-span-2" data-tour="hours-manual-project">
          <FieldLabel htmlFor="log-project">{t("پروژه")}</FieldLabel>
          <ProjectSelect projects={projects} id="log-project" allowGeneral={canLogGeneral} />
        </Field>
        <Field className="min-w-0">
          <FieldLabel htmlFor="log-date">{t("تاریخ")}</FieldLabel>
          <DatePicker id="log-date" name="logDate" defaultValue={today} required />
        </Field>
        <div className="flex items-end gap-2" data-tour="hours-manual-time">
          <Field>
            <FieldLabel htmlFor="log-h">{t("ساعت")}</FieldLabel>
            <Input id="log-h" name="hours" type="number" min={0} className="num w-16" defaultValue={0} />
          </Field>
          <Field>
            <FieldLabel htmlFor="log-m">{t("دقیقه")}</FieldLabel>
            <Input id="log-m" name="minutes" type="number" min={0} max={59} className="num w-16" defaultValue={0} />
          </Field>
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <Field className="flex-1">
          <FieldLabel htmlFor="log-desc">{t("توضیح")}</FieldLabel>
          <Input id="log-desc" name="description" />
        </Field>
        <Submit>{t("ثبت")}</Submit>
      </div>
      <p className="text-xs text-muted-foreground">
        {t("ثبتِ همان روز و همان پروژه با ثبتِ قبلی ادغام می‌شود، نه ردیفِ تازه.")}
        {' '}{t("ساعت‌های ثبت‌شده تا ۲ هفته قابل ویرایش‌اند.")}
      </p>
    </form>
  );
}

/**
 * ردیفِ در حالِ ویرایش (۳.۲۹.۰) — جای همان ردیف در جدول می‌نشیند.
 *
 * ⚠️ پیش از این فرم در پنلی زیرِ کلِ فهرست باز می‌شد: در فهرستِ بلند بیرون از دید بود و
 * کلیکِ مداد «کار نکرد» به نظر می‌رسید.
 *
 * ⚠️ ذخیره با `onSubmit` است، نه `action={…}`: React پس از هر اکشنِ فرم فیلدها را به مقدارِ
 * آغازین برمی‌گرداند، حتی اگر سرور رد کرده باشد؛ یعنی با یک خطا («تاریخِ آینده») همهٔ
 * نوشته‌های کاربر می‌پرید.
 */
function EditLogRow({ log, projects, canLogGeneral, saving, onSave, onClose }: {
  log: LogRow;
  projects: HoursData['projects'];
  canLogGeneral: boolean;
  saving: boolean;
  onSave: (form: FormData) => void;
  onClose: () => void;
}) {
  const t = useT();
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    // روی گوشی فوکوس نمی‌دهیم: صفحه‌کلید بالا می‌آید و خودِ ردیف را می‌پوشاند.
    if (window.matchMedia('(pointer: fine)').matches) {
      form.querySelector<HTMLInputElement>('#e-h')?.focus({ preventScroll: true });
    }
    // فرم از ردیف بلندتر است؛ برای ردیف‌های پایینِ صفحه فقط به اندازهٔ لازم می‌لغزد.
    form.scrollIntoView({ block: 'nearest' });
  }, []);

  return (
    <TableRow className="bg-primary/5 hover:bg-primary/5">
      <TableCell colSpan={5} className="py-3">
        <form
          ref={formRef}
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            startTransition(() => onSave(form));
          }}
          onKeyDown={(e) => {
            // ⚠️ Escape ِ تقویم یا فهرستِ باز مالِ خودِ آن‌هاست (پورتال‌اند ولی رویدادشان اینجا می‌رسد).
            if (e.key === 'Escape' && !e.defaultPrevented && e.currentTarget.contains(e.target as Node)) onClose();
          }}
          aria-label={t('ویرایشِ ثبتِ {date}', { date: ltr(log.logDate) })}
          data-tour="hours-edit-form"
          className="sticky start-3 grid w-[calc(100cqw-1.625rem)] scroll-my-20 animate-in gap-2 duration-200 fade-in-0 slide-in-from-top-2 motion-reduce:animate-none @lg/logs:grid-cols-[9.5rem_minmax(0,1fr)_auto] @lg/logs:items-end @4xl/logs:grid-cols-[9.5rem_minmax(0,1fr)_auto_minmax(0,1.5fr)_auto]"
        >
          <input type="hidden" name="logId" value={log.id} />
          <Field>
            <FieldLabel htmlFor="e-date">{t("تاریخ")}</FieldLabel>
            <DatePicker id="e-date" name="logDate" defaultValue={log.logDate} />
          </Field>
          <Field className="min-w-0">
            <FieldLabel htmlFor="e-project">{t("پروژه")}</FieldLabel>
            <ProjectSelect
              projects={withCurrentTarget(projects, log)}
              id="e-project"
              allowGeneral={canLogGeneral}
              defaultValue={log.projectId === null ? '' : (log.unitEntryId === null ? String(log.projectId) : `${log.projectId}:${log.unitEntryId}`)}
            />
          </Field>
          <div className="flex items-end gap-2">
            <Field className="w-16">
              <FieldLabel htmlFor="e-h">{t("ساعت")}</FieldLabel>
              <Input id="e-h" name="hours" type="number" min={0} className="num" defaultValue={Math.floor(log.minutes / 60)} />
            </Field>
            <Field className="w-16">
              <FieldLabel htmlFor="e-m">{t("دقیقه")}</FieldLabel>
              <Input id="e-m" name="minutes" type="number" min={0} max={59} className="num" defaultValue={log.minutes % 60} />
            </Field>
          </div>
          <Field className="min-w-0 @lg/logs:col-span-2 @4xl/logs:col-span-1">
            <FieldLabel htmlFor="e-desc">{t("توضیح")}</FieldLabel>
            <Input id="e-desc" name="description" defaultValue={log.description} />
          </Field>
          <div className="flex items-center gap-1 @lg/logs:h-9">
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? <><Spinner />{t('صبر کنید…')}</> : t("ذخیره")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={onClose}>{t("بستن")}</Button>
          </div>
        </form>
      </TableCell>
    </TableRow>
  );
}

/**
 * تایمرِ زنده — عددِ روی صفحه هر دقیقه جلو می‌رود.
 * ⚠️ فقط نمایش است؛ مدتِ واقعی را سرور از لحظهٔ شروع حساب می‌کند، پس بستنِ
 * تب چیزی را از بین نمی‌برد.
 */
function LiveMinutes({ from }: { from: number }) {
  const [minutes, setMinutes] = useState(from);

  useEffect(() => {
    setMinutes(from);
    const tick = setInterval(() => setMinutes((m) => m + 1), 60_000);
    return () => clearInterval(tick);
  }, [from]);

  return <span className="num text-2xl font-semibold">{hoursLabel(minutes)}</span>;
}

/**
 * ساعتِ کاری — تایمر، ثبتِ دستی و فهرستِ ثبت‌ها.
 * پورتِ `time_logging_section()` + `timer_banner()` + `view_hours()`.
 */
export function HoursView({ data }: { data: HoursData }) {
  const tr = useT();
  const ask = useConfirm();
  const t = useT();
  const [stopState, stop] = useActionState(stopTimerAction, {});
  useActionToast(stopState);
  const [confirmState, confirm] = useActionState(confirmPendingAction, {});
  useActionToast(confirmState);
  const [editing, setEditing] = useState<LogRow | null>(null);
  /** ردیفی که تازه ذخیره شد — چند لحظه رنگ می‌گیرد تا چشم گمش نکند. */
  const [savedId, setSavedId] = useState<number | null>(null);
  const [editState, edit, saving] = useActionState<HoursState, FormData>(async (prev, form) => {
    const result = await updateLogAction(prev, form);
    if (result.message) {
      // ⚠️ همراهِ خودِ دادهٔ تازه: بیرون از transition، ردیف یک لحظه با مقدارِ قدیمی برمی‌گشت.
      startTransition(() => {
        setSavedId(Number(form.get('logId')));
        setEditing(null);
      });
    }
    return result;
  }, {});
  useActionToast(editState);
  useEffect(() => {
    if (savedId === null) return;
    const timer = setTimeout(() => setSavedId(null), 1600);
    return () => clearTimeout(timer);
  }, [savedId]);
  /** بستن بی‌ذخیره؛ فوکوس به مدادِ همان ردیف برمی‌گردد تا کاربرِ صفحه‌کلید جایش را گم نکند. */
  const closeEdit = (id: number) => {
    setEditing(null);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-edit-log="${id}"]`)?.focus({ preventScroll: true }));
  };
  const { show } = useToast();
  /** نتیجهٔ اقدام‌های تک‌دکمه‌ای (ادامه/دور انداختنِ تایمر، حذف) — پیش از این نادیده می‌ماند. */
  const notify = (result: { message?: string; error?: string } | void) => {
    if (!result) return;
    if (result.error) show(t(result.error), 'error');
    else if (result.message) show(t(result.message));
  };

  const canLogSomething = data.canLogGeneral || data.projects.length > 0;
  const pageHref = (page: number) => `/hours?${hoursQuery(data.filter, page)}`;
  const filtered = data.rangeMinutes !== null;
  const showTimer = !data.pending && canLogSomething;

  return (
    <div className="grid gap-4">
      {/* ── تایمرِ پارک‌شده: مهم‌ترین حالت، پس بالاتر از همه (تمام‌عرض) ── */}
      {data.pending && (
        <Panel tone="warning" title={t("تایمرِ طولانی — تأیید کنید")}>
          <p className="text-sm text-muted-foreground">
            {t('{hours} روی «{project}» شمرده شد ({date}).', {
              hours: hoursLabel(data.pending.minutes),
              project: data.pending.projectTitle ?? t('کارِ عمومی'),
              date: ltr(data.pending.logDate),
            })}
            {' '}{t('چون بیش از ۵ ساعت است خودکار ثبت نشده — شاید یادتان رفته متوقفش کنید.')}
          </p>

          <form action={confirm} className="flex flex-wrap items-end gap-2" data-tour="hours-pending">
            <Field>
              <FieldLabel htmlFor="pc-h">{t("ساعت")}</FieldLabel>
              <Input
                id="pc-h" name="hours" type="number" min={0}
                className="num w-20"
                defaultValue={Math.floor(data.pending.minutes / 60)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="pc-m">{t("دقیقه")}</FieldLabel>
              <Input
                id="pc-m" name="minutes" type="number" min={0} max={59}
                className="num w-20"
                defaultValue={data.pending.minutes % 60}
              />
            </Field>
            <Submit>{t("ثبتِ این مدت")}</Submit>
            <Button type="button" size="sm" variant="outline" onClick={async () => notify(await resumePendingAction())}>
              <Play className="size-3.5" />
              {tr("ادامهٔ تایمر")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={async () => notify(await discardPendingAction())}>
              {tr("دور بینداز")}
            </Button>
          </form>
        </Panel>
      )}

      {/*
        ⚠️ تایمر کنارِ «این هفته» و «این ماه»، در یک ردیف (۲.۴.۱): پرکاربردترین
        بخشِ صفحه بی‌اسکرول دیده می‌شود. تایمر دو برابرِ هر کارت جا دارد چون
        انتخابگرِ پروژه و دکمه (یا توضیح و توقف) در آن است؛ روی موبایل زیرِ هم.
        `minmax(0, …)` نمی‌گذارد محتوای پهن ستون را از عرضش بیرون بزند.
      */}
      {/* data-tour: راهنمای تعاملی — تایمر و جمعِ این هفته/این ماه. */}
      <div
        data-tour="hours-summary"
        className={showTimer
          ? 'grid items-stretch gap-4 @3xl/main:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]'
          : 'grid gap-4 @2xl/main:grid-cols-2'}
      >
        {/* ── تایمرِ در حالِ اجرا / شروعِ تایمر ── */}
        {showTimer && (
          <Panel icon={<Clock />} title={tr("تایمر")}>
            {data.running ? (
              <form action={stop} className="grid gap-3" data-tour="hours-timer-stop">
                <div className="flex items-center gap-3">
                  <LiveMinutes from={data.running.minutes} />
                  <Badge variant="secondary">{data.running.projectTitle ?? t('کارِ عمومی')}</Badge>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <Field className="flex-1">
                    <FieldLabel htmlFor="stop-desc">{t("توضیح (اختیاری)")}</FieldLabel>
                    <Input id="stop-desc" name="description" placeholder={t("روی چه کار کردید؟")} />
                  </Field>
                  <Submit variant="outline">
                    <Pause className="size-3.5" />
                    {tr("توقف و ثبت")}
                  </Submit>
                </div>
              </form>
            ) : (
              <StartTimerForm projects={data.projects} canLogGeneral={data.canLogGeneral} />
            )}
          </Panel>
        )}
        {/* پورتِ آمارِ افزونه: هفتهٔ تقویمی از روزِ شروعِ تنظیمات + این ماه. */}
        <StatCard label={t("این هفته")} value={hoursLabel(data.totals.week)} />
        <StatCard label={t("این ماه")} value={hoursLabel(data.totals.month)} />
      </div>

      {/* ── ثبتِ دستی ── */}
      {canLogSomething ? (
        <Panel title={t("ثبتِ دستی")}>
          <ManualLogForm projects={data.projects} canLogGeneral={data.canLogGeneral} today={data.today} />
        </Panel>
      ) : (
        // پورتِ افزونه: بدونِ پروژهٔ باز و بدونِ مجوزِ ساعتِ عمومی، فرمی نیست.
        <p className="text-sm text-muted-foreground">{t("پروژهٔ بازی برای ثبتِ ساعت ندارید.")}</p>
      )}

      {/* ── فیلترها (پورتِ view_hours): بازه و نامِ پروژه؛ فرمِ GET تا لینک قابلِ اشتراک بماند ── */}
      {/* ⚠️ همان نوارِ فیلترِ دفترکل و گزارش‌ها: قابِ ساده، برچسبِ ریز، کنترل‌های `sm`. */}
      <div className="grid gap-2">
        <form method="get" action="/hours" className="flex flex-wrap items-end gap-2 rounded-xl border bg-card p-3" data-tour="hours-filter">
          <Field>
            <FieldLabel htmlFor="f-from" className="text-xs">{t("از تاریخ")}</FieldLabel>
            <DatePicker id="f-from" name="from" size="sm" className="w-[9.5rem]" defaultValue={data.filter.from} />
          </Field>
            <Field>
              <FieldLabel htmlFor="f-to" className="text-xs">{t("تا تاریخ")}</FieldLabel>
              <DatePicker id="f-to" name="to" size="sm" className="w-[9.5rem]" defaultValue={data.filter.to} />
            </Field>
            {/* ⚠️ کمینهٔ ۱۰rem (۳.۱۵.۱): روی گوشی کنارِ دو تاریخ به ۱۰۰ پیکسل فشرده می‌شد و «نام پروژ» بریده بود؛ حالا به سطرِ بعد می‌رود. */}
            <Field className="min-w-40 flex-1">
              <FieldLabel htmlFor="f-project" className="text-xs">{t("پروژه")}</FieldLabel>
              <Input
                id="f-project" name="project" list="hours-project-list" autoComplete="off"
                placeholder={t("نام پروژه…")} defaultValue={data.filter.project} className="h-8"
              />
              <datalist id="hours-project-list">
                {data.projectTitles.map((title) => <NativeSelectOption key={title} value={title} />)}
              </datalist>
            </Field>
            <Button type="submit" size="sm">{t("فیلتر")}</Button>
            {filtered && (
              <Button asChild size="sm" variant="outline"><Link href="/hours">{t("پاک‌کردن")}</Link></Button>
            )}
          </form>
          {/* پورتِ افزونه: جمع فقط وقتی فیلتری فعال است. */}
          {filtered && (
            <p className="text-sm">
              {t("مجموع در این بازه")}: <b className="num">{hoursLabel(data.rangeMinutes ?? 0)}</b>
            </p>
          )}
      </div>

      {/* ── فهرستِ ثبت‌ها ── */}
      {data.logs.length === 0 ? (
        <EmptyState
          title={filtered ? t("رکوردی در این بازه نیست.") : t("ساعتی ثبت نشده")}
          description={filtered ? undefined : t("با تایمر یا ثبتِ دستی شروع کنید.")}
        />
      ) : (
        // `@container/logs`: پهنای فرمِ ویرایشِ درونِ ردیف از قابِ جدول می‌آید، نه از خودِ جدول که روی گوشی پهن‌تر است.
        <div className="@container/logs">
        <Table data-tour="hours-list">
          <TableHeader>
            <TableRow>
              <TableHead>{t("تاریخ")}</TableHead>
              <TableHead>{t("پروژه")}</TableHead>
              <TableHead>{t("توضیح")}</TableHead>
              <TableHead numeric>{t("مدت")}</TableHead>
              <TableActionsHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.logs.map((l) => (editing?.id === l.id ? (
              <EditLogRow
                key={l.id} log={l} projects={data.projects} canLogGeneral={data.canLogGeneral}
                saving={saving} onSave={edit} onClose={() => closeEdit(l.id)}
              />
            ) : (
              <TableRow key={l.id} className={savedId === l.id ? 'bg-primary/10 duration-500' : 'duration-500'}>
                {/* روزِ هفته کنارِ تاریخ (۲.۱۰.۰). ⚠️ `num` فقط دورِ خودِ تاریخ؛ نامِ فارسیِ روز داخلش نمی‌رود (تستِ bidi). */}
                <TableCell className="whitespace-nowrap">
                  <span className="num">{l.logDate}</span>
                  {weekdayOfDate(l.logDate) !== null && (
                    <span className="ms-1.5 text-xs text-muted-foreground">{t(WEEKDAYS[weekdayOfDate(l.logDate)!]!)}</span>
                  )}
                </TableCell>
                <TableCell>{l.projectTitle ?? <span className="text-muted-foreground">{t("عمومی")}</span>}</TableCell>
                <TableCell className="max-w-64 truncate">{l.description || '—'}</TableCell>
                <TableNumericCell>{hoursLabel(l.minutes)}</TableNumericCell>
                <TableActionsCell>
                  {/* ⚠️ بعد از دو هفته ثبت قفل می‌شود — دکمه هم پنهان. */}
                  {l.editable ? (
                    <>
                      <IconButton
                        variant="ghost"
                        // مداد هنگامِ فشردن کوچک و کج می‌شود: کلیک همان لحظه حس می‌شود.
                        className="size-8 [&_svg]:transition-transform [&_svg]:duration-150 active:[&_svg]:scale-75 active:[&_svg]:-rotate-12"
                        label={t("ویرایش")}
                        onClick={() => setEditing(l)}
                        data-edit-log={l.id}
                        data-tour="hours-edit"
                      >
                        <Pencil className="size-3.5" />
                      </IconButton>
                      <IconButton
                        variant="ghost"
                        className="size-8 text-muted-foreground hover:text-destructive"
                        label={t("حذف")}
                        onClick={async () => {
                          if (!(await ask({ title: t('این ساعت حذف شود؟') }))) return;
                          const r = await deleteLogAction(l.id);
                          // «۲:۳۰ ساعتِ ۲۰۲۶-۱۲-۰۳ ({پروژه}) حذف شد» — نه «حذف شد» ِ کلی (۳.۲۵.۰).
                          notify(r?.error ? r : { message: t('{hours} ساعتِ {date} ({project}) حذف شد.', {
                            hours: hoursLabel(l.minutes), date: `⁦${l.logDate}⁩`, project: shortName(l.projectTitle ?? t('عمومی'), 30),
                          }) });
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </IconButton>
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <Lock className="size-3" aria-hidden />
                      {t("قفل‌شده")}
                    </span>
                  )}
                </TableActionsCell>
              </TableRow>
            )))}
          </TableBody>
        </Table>
        </div>
      )}

      {/* پورتِ pager ِ افزونه: ۱۵تایی با حفظِ فیلترها — صفحه در آدرس است، پس پیوند. */}
      <Pager
        page={data.pager.page}
        totalPages={data.pager.pages}
        total={data.pager.total}
        perPage={HOURS_PER_PAGE}
        hrefOf={pageHref}
        label={t('{n} ثبت', { n: data.pager.total })}
      />
    </div>
  );
}
