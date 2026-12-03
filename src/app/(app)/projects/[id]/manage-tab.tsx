'use client';

import { shortName } from '@/lib/short-name';
import { ALL_DAY_SPAN } from '@/domain/availability/weekly';
import { UserName, avatarFor } from '@/components/user-avatar';
import { useActionState, useMemo, useState, useTransition } from 'react';
import { useFormStatus } from 'react-dom';
import { Archive, ArchiveRestore, CircleAlert, CircleCheck, Trash2, TreePalm, TriangleAlert, X } from 'lucide-react';
import {
  deleteProjectAction, lightenAction, setArchivedAction, type DeleteActionState,
} from '../_form/tab-actions';
import { format } from '@/domain/money/money';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field, FieldLabel } from '@/components/ui/field';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableNumericCell, TableRow,
} from '@/components/ui/table';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { useT } from '@/i18n/client';
import { useConfirm } from '@/components/ui/confirm';
import { useToast } from '@/components/ui/toast';
import { TablePager, useTableView } from '@/components/ui/table-search';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { NativeSelectOption } from '@/components/ui/native-select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { DateRangePicker, type DateRangeValue } from '@/components/ui/date-picker';
import { filterLogs, localIsoDate, logMembers, totalMinutes } from '@/domain/projects/log-filter';
import { monthRange, weekRange } from '@/domain/reports/filters';
import { Panel } from '@/components/page-shell';
import { TelegramGroupPanel } from './telegram-group-panel';
import { ProjectCodePanel } from './project-code-panel';
import { Hint } from '@/components/ui/tooltip';
import { Amount } from '@/components/amount-privacy';

/**
 * تبِ مدیریت — بازسازیِ `manage_tab_html()`:
 * ساعتِ کاریِ اعضا ← بایگانی ← سبک‌سازی ← حذفِ سه‌حالته.
 */

export interface HourRow {
  userId: number;
  userName: string | null;
  minutes: number;
  /** تعدادِ ثبت‌های ساعت. */
  entries: number;
  /** نقش‌های این نفر روی همین پروژه (بی‌نقش یا غیرعضو = null). */
  roleNames?: string | null;
}

/** یک ثبتِ ساعت — پورتِ «جزئیاتِ ثبت‌ها» (`Timelogs::for_project`). */
export interface LogRow {
  id: number;
  logDate: string;
  /** برای فیلترِ عضو — با نام نه، چون دو عضو ممکن است هم‌نام باشند. */
  userId: number;
  userName: string | null;
  minutes: number;
  description: string;
}

/** یک سطرِ ماتریسِ دسترس‌پذیری — خانه‌ها به ترتیبِ نمایشِ هفته. */
export interface MatrixRowView {
  id: number;
  name: string;
  roles: string[];
  cells: Array<{ state: 'avail' | 'leave' | 'empty'; isToday: boolean; span: string; tip: string }>;
}

/** پورتِ `availability_matrix_html`: اعضا در سطرها، روزهای هفته (از روزِ آغازِ تنظیمات) در ستون‌ها. */
export function TeamMatrix({
  rows,
  dayLabels,
  frame = true,
}: {
  rows: MatrixRowView[];
  dayLabels: string[];
  /** داخلِ پنل بی‌قاب — پنل خودش قاب است. */
  frame?: boolean;
}) {
  const t = useT();
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{t("عضوی برای نمایش نیست.")}</p>;
  return (
    // ۳.۱۵.۱ — جدولِ شبکه‌ای: روزها می‌لغزند، نامِ عضو ثابت می‌ماند.
    <Table frame={frame} stickyFirst>
      <TableHeader>
        <TableRow>
          <TableHead>{t("عضو")}</TableHead>
          {dayLabels.map((d, i) => (
            <TableHead key={d} data-today={rows[0]?.cells[i]?.isToday || undefined} className={rows[0]?.cells[i]?.isToday ? 'text-primary' : ''}>
              {t(d)}{/* ⚠️ فاصلهٔ واقعی لازم است: بی آن مرورگر «ه» ِ آخرِ روز را به «ا» ِ «امروز» می‌چسباند (شکلِ «ھ»). */}{rows[0]?.cells[i]?.isToday ? <>{' '}<span className="ms-1 text-[10px]">{t("امروز")}</span></> : null}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.id}>
            {/* گوشی (۳.۱۷.۲): ستونِ ثابتِ نام باریک و نام کوتاه‌شده — تا چند روز کنارش دیده شود. */}
            <TableCell className="max-md:max-w-[8.5rem]">
              <UserName userId={r.id} name={r.name} size="sm" nameClassName="font-medium max-md:truncate" />
              {r.roles.length > 0 && <span className="block truncate text-[11px] text-muted-foreground">{r.roles.join(t('، '))}</span>}
            </TableCell>
            {r.cells.map((c, i) => (
              <Hint key={i} label={c.tip || undefined}>
                <TableCell data-today={c.isToday || undefined} className={`text-xs tabular-nums ${c.isToday ? 'bg-primary/5' : ''}`}>
                  {c.state === 'leave' ? (
                    <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-500">
                      <TreePalm className="size-3.5 shrink-0" aria-hidden />
                      {t("مرخصی")}{c.span ? <> {t("تا")} <span className="num">{c.span}</span></> : null}
                    </span>
                  ) : c.state === 'avail' ? (c.span && c.span !== ALL_DAY_SPAN ? <span className="num">{c.span}</span> : t("تمام روز")) : '·'}
                </TableCell>
              </Hint>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/**
 * پورتِ «جزئیاتِ ثبت‌ها»: تاریخ، عضو، مدت، توضیح — ۱۵تایی.
 * فیلترِ عضو (با جستجوی زنده) و بازهٔ تاریخ (با میان‌بُرِ «این هفته» و «این
 * ماه») روی همان ثبت‌های لودشده است (← log-filter)؛ با فیلترِ فعال، مجموعِ
 * مدتِ ثبت‌های منطبق هم زیرِ جدول می‌آید.
 */
function LogDetail({ logs, weekStart }: { logs: LogRow[]; weekStart: number }) {
  const t = useT();
  const [userId, setUserId] = useState('');
  const [range, setRange] = useState<DateRangeValue>({ from: '', to: '' });
  const members = useMemo(() => logMembers(logs), [logs]);
  const filtered = useMemo(
    () => filterLogs(logs, { userId, from: range.from, to: range.to }),
    [logs, userId, range],
  );
  const view = useTableView(filtered, (r) => `${r.userName ?? ''} ${r.description} ${r.logDate}`, 15);
  const filtering = userId !== '' || range.from !== '' || range.to !== '';
  if (logs.length === 0) return null;

  // ⚠️ هر تغییرِ فیلتر به صفحهٔ اول برمی‌گردد؛ وگرنه کاربر روی «صفحهٔ ۳» ِ
  // فهرستی می‌ماند که حالا کوتاه‌تر شده.
  const applyFilter = (next: { userId?: string; range?: DateRangeValue }) => {
    if (next.userId !== undefined) setUserId(next.userId);
    if (next.range !== undefined) setRange(next.range);
    view.setPage(1);
  };

  // همان پیش‌تنظیم‌های گزارشِ ساعت — «این هفته» از روزِ آغازِ هفتهٔ تنظیمات تا امروز.
  const presets = [
    { key: 'week', label: t('این هفته'), range: () => weekRange(localIsoDate(new Date()), weekStart) },
    { key: 'month', label: t('این ماه'), range: () => monthRange(localIsoDate(new Date())) },
  ];

  return (
    <Panel
      title={t("جزئیاتِ ثبت‌ها")}
      actions={(
        <>
          <SearchableSelect
            size="sm"
            aria-label={t("عضو")}
            value={userId}
            onValueChange={(v) => applyFilter({ userId: v })}
            containerClassName="w-44"
            renderMedia={avatarFor(members)}
          >
            <NativeSelectOption value="">{t("همهٔ اعضا")}</NativeSelectOption>
            {members.map((m) => (
              <NativeSelectOption key={m.id} value={m.id}>{m.name}</NativeSelectOption>
            ))}
          </SearchableSelect>
          <DateRangePicker
            size="sm"
            aria-label={t("تاریخ")}
            placeholder={t("تاریخ")}
            value={range}
            onChange={(v) => applyFilter({ range: v })}
            presets={presets}
            // تنظیمات: ۰ = شنبه؛ react-day-picker: ۰ = یکشنبه.
            weekStartsOn={((weekStart + 6) % 7) as 0 | 1 | 2 | 3 | 4 | 5 | 6}
            className="w-52"
          />
          {filtering && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => applyFilter({ userId: '', range: { from: '', to: '' } })}
            >
              <X />
              {t("پاک کردن")}
            </Button>
          )}
        </>
      )}
    >
      {/*
        ⚠️ `table-fixed` با پهنای درصدی: ستون‌ها در کلِ عرضِ کارت پخش می‌شوند،
        مستقل از طولِ محتوا. چیدمانِ خودکار فضا را به نسبتِ متن پخش می‌کرد
        (تاریخ وسطِ ستونی پهن)، و ستونِ توضیحاتِ `w-full` همه را در ابتدای ردیف
        به هم می‌چسباند. ستونِ آخر باقیِ عرض را می‌گیرد.
      */}
      <Table frame={false} className="table-fixed" stack>
        <TableHeader>
          <TableRow>
            {/*
              ⚠️ تاریخ از اول تراز است، نه انتها: در نمای چپ‌به‌راست تاریخِ راست‌چین
              با فاصلهٔ زیاد از ستونِ عضو جدا می‌افتاد. ستون‌ها هم باریک‌تر، تا توضیحات جا داشته باشد.
            */}
            <TableHead className="w-28">{t("تاریخ")}</TableHead>
            <TableHead className="w-[30%]">{t("عضو")}</TableHead>
            <TableHead numeric className="w-20">{t("مدت")}</TableHead>
            <TableHead>{t("توضیحات")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {view.rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell className="num">{r.logDate}</TableCell>
              <TableCell className="break-words"><UserName userId={r.userId} name={r.userName ?? '—'} /></TableCell>
              <TableNumericCell>{hhmm(r.minutes)}</TableNumericCell>
              <TableCell className="break-words">{r.description || '—'}</TableCell>
            </TableRow>
          ))}
          {filtered.length === 0 && (
            <TableRow>
              <TableCell colSpan={4} className="py-4 text-center text-xs text-muted-foreground">
                {t("نتیجه‌ای نیست")}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      {(view.totalPages > 1 || (filtering && filtered.length > 0)) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TablePager view={view} />
          {filtering && filtered.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {t("مجموع ساعت کاری")}:{' '}
              <span className="num font-medium text-foreground">{hhmm(totalMinutes(filtered))}</span>
            </p>
          )}
        </div>
      )}
    </Panel>
  );
}

/** شمارش‌های اثرِ پروژه — همان‌هایی که تصمیمِ حذف رویشان گرفته می‌شود. */
export interface ImpactCounts {
  ledgerRows: number;
  paymentRows: number;
  timelogRows: number;
  openRequests: number;
}

/**
 * «وضعیت پروژه» در بالای تبِ مدیریت — پورتِ `kteam-manage-stats` + یادداشتِ
 * حالت. مدیر پیش از رسیدن به جعبهٔ حذف (تهِ تب) می‌بیند پروژه چقدر دادهٔ
 * مالی/کاری دارد و حذفش قفل است یا نه.
 */
function ImpactPanel({ counts, state, totalMinutes }: {
  counts: ImpactCounts;
  state: 'clean' | 'confirm' | 'locked';
  totalMinutes: number;
}) {
  const t = useT();
  /**
   * ⚠️ ساعتِ کاری دو عدد دارد: جمعِ ساعت (عددِ اصلی) و شمارِ ثبت‌ها (زیرنویس).
   * پیش از این «۵۴ · ۱۷۹:۰۰» کنارِ هم و بی‌برچسب بود و معلوم نبود ۵۴ چیست.
   */
  const stats: Array<{ label: string; value: string; hint?: string }> = [
    { label: t('تراکنش‌های مالی'), value: String(counts.ledgerRows) },
    { label: t('پرداخت‌های ثبت‌شده'), value: String(counts.paymentRows) },
    { label: t('ساعت کاری'), value: hhmm(totalMinutes), hint: t('{n} ثبت', { n: counts.timelogRows }) },
  ];
  if (counts.openRequests > 0) stats.push({ label: t('درخواست پرداختِ باز'), value: String(counts.openRequests) });

  return (
    <Panel title={t('وضعیت پروژه')}>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stats.map(({ label, value, hint }) => (
          <div key={label} className="rounded-lg border bg-card px-3 py-2">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="num text-base font-semibold">{value}</dd>
            {hint && <dd className="text-xs text-muted-foreground">{hint}</dd>}
          </div>
        ))}
      </dl>
      {state === 'locked' ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>
            <strong>{t('این پروژه پرداختِ ناقص (ماندهٔ باز) دارد.')}</strong>{' '}
            {t('تا وقتی ماندهٔ کارفرما/عضو تسویه نشود، حذف تحت هیچ شرایطی ممکن نیست.')}
          </AlertDescription>
        </Alert>
      ) : state === 'confirm' ? (
        <Alert variant="warning">
          <TriangleAlert />
          <AlertDescription>{t('این پروژه داده‌ی مالی/کاری دارد؛ حذف فقط با تأیید صریح ممکن است.')}</AlertDescription>
        </Alert>
      ) : (
        <Alert>
          <CircleCheck />
          <AlertDescription>{t('این پروژه داده‌ی مالی یا ساعت کاری ندارد و آزادانه قابل حذف است.')}</AlertDescription>
        </Alert>
      )}
    </Panel>
  );
}

export interface LightenSummaryView {
  minutes: number;
  price: string;
  clientPaidEur: string;
  memberPaidEur: string;
  wasTender: boolean;
}

/** دقیقه → «۱۲:۳۰» — همان شکلی که نسخهٔ قبلی ساعتِ کاری را نشان می‌دهد. */
function hhmm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}

function DeleteSubmit({ label, variant, onPick, disabled = false }: {
  label: string;
  variant: 'default' | 'destructive';
  onPick: () => void;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" variant={variant} disabled={pending || disabled} onClick={onPick}>
      {label}
    </Button>
  );
}

/**
 * جعبهٔ حذف — سه حالتِ R-PROJ-01:
 * clean — بدونِ دادهٔ مالی/کاری: یک دکمه
 * confirm — تایپِ عینِ نامِ پروژه + انتخابِ «جداسازی» یا «حذف کامل»
 * locked — ماندهٔ باز دارد: هیچ دکمه‌ای نیست
 */
function DeleteBox({
  projectId,
  title,
  state,
}: {
  projectId: number;
  title: string;
  state: 'clean' | 'confirm' | 'locked';
}) {
  const tr = useT();
  const t = useT();
  const [result, formAction] = useActionState<DeleteActionState, FormData>(deleteProjectAction, {});
  const [mode, setMode] = useState<'detach' | 'full'>('detach');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [typed, setTyped] = useState('');

  if (state === 'locked') {
    return (
      <Panel tone="danger" title={t("حذف پروژه")}>
        <p className="text-xs text-muted-foreground">
          {tr("این پروژه پرداختِ ناقص (ماندهٔ باز) دارد. تا وقتی ماندهٔ کارفرما/عضو تسویه نشود، حذف تحت هیچ شرایطی ممکن نیست.")}
        </p>
      </Panel>
    );
  }

  return (
    <Panel tone="danger" title={t("حذف پروژه")}>

      {state === 'clean' ? (
        <>
          <p className="text-xs text-muted-foreground">
            {tr("این پروژه داده‌ی مالی یا ساعت کاری ندارد و آزادانه حذف می‌شود.")}
          </p>
          <div>
            {/*
              ⚠️ حتی پروژهٔ «تمیز» هم با یک کلیک نمی‌رود: حذف برگشت‌ناپذیر است و
              دکمه‌ای که همان‌جا کار را تمام کند، خطای دستِ لغزیده را به فاجعه
              تبدیل می‌کند. تأیید در مودالِ جدا و با تایپِ نامِ پروژه —
              همان محافظی که مسیرِ «دادهٔ مالی دارد» از اول داشت.
            */}
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => { setConfirmOpen(true); setTyped(''); }}
            >
              {t("حذف پروژه")}
            </Button>
          </div>
          {result.error && (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertDescription>{tr(result.error)}</AlertDescription>
            </Alert>
          )}

          <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle className="text-destructive">{t("حذفِ همیشگیِ پروژه")}</DialogTitle>
                <DialogDescription>
                  {tr('پروژهٔ «{title}» و تسک‌ها، فایل‌ها و کامنت‌هایش برای همیشه حذف می‌شوند. این کار برگشت ندارد.', { title })}
                </DialogDescription>
              </DialogHeader>

              <form action={formAction} className="grid gap-3">
                <input type="hidden" name="projectId" value={projectId} />
                <Field>
                  <FieldLabel htmlFor="del-confirm">
                    {tr('برای تأیید، نامِ پروژه را تایپ کنید:')}
                  </FieldLabel>
                  <Input
                    id="del-confirm"
                    autoComplete="off"
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    placeholder={title}
                  />
                </Field>
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setConfirmOpen(false)}>
                    {t("انصراف")}
                  </Button>
                  {/* دکمه تا وقتی نام دقیقاً تایپ نشده خاموش است. */}
                  <DeleteSubmit
                    label={t("بله، حذف کن")}
                    variant="destructive"
                    onPick={() => {}}
                    disabled={typed.trim() !== title.trim()}
                  />
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </>
      ) : (
        <form action={formAction} className="grid gap-2">
          <input type="hidden" name="projectId" value={projectId} />
          <input type="hidden" name="mode" value={mode} />

          <p className="text-xs text-muted-foreground">
            {tr("این پروژه داده‌ی مالی/کاری دارد. برای حذف، نامِ پروژه را عیناً تایپ کنید و روش را انتخاب کنید:")}
          </p>

          <Field>
            <FieldLabel htmlFor="del-title">{t("نام پروژه:")}</FieldLabel>
            <Input
              id="del-title"
              name="confirmTitle"
              placeholder={title}
              autoComplete="off"
            />
          </Field>

          <div className="flex flex-wrap gap-2">
            <DeleteSubmit
              label={t("حذف + نگه‌داشتن تراکنش‌ها (جداسازی)")}
              variant="default"
              onPick={() => setMode('detach')}
            />
            <DeleteSubmit
              label={t("حذف کامل (با تراکنش‌ها)")}
              variant="destructive"
              onPick={() => setMode('full')}
            />
          </div>

          <p className="text-[11px] text-muted-foreground">
            {tr("«جداسازی»: پروژه می‌رود ولی تراکنش‌ها حذف نمی‌شوند و با ذکرِ نامِ پروژه در شرحشان در «پرداخت‌های بی‌پروژه» می‌مانند (مانده حساب دست‌نخورده). «حذف کامل»: تراکنش‌ها هم پاک و مانده حساب بازمحاسبه می‌شود.")}
          </p>

          {result.error && (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertDescription>{tr(result.error)}</AlertDescription>
            </Alert>
          )}
        </form>
      )}
    </Panel>
  );
}

function LightenBox({
  projectId,
  isArchived,
  summary,
}: {
  projectId: number;
  isArchived: boolean;
  summary: LightenSummaryView | null;
}) {
  const tr = useT();
  const confirm = useConfirm();
  const t = useT();
  const { show } = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (summary) {
    return (
      <Panel title={t("سبک‌سازی دیتابیس")}>
        <p className="text-xs text-muted-foreground">{t("این پروژه سبک شده است. خلاصهٔ ثابت‌شده:")}</p>
        <dl className="grid gap-1 text-xs sm:grid-cols-2">
          <div className="flex gap-1">
            <dt className="text-muted-foreground">{t("مجموع ساعت کاری:")}</dt>
            <dd className="num">{hhmm(summary.minutes)}</dd>
          </div>
          <div className="flex gap-1">
            <dt className="text-muted-foreground">{t("قیمت:")}</dt>
            <dd className="num"><Amount>{format(summary.price)}</Amount></dd>
          </div>
          <div className="flex gap-1">
            <dt className="text-muted-foreground">{t("دریافتی کارفرما:")}</dt>
            <dd className="num"><Amount>{format(summary.clientPaidEur)}</Amount></dd>
          </div>
          <div className="flex gap-1">
            <dt className="text-muted-foreground">{t("پرداختی به اعضا:")}</dt>
            <dd className="num"><Amount>{format(summary.memberPaidEur)}</Amount></dd>
          </div>
        </dl>
        {summary.wasTender && <Badge variant="outline">{t("پیش‌تر مناقصه بوده")}</Badge>}
      </Panel>
    );
  }

  return (
    <Panel title={t("سبک‌سازی دیتابیس")}>
      <p className="text-xs text-muted-foreground">
        {tr("فایل‌ها، تسک‌ها، کامنت‌ها، چک‌لیست QA و جزئیات ساعت کاری پاک می‌شوند تا دیتابیس سبک شود. سوابق مالی، اعضا، کارفرمایان و یک خلاصه می‌مانند. این کار برگشت‌ناپذیر است.")}
      </p>
      {isArchived ? (
        <div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={async () => {
              if (!(await confirm({
                title: tr('پروژه سبک شود؟'),
                description: tr('فایل‌ها، تسک‌ها، کامنت‌ها و جزئیاتِ ساعت پاک می‌شوند. این کار برگشت‌ناپذیر است.'),
              }))) return;
              startTransition(async () => {
                const result = await lightenAction(projectId);
                if (result.error) setError(result.error);
                else show(tr('پروژه سبک شد.'));
              });
            }}
          >
            {tr("سبک‌سازی پروژه")}
          </Button>
        </div>
      ) : (
        /* R-PROJ-06 — قدمِ برگشت‌پذیر (بایگانی) پیش از قدمِ برگشت‌ناپذیر. */
        <Alert variant="warning">
          <TriangleAlert />
          <AlertDescription>{tr("برای سبک‌سازی، ابتدا پروژه را از همین صفحه بایگانی کنید.")}</AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>{t(error)}</AlertDescription>
        </Alert>
      )}
    </Panel>
  );
}

export function ManageTab({
  projectId,
  title,
  isArchived,
  hours,
  canManage,
  deleteState,
  impactCounts = null,
  canDelete = false,
  canLighten = false,
  lightenSummary,
  logs = [],
  matrix = [],
  dayLabels = [],
  weekStart = 0,
  section = 'settings',
}: {
  /**
   * ۳.۱۶.۰ — یک تبِ شلوغ دو تب شد: `team` (در دسترس بودن، ساعت، ثبت‌ها) و `settings` (کد، تلگرام،
   * و «منطقهٔ خطر»: وضعیتِ داده، بایگانی، سبک‌سازی، حذف). پیش از این همه زیرِ «مدیریت» بود.
   */
  section?: 'team' | 'settings';
  projectId: number;
  title: string;
  isArchived: boolean;
  hours: HourRow[];
  canManage: boolean;
  deleteState: 'clean' | 'confirm' | 'locked';
  impactCounts?: ImpactCounts | null;
  canDelete?: boolean;
  canLighten?: boolean;
  lightenSummary: LightenSummaryView | null;
  logs?: LogRow[];
  matrix?: MatrixRowView[];
  dayLabels?: string[];
  /** روزِ آغازِ هفته از تنظیمات (۰ = شنبه). */
  weekStart?: number;
}) {
  const tr = useT();
  const t = useT();
  const { show } = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const totalMinutes = hours.reduce((sum, h) => sum + h.minutes, 0);

  return (
    /**
     * ⚠️ هر بخش یک **کارتِ خط‌چین** است، نه ردیف‌های چسبیده: تبِ مدیریت چند
     * کارِ بی‌ربط به هم دارد (ساعت، ثبت‌ها، در دسترس بودن، بایگانی، سبک‌سازی،
     * حذف) و بدونِ مرز، چشم نمی‌فهمید کجا یکی تمام و بعدی شروع می‌شود.
     * تصویرِ شاخص از ۱.۷۴.۰ در فرمِ «ویرایش» ِ پروژه است، نه اینجا.
     * خط‌چین عمدی است: مرزِ نرم، تا از کادرِ **قرمزِ توپرِ** حذف تفکیک شود.
     */
    // ⚠️ همهٔ پنل‌ها هم‌عرض‌اند: پیش از این ماتریس ۵xl بود و بقیه ۲xl، و تب دو لبهٔ
    // ناهمسان داشت. عرض را خودِ تب (`TabPanel`) تعیین می‌کند، مثلِ بقیهٔ تب‌ها.
    <div className="grid grid-cols-1 gap-4">
      {section === 'team' ? (
        <>
      {canManage && (
        <div data-tour="project-team-availability">
        <Panel title={t("در دسترس بودنِ اعضای پروژه")}>
          <TeamMatrix rows={matrix} dayLabels={dayLabels} frame={false} />
        </Panel>
        </div>
      )}
      <div data-tour="project-team-hours">
      <Panel title={t("ساعت کاری اعضا")}>
        {hours.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("ساعتِ کاری‌ای ثبت نشده.")}</p>
        ) : (
          <Table frame={false} stack>
            <TableHeader>
              <TableRow>
                <TableHead>{t("عضو")}</TableHead>
                <TableHead>{t("نقش در پروژه")}</TableHead>
                <TableHead numeric>{t("ساعت کاری")}</TableHead>
                <TableHead numeric>{t("تعداد ثبت")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {hours.map((h) => (
                <TableRow key={h.userId}>
                  <TableCell><UserName userId={h.userId} name={h.userName ?? String(h.userId)} size="sm" /></TableCell>
                  <TableCell className="text-muted-foreground">{h.roleNames || '—'}</TableCell>
                  <TableNumericCell>{hhmm(h.minutes)}</TableNumericCell>
                  <TableNumericCell>{h.entries}</TableNumericCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell className="font-semibold">{t("مجموع ساعت کاری")}</TableCell>
                <TableCell />
                <TableNumericCell className="font-semibold">{hhmm(totalMinutes)}</TableNumericCell>
                <TableNumericCell className="font-semibold">
                  {hours.reduce((sum, h) => sum + h.entries, 0)}
                </TableNumericCell>
              </TableRow>
            </TableBody>
          </Table>
        )}
      </Panel>
      </div>
      {canManage && <div data-tour="project-team-logs"><LogDetail logs={logs} weekStart={weekStart} /></div>}
        </>
      ) : (
        <>
      {canManage && <div data-tour="project-settings-code"><ProjectCodePanel projectId={projectId} /></div>}
      {canManage && <div data-tour="project-settings-telegram"><TelegramGroupPanel projectId={projectId} /></div>}

      {/*
        «منطقهٔ خطر» (۳.۱۶.۰) — کارهای برگشت‌ناپذیر یا سنگین یک‌جا و جدا با مرزِ قرمز، مثلِ تنظیماتِ
        GitHub/Linear. «وضعیتِ پروژه» همین‌جاست چون دقیقاً می‌گوید حذف چه پیامدی دارد.
      */}
      {canManage && (
        <section className="grid gap-4 rounded-2xl border border-destructive/30 p-3 sm:p-4" aria-labelledby="danger-zone" data-tour="project-settings-danger">
          <h3 id="danger-zone" className="text-sm font-bold text-destructive">{t('منطقهٔ خطر')}</h3>
          {canManage && impactCounts && (
        <ImpactPanel counts={impactCounts} state={deleteState} totalMinutes={totalMinutes} />
      )}
          <Panel title={t("بایگانی")}>
            <p className="text-xs text-muted-foreground">
              {tr("بایگانی برگشت‌پذیر است؛ پروژهٔ بایگانی‌شده فقط در تبِ بایگانی دیده می‌شود.")}
            </p>
            <div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const next = !isArchived;
                    const result = await setArchivedAction(projectId, next);
                    if (result.error) { setError(result.error); return; }
                    // نامِ پروژه + «برگردان» (۳.۲۵.۰) — بایگانی برگشت‌پذیر است.
                    const name = shortName(title);
                    show(next ? t('پروژهٔ «{name}» بایگانی شد.', { name }) : t('پروژهٔ «{name}» از بایگانی خارج شد.', { name }), 'success', {
                      action: {
                        label: t('برگردان'),
                        onClick: () => startTransition(async () => {
                          const undo = await setArchivedAction(projectId, !next);
                          if (undo.error) show(t(undo.error), 'error');
                          else show(next ? t('پروژهٔ «{name}» از بایگانی خارج شد.', { name }) : t('پروژهٔ «{name}» بایگانی شد.', { name }));
                        }),
                      },
                    });
                  })
                }
              >
                {isArchived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
                {isArchived ? t('خارج کردن از بایگانی') : t('بایگانی کردن پروژه')}
              </Button>
            </div>
            {error && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>{t(error)}</AlertDescription>
        </Alert>
      )}
          </Panel>
          {canLighten && <LightenBox projectId={projectId} isArchived={isArchived} summary={lightenSummary} />}
          {canDelete && <DeleteBox projectId={projectId} title={title} state={deleteState} />}
        </section>
      )}
        </>
      )}
    </div>
  );
}
