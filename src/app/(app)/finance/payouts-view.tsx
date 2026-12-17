'use client';

import { UserName } from '@/components/user-avatar';
import { Fragment, useActionState, useEffect, useState, useTransition } from 'react';
import { useFormStatus } from 'react-dom';
import { Banknote, Check, CircleAlert, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  decideRequestAction, deleteRecurringAction, payRecurringAction,
  payRequestAction, payUnitAction, saveRecurringAction, type PayoutState,
} from './_form/payout-actions';
import { format, formatIn } from '@/domain/money/money';
import {
  BUCKET_LABELS, dueBucket, intervalLabel, KIND_LABELS, PERIOD_NOUNS, UNIT_LABELS,
  type DueBucket, type IntervalUnit,
} from '@/domain/finance/recurring';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { Field, FieldLabel, FieldDescription } from '@/components/ui/field';
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@/components/ui/input-group';
import { Textarea } from '@/components/ui/textarea';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Table, TableActionsCell, TableActionsHead, TableBody, TableCell, TableHead, TableHeader,
  TableDateCell, TableNumericCell, TableRow,
} from '@/components/ui/table';
import { Section } from '@/components/page-shell';
import { formatDate } from '@/i18n/datetime';
import { useActionToast, useToast } from '@/components/ui/toast';
import { useT, useTimeZone } from '@/i18n/client';
import { TablePager, TableSearch, useTableView } from '@/components/ui/table-search';
import { BankDirectory, type BankRow } from './bank-directory';
import { useConfirm } from '@/components/ui/confirm';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { MultiSelect } from '@/components/ui/combobox';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Checkbox } from '@/components/ui/checkbox';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { DatePicker } from '@/components/ui/date-picker';
import { SearchInput } from '@/components/ui/search-input';
import { useSearchParams } from 'next/navigation';
import { Hint } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { Amount, useAmountsMasked } from '@/components/amount-privacy';
import { Lightbox } from '@/components/lightbox';
import { ReceiptThumb } from './ledger-detail';
import type { ReceiptView } from './ledger-view';
import { localizeProjectTag } from '@/domain/ledger/mirror';

export interface RequestRow {
  id: number;
  amount: string;
  currencyCode: string | null;
  note: string;
  status: string;
  decisionNote: string;
  ledgerId: number | null;
  createdAt: Date;
  userId?: number | null;
  userName: string | null;
  projectTitle: string | null;
  /** ماندهٔ قراردادِ عضو در همان پروژه — پورتِ ستونِ `member_summary`. */
  remaining: string | null;
  remainingCurrencyCode: string | null;
  /** خانهٔ بانکی — کارت/شبا/حساب (پورتِ `bank_cell`). */
  bankCard: string | null;
  bankIban: string | null;
  bankAccount: string | null;
}

/** کارکردِ تعدادیِ پرداخت‌نشده (Flow 1 ِ افزونه). */
export interface UnitRow {
  id: number;
  entryDate: string;
  quantity: string;
  amount: string;
  /** پرداخت‌شده و مانده (۲.۲۵.۰) — ردیفِ «بخشی پرداخت‌شده» هم در همین فهرست است. */
  paidAmount?: string;
  remaining?: string;
  currencyCode: string | null;
  userId?: number | null;
  userName: string | null;
  projectTitle: string | null;
}

/** پرداختِ بی‌پروژه — مانده از «جداسازی». */
export interface DetachedRow {
  id: number;
  paidAt: string | null;
  direction: string;
  amount: string;
  currencyCode: string | null;
  note: string;
  userId?: number | null;
  userName: string | null;
  receiptId: number | null;
  /** برای دیالوگِ جزئیات (۳.۱۵.۰). */
  ledgerId?: number | null;
  accountName?: string | null;
  ledgerDescription?: string | null;
  receipts?: ReceiptView[];
}

/** برچسبِ جهتِ پرداخت — پورتِ `payment_dir_label()`. */
const PAY_DIRECTION_LABELS: Record<string, string> = {
  incoming: 'دریافت از کارفرما',
  member_payout: 'پرداخت به عضو',
  project_expense: 'هزینهٔ پروژه',
  project_cost: 'هزینهٔ پروژه',
};

export interface RecurringRow {
  id: number;
  title: string;
  amount: string;
  currencyId: number | null;
  currencyCode: string | null;
  vendorId: number | null;
  categoryTagId: number | null;
  categoryName: string | null;
  note: string;
  /** معادلِ یورو به نرخِ روز — null یعنی بی‌نرخ. */
  amountEur: string | null;
  kind: string;
  intervalUnit: string;
  intervalCount: number;
  nextDueDate: string;
  accountId: number | null;
  accountName: string | null;
  vendorName: string | null;
  isActive: boolean;
  /** به حسابِ این عضو (۲.۴۹.۰). */
  chargeUserId: number | null;
  chargeUserName: string | null;
  chargePct: string;
}

const STATUS: Record<string, { label: string; variant: 'secondary' | 'success' | 'outline' | 'warning' }> = {
  pending: { label: 'در انتظار', variant: 'warning' },
  approved: { label: 'تأییدشده', variant: 'secondary' },
  paid: { label: 'پرداخت‌شده', variant: 'success' },
  rejected: { label: 'ردشده', variant: 'outline' },
};

/** برچسبِ تب‌های وضعیت — همان چهار وضعیت + «همه» و «بایگانی‌شده». */
const REQUEST_TAB_LABELS: Record<RequestTab, string> = {
  pending: 'در انتظار',
  approved: 'تأییدشده',
  paid: 'پرداخت‌شده',
  rejected: 'ردشده',
  all: 'همه',
  archived: 'بایگانی‌شده',
};

const BUCKET_STYLE: Record<DueBucket, string> = {
  overdue: 'text-destructive',
  week: 'text-orange-700 dark:text-orange-500',
  month: 'text-amber-700 dark:text-amber-500',
  next_month: 'text-muted-foreground',
  later: 'text-muted-foreground',
};

const field = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  const tr = useT();
  return <Button type="submit" disabled={pending}>{pending ? <><Spinner />{tr('در حالِ ثبت…')}</> : label}</Button>;
}

/**
 * درخواست‌های پرداخت و هزینه‌های دوره‌ای.
 *
 * ⚠️ هر دو در نهایت ردیفِ دفتر می‌نویسند، پس دکمهٔ پرداخت حسابِ مقصد و تاریخ
 * می‌خواهد و همان گاردهای حسابداری (قفلِ دوره) رویشان اعمال می‌شود.
 */
type RequestTab = 'pending' | 'approved' | 'paid' | 'rejected' | 'all' | 'archived';

export function PayoutsView({
  section,
  requests,
  unpaidUnits = [],
  detachedPayments = [],
  archivedRequests = [],
  isOwner,
  lockDate = null,
  categories = [],
  recurring,
  members = [],
  accounts,
  currencies,
  vendors,
  today,
  canManage,
  directory,
}: {
  archivedRequests?: RequestRow[];
  unpaidUnits?: UnitRow[];
  detachedPayments?: DetachedRow[];
  /** تأیید/رد فقط مالک (پورتِ `manage_options`)؛ حسابدار فقط پرداخت می‌کند. */
  isOwner: boolean;
  lockDate?: string | null;
  categories?: Array<{ id: number; name: string | null }>;
  /**
   * کدام نیمه رندر شود.
   *
   * ⚠️ چرا یک پراپ و نه دو فایل: تقسیمِ فیزیکیِ این ۵۲۰ خط چهار چیز را
   * می‌شکست — `field` و `Submit` که هر دو دیالوگ از آن استفاده می‌کنند،
   * `TablePager` که بینِ دو بخش افتاده، و تایپ‌هایی که `finance-page`
   * ایمپورت می‌کند. نتیجهٔ دیدنی همان است: دو تبِ جدا.
   */
  section: 'members' | 'expenses';
  requests: RequestRow[];
  recurring: RecurringRow[];
  /** اعضای فعال — برای «به حسابِ عضو» ِ اشتراک. */
  members?: Array<{ id: number; name: string }>;
  accounts: Array<{ id: number; name: string; currencyCode: string | null }>;
  currencies: Array<{ id: number; code: string; isDefault: boolean }>;
  vendors: Array<{ id: number; name: string; isActive?: boolean }>;
  today: string;
  canManage: boolean;
  /** دفترچهٔ بانکی — سرور تصمیم گرفته چه کسی و چه ستونی دیده شود. */
  directory: { showPhone: boolean; rows: BankRow[] };
}) {
  const tr = useT();
  /**
   * جستجوی زندهٔ درخواست‌ها.
   * ⚠️ نام و پروژه هر دو گشته می‌شوند: حسابدار گاهی دنبالِ «چه کسی» است و
   * گاهی دنبالِ «کدام پروژه».
   */
  /**
   * تب‌های وضعیت — پورتِ `status_tabs()`: مالک همهٔ وضعیت‌ها (+ بایگانی پس از
   * قفل)، حسابدار فقط تأییدشده/پرداخت‌شده. سرور همین‌ها را برگردانده؛ تب فقط
   * فیلترِ نمایش است.
   */
  const tabs: RequestTab[] = isOwner
    ? ['pending', 'approved', 'paid', 'rejected', 'all', ...(lockDate ? ['archived' as const] : [])]
    : ['approved', 'paid', 'all'];
  const [status, setStatus] = useState<RequestTab>(tabs[0]!);
  const tabRows = status === 'archived'
    ? archivedRequests
    : requests.filter((r) => status === 'all' || r.status === status);
  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  const requestsView = useTableView(
    tabRows, (r) => `${r.userName ?? ''} ${r.projectTitle ?? ''}`,
  );
  const t = useT();
  const tz = useTimeZone();
  const confirm = useConfirm();
  const [rejectTarget, setRejectTarget] = useState<RequestRow | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [expenseStatus, setExpenseStatus] = useState<'active' | 'inactive' | 'all'>('active');
  const [pending, startTransition] = useTransition();
  const [payTarget, setPayTarget] = useState<RequestRow | null>(null);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringRow | null>(null);
  /** نوعِ هزینه در فرم — «تکرار» برای «یک‌بار» معنا ندارد و پنهان می‌شود. */
  const [formKind, setFormKind] = useState<'recurring' | 'once'>('recurring');
  useEffect(() => { if (expenseOpen) setFormKind(editing?.kind === 'once' ? 'once' : 'recurring'); }, [expenseOpen, editing]);
  /** پرداختِ بی‌پروژه‌ای که جزئیاتش باز است (۳.۱۵.۰). */
  const [detached, setDetached] = useState<DetachedRow | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);

  const [payState, payAction] = useActionState<PayoutState, FormData>(payRequestAction, {});
  const { show } = useToast();
  useActionToast(payState, { success: 'پرداخت ثبت شد.' });
  const [expenseState, expenseAction] = useActionState<PayoutState, FormData>(saveRecurringAction, {});
  useActionToast(expenseState, { success: 'هزینه ذخیره شد.' });

  useEffect(() => { if (payState.ok) setPayTarget(null); }, [payState]);
  const [unitTarget, setUnitTarget] = useState<UnitRow | null>(null);
  const [unitState, unitAction] = useActionState<PayoutState, FormData>(payUnitAction, {});
  useActionToast(unitState, { success: 'پرداخت ثبت شد.' });
  useEffect(() => { if (unitState.ok) setUnitTarget(null); }, [unitState]);
  useEffect(() => { if (expenseState.ok) { setExpenseOpen(false); setEditing(null); } }, [expenseState]);

  const act = (fn: () => Promise<PayoutState>) =>
    startTransition(async () => {
      const result = await fn();
      if (result.error) show(tr(result.error), 'error');
      else show(tr('انجام شد.'), 'success');
    });

  // هزینه‌ها بر پایهٔ سررسید سطل‌بندی می‌شوند — همان دسته‌های نسخهٔ قبلی.
  /**
   * فیلترِ هزینه‌های دوره‌ای.
   *
   * ⚠️ فیلتر **پیش از** دسته‌بندی اعمال می‌شود، نه داخلِ هر دسته: وگرنه
   * دسته‌ای که همهٔ ردیف‌هایش فیلتر شده‌اند، سرصفحهٔ خالی نشان می‌داد.
   */
  const [expenseQuery, setExpenseQuery] = useState('');
  // پیوندِ «هزینه‌ها» ی تبِ طرف‌حساب‌ها با `?vendor=` می‌آید (پورتِ `exp_url`).
  const searchParams = useSearchParams();
  /**
   * چند طرف‌حساب با هم — پورتِ فیلترِ چندتاییِ نسخهٔ قبلی. ⚠️ با شناسه، نه نام:
   * دو طرف‌حسابِ هم‌نام دیگر با هم قاطی نمی‌شوند. `?vendor=` نام است و یک‌بار
   * به شناسه برگردانده می‌شود.
   */
  // چیپِ طرف‌حساب خودش دکمه است؛ مبلغِ داخلش نباید دکمهٔ «نمایش» ِ دوم باشد (دکمه در دکمه).
  const amountsMasked = useAmountsMasked();
  const [expenseVendors, setExpenseVendors] = useState<number[]>(() => {
    const name = searchParams.get('vendor');
    const hit = name ? vendors.find((v) => v.name === name) : undefined;
    return hit ? [hit.id] : [];
  });
  const [expenseKind, setExpenseKind] = useState('');
  // پورتِ فیلترِ زندهٔ صفحهٔ هزینه‌ها: دسته، حساب، بازهٔ سررسید.
  const [expenseCategory, setExpenseCategory] = useState('');
  const [expenseAccount, setExpenseAccount] = useState('');
  const [dueFrom, setDueFrom] = useState('');
  const [dueTo, setDueTo] = useState('');
  const clearExpenseFilters = () => {
    setExpenseQuery(''); setExpenseVendors([]); setExpenseKind('');
    setExpenseCategory(''); setExpenseAccount(''); setDueFrom(''); setDueTo('');
  };

  const needle = expenseQuery.trim().toLowerCase();
  const visibleRecurring = recurring.filter((x) => {
    // ⚠️ غیرفعال‌ها هم دیدنی‌اند — هزینهٔ یک‌بارِ پرداخت‌شده پیش از این برای همیشه گم می‌شد.
    if (expenseStatus === 'active' && !x.isActive) return false;
    if (expenseStatus === 'inactive' && x.isActive) return false;
    if (expenseVendors.length > 0 && (x.vendorId === null || !expenseVendors.includes(x.vendorId))) return false;
    if (expenseKind && x.kind !== expenseKind) return false;
    if (expenseCategory && String(x.categoryTagId ?? '') !== expenseCategory) return false;
    if (expenseAccount && String(x.accountId ?? '') !== expenseAccount) return false;
    if (dueFrom && x.nextDueDate < dueFrom) return false;
    if (dueTo && x.nextDueDate > dueTo) return false;
    if (needle === '') return true;
    return `${x.title} ${x.vendorName ?? ''} ${x.accountName ?? ''}`
      .toLowerCase().includes(needle);
  });

  const buckets = new Map<DueBucket, RecurringRow[]>();
  for (const r of visibleRecurring) {
    const key = dueBucket(r.nextDueDate, today);
    buckets.set(key, [...(buckets.get(key) ?? []), r]);
  }
  const bucketOrder: DueBucket[] = ['overdue', 'week', 'month', 'next_month', 'later'];

  // جمعِ معادلِ یوروی فهرستِ فیلترشده (پورتِ «جمعِ زندهٔ یورو»).
  const eurTotal = visibleRecurring.reduce((sum, r) => sum + Number(r.amountEur ?? 0), 0);
  const eurMissing = visibleRecurring.filter((r) => r.amountEur === null).length;
  // پورتِ `by_vendor`: جمعِ هزینه‌های فعال به‌ازای هر طرف‌حساب و ارز؛ کلیک = فیلتر.
  const vendorSummary = (() => {
    const m = new Map<string, { vendor: string; vendorId: number | null; code: string; total: number }>();
    for (const r of recurring) {
      if (!r.isActive || !r.vendorName) continue;
      const key = `${r.vendorName}|${r.currencyCode ?? ''}`;
      const cur = m.get(key) ?? { vendor: r.vendorName, vendorId: r.vendorId, code: r.currencyCode ?? '', total: 0 };
      cur.total += Number(r.amount);
      m.set(key, cur);
    }
    return [...m.entries()].map(([key, v]) => ({
      key, vendor: v.vendor, vendorId: v.vendorId, code: v.code, total: v.total.toFixed(2),
    }));
  })();
  /**
   * ۳.۱۵.۰ — جمعِ هر طرف‌حساب کنارِ نامش **داخلِ** فهرستِ بازشو، نه ردیفی از چیپ زیرِ فیلترها:
   * آن ردیف همان فیلترِ بالا را تکرار می‌کرد و با زیاد شدنِ طرف‌حساب‌ها چند سطر می‌شد.
   */
  const vendorHint = new Map<number, string>();
  for (const v of vendorSummary) {
    if (v.vendorId === null) continue;
    const text = amountsMasked ? '•••••' : `${formatIn(v.total, v.code)} ${v.code}`;
    const prev = vendorHint.get(v.vendorId);
    vendorHint.set(v.vendorId, prev ? `${prev} · ${text}` : text);
  }

  return (
    <div className="grid gap-4 md:gap-6">
      {/* ---- درخواست‌های پرداخت ---- */}
      {section === 'members' && (
      <Section
        title={t("درخواست‌های پرداخت")}
        // روی جدولِ درخواست‌ها.
        actions={requests.length > 0
          ? <TableSearch view={requestsView} placeholder={tr('جستجوی عضو یا پروژه…')} />
          : undefined}
      >
        <Tabs data-tour="finance-requests-status" value={status} onValueChange={(v) => setStatus(v as typeof status)}>
          {/* روی صفحهٔ باریک پیمایشِ افقی، به‌جای بیرون‌زدن از صفحه — مثلِ بقیهٔ نوارهای تب. */}
          <div className="overflow-x-auto overflow-y-hidden">
            <TabsList className="w-max">
              {tabs.map((key) => (
                <TabsTrigger key={key} value={key} className="flex-none px-3">
                  {t(REQUEST_TAB_LABELS[key])}
                  {key === 'pending' && pendingCount > 0 && (
                    <Badge variant="secondary" className="num px-1.5 py-0 text-[10px]">{pendingCount}</Badge>
                  )}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>
        {tabRows.length === 0 ? (
          <p data-tour="finance-requests-table" className="text-sm text-muted-foreground">{t("درخواستی در این وضعیت نیست")}</p>
        ) : (
          <Table data-tour="finance-requests-table" stack>
            <TableHeader>
              <TableRow>
                <TableHead>{t("عضو")}</TableHead>
                <TableHead>{t("پروژه")}</TableHead>
                <TableHead numeric>{t("مبلغ")}</TableHead>
                <TableHead numeric>{t("ماندهٔ قرارداد")}</TableHead>
                <TableHead>{t("تاریخ")}</TableHead>
                <TableHead>{t("وضعیت")}</TableHead>
                <TableHead>{t("اطلاعات بانکی")}</TableHead>
                {canManage && <TableActionsHead />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {requestsView.rows.map((r) => {
                const s = STATUS[r.status] ?? { label: r.status, variant: 'secondary' as const };
                return (
                  <TableRow key={r.id}>
                    <TableCell>
                      <UserName userId={r.userId} name={r.userName ?? '—'} size="sm" />
                      {/* یادداشتِ خودِ عضو روی درخواست — پورتِ ستونِ «توضیح». */}
                      {r.note && <span className="block text-xs text-muted-foreground">{localizeProjectTag(r.note, t)}</span>}
                    </TableCell>
                    <TableCell>{r.projectTitle ?? '—'}</TableCell>
                    <TableNumericCell><Amount>{formatIn(r.amount, r.currencyCode)} {r.currencyCode ?? ''}</Amount></TableNumericCell>
                    <TableNumericCell className="text-muted-foreground">
                      {r.remaining === null ? '—' : <Amount>{`${formatIn(r.remaining, r.remainingCurrencyCode)} ${r.remainingCurrencyCode ?? ''}`}</Amount>}
                    </TableNumericCell>
                    <TableDateCell className="text-muted-foreground">{formatDate(r.createdAt, tz)}</TableDateCell>
                    <TableCell>
                      <Badge variant={s.variant}>{t(s.label)}</Badge>
                      {r.decisionNote && (
                        <span className="ms-2 text-xs text-muted-foreground">{r.decisionNote}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {r.bankCard || r.bankIban || r.bankAccount ? (
                        <span className="grid">
                          {r.bankCard && <span>{t("کارت")}: <span className="num">{r.bankCard}</span></span>}
                          {r.bankIban && <span>{t("شبا")}: <span className="num">{r.bankIban}</span></span>}
                          {r.bankAccount && <span>{t("حساب")}: <span className="num">{r.bankAccount}</span></span>}
                        </span>
                      ) : '—'}
                    </TableCell>
                    {canManage && (
                      <TableActionsCell>
                        {/*
                          پورتِ `request_actions()`: مالک → تأیید (در انتظار)، پرداخت
                          (در انتظار یا تأییدشده)، رد با دلیل (در انتظار/تأییدشده)؛
                          حسابدار → فقط پرداختِ تأییدشده.
                        */}
                          {isOwner && r.status === 'pending' && (
                            <Button
                              size="sm" variant="outline" disabled={pending}
                              onClick={() => act(() => decideRequestAction(r.id, 'approved'))}
                            >
                              <Check className="size-3.5" />
                              {tr("تأیید")}
                            </Button>
                          )}
                          {/*
                            ⚠️ برچسبِ کوتاه: با «ثبت پرداخت در حسابداری» ستونِ اقدام ۳۳۵px
                            می‌شد و دکمهٔ «رد» در ۱۲۸۰px بیرونِ جدول (اسکرولِ افقی) می‌افتاد.
                          */}
                          {(r.status === 'approved' || (isOwner && r.status === 'pending')) && (
                            <Hint label={tr("ثبت پرداخت در حسابداری")}>
                              <Button
                                size="sm" variant="outline" disabled={pending} onClick={() => setPayTarget(r)}
                              >
                                <Banknote className="size-3.5" />
                                {tr("پرداخت")}
                              </Button>
                            </Hint>
                          )}
                          {/* «رد» قابِ دکمه دارد مثلِ «تأیید» و «پرداخت» (۲.۲۵.۰) — ghost کنارشان متنِ ساده دیده می‌شد. */}
                          {isOwner && (r.status === 'pending' || r.status === 'approved') && (
                            <Button
                              size="sm" variant="outline"
                              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                              disabled={pending}
                              onClick={() => { setRejectNote(''); setRejectTarget(r); }}
                            >
                              <X className="size-3.5" />
                              {tr("رد")}
                            </Button>
                          )}
                      </TableActionsCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Section>
      )}

      {/* ⚠️ صفحه‌بند به جدولِ درخواست‌ها تعلق دارد، نه به هزینه‌ها. */}
      {section === 'members' && <TablePager view={requestsView} />}

      {/* ---- کارکردهای پرداخت‌نشده — Flow 1: حسابدار ردیف را مستقیم می‌پردازد ---- */}
      {section === 'members' && (
      <Section
        title={t("کارکردهای پرداخت‌نشده")}
        description={tr("ردیف‌های کارکردِ تعدادی که هنوز پرداخت نشده‌اند و درخواستِ بازی ندارند؛ «ثبت در حسابداری» ردیفِ برداشت را می‌نویسد و کارکرد «پرداخت‌شده» می‌شود.")}
      >
        {unpaidUnits.length === 0 ? (
          <p data-tour="finance-unpaid-units" className="text-sm text-muted-foreground">{t("موردی نیست.")}</p>
        ) : (
          <Table data-tour="finance-unpaid-units" stack>
            <TableHeader>
              <TableRow>
                <TableHead>{t("تاریخ")}</TableHead>
                <TableHead>{t("عضو")}</TableHead>
                <TableHead>{t("پروژه")}</TableHead>
                <TableHead numeric>{t("تعداد")}</TableHead>
                <TableHead numeric>{t("مبلغ")}</TableHead>
                {canManage && <TableActionsHead />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {unpaidUnits.map((u) => (
                <TableRow key={u.id}>
                  <TableDateCell>{u.entryDate}</TableDateCell>
                  <TableCell><UserName userId={u.userId} name={u.userName ?? '—'} size="sm" /></TableCell>
                  <TableCell>{u.projectTitle ?? '—'}</TableCell>
                  <TableNumericCell>{format(u.quantity)}</TableNumericCell>
                  <TableNumericCell>
                    <Amount>{formatIn(u.remaining ?? u.amount, u.currencyCode)} {u.currencyCode ?? ''}</Amount>
                    {/* بخشی پرداخت‌شده: مانده بزرگ، کلِ مبلغ کوچک زیرش. */}
                    {Number(u.paidAmount ?? 0) > 0 && (
                      <span className="block text-xs text-muted-foreground">
                        <Amount>{tr('مانده از {total}', { total: formatIn(u.amount, u.currencyCode) })}</Amount>
                      </span>
                    )}
                  </TableNumericCell>
                  {canManage && (
                    <TableActionsCell>
                      <Button size="sm" variant="outline" disabled={pending} onClick={() => setUnitTarget(u)}>
                        <Banknote className="size-3.5" />
                        {tr("ثبت در حسابداری")}
                      </Button>
                    </TableActionsCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>
      )}

      {/* ---- پرداخت‌های بی‌پروژه — مانده از «جداسازی» ---- */}
      {section === 'members' && detachedPayments.length > 0 && (
      <Section
        title={t("پرداخت‌های بی‌پروژه")}
        description={tr("ردیف‌هایی که با «جداسازی» از پروژهٔ حذف‌شده مانده‌اند؛ پول در دفتر هست و نامِ پروژه در توضیحات.")}
      >
        <Table stack>
          <TableHeader>
            <TableRow>
              <TableHead>{t("تاریخ")}</TableHead>
              <TableHead>{t("طرف")}</TableHead>
              <TableHead>{t("نوع")}</TableHead>
              <TableHead numeric>{t("مبلغ")}</TableHead>
              <TableHead>{t("توضیحات")}</TableHead>
              <TableHead>{t("رسید")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {/* ۳.۱۵.۰ — کلیک روی ردیف جزئیات و همهٔ رسیدها را باز می‌کند. */}
            {detachedPayments.map((p) => (
              <TableRow key={p.id} className="cursor-pointer" onClick={() => setDetached(p)}>
                <TableDateCell>{p.paidAt ?? '—'}</TableDateCell>
                <TableCell><UserName userId={p.userId} name={p.userName ?? '—'} size="sm" /></TableCell>
                <TableCell>{t(PAY_DIRECTION_LABELS[p.direction] ?? p.direction)}</TableCell>
                <TableNumericCell><Amount>{formatIn(p.amount, p.currencyCode)} {p.currencyCode ?? ''}</Amount></TableNumericCell>
                <TableCell className="text-muted-foreground">{localizeProjectTag(p.note ?? '', t) || '—'}</TableCell>
                <TableCell>
                  {p.receiptId ? (
                    <a href={`/api/files/${p.receiptId}`} target="_blank" rel="noopener noreferrer" className="underline" onClick={(e) => e.stopPropagation()}>
                      {t("رسید")}
                    </a>
                  ) : '—'}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>
      )}

      {/* ---- هزینه‌های دوره‌ای ---- */}
      {section === 'expenses' && (
      <Section
        title={t("هزینه‌های دوره‌ای")}
        actions={canManage ? (
          <Button data-tour="finance-expense-add" size="sm" onClick={() => { setEditing(null); setExpenseOpen(true); }}>
            <Plus className="size-4" />
            {tr("افزودن هزینه")}
          </Button>
        ) : undefined}
      >

        {recurring.filter((r) => r.isActive).length > 0 && (
          <div data-tour="finance-expense-filters" className="flex flex-wrap items-center gap-2">
            <SearchInput
              value={expenseQuery}
              onChange={(e) => setExpenseQuery(e.target.value)}
              placeholder={tr('جستجوی عنوان، طرف‌حساب یا دسته…')}
            />
            <div className="w-full sm:w-56" aria-label={tr('طرف‌حساب')}>
              <MultiSelect
                size="sm"
                options={vendors.map((v) => ({ value: v.id, label: v.name, hint: vendorHint.get(v.id) }))}
                selected={expenseVendors}
                onChange={setExpenseVendors}
                placeholder={tr('همهٔ طرف‌حساب‌ها')}
                summarizeAfter={1}
                summaryLabel={(n) => tr('{n} طرف‌حساب', { n })}
              />
            </div>
            <NativeSelect
              size="sm"
              containerClassName="w-full sm:w-44"
              value={expenseKind}
              onChange={(e) => setExpenseKind(e.target.value)}
              aria-label={tr('نوع')}
            >
              <NativeSelectOption value="">{tr('هر نوع')}</NativeSelectOption>
              <NativeSelectOption value="recurring">{tr('دوره‌ای')}</NativeSelectOption>
              <NativeSelectOption value="once">{tr('یک‌بار')}</NativeSelectOption>
            </NativeSelect>
            <NativeSelect
              size="sm"
              containerClassName="w-full sm:w-44"
              value={expenseStatus}
              onChange={(e) => setExpenseStatus(e.target.value as 'active' | 'inactive' | 'all')}
              aria-label={tr('وضعیت')}
            >
              <NativeSelectOption value="active">{tr('فعال')}</NativeSelectOption>
              <NativeSelectOption value="inactive">{tr('غیرفعال')}</NativeSelectOption>
              <NativeSelectOption value="all">{tr('همه')}</NativeSelectOption>
            </NativeSelect>
            <SearchableSelect
              size="sm"
              containerClassName="w-full sm:w-44"
              value={expenseCategory}
              onValueChange={(v) => setExpenseCategory(v)}
              aria-label={tr('دسته')}
            >
              <NativeSelectOption value="">{tr('همهٔ دسته‌ها')}</NativeSelectOption>
              {categories.map((c) => <NativeSelectOption key={c.id} value={c.id}>{c.name ?? ''}</NativeSelectOption>)}
            </SearchableSelect>
            <SearchableSelect
              size="sm"
              containerClassName="w-full sm:w-44"
              value={expenseAccount}
              onValueChange={(v) => setExpenseAccount(v)}
              aria-label={tr('حسابِ پرداخت')}
            >
              <NativeSelectOption value="">{tr('همهٔ حساب‌ها')}</NativeSelectOption>
              {accounts.map((a) => <NativeSelectOption key={a.id} value={a.id}>{a.name}</NativeSelectOption>)}
            </SearchableSelect>
            <DatePicker size="sm" value={dueFrom} onChange={(v) => setDueFrom(v)} className="w-36" aria-label={tr('سررسید از')} />
            <DatePicker size="sm" value={dueTo} onChange={(v) => setDueTo(v)} className="w-36" aria-label={tr('سررسید تا')} />
            <Button size="sm" variant="ghost" onClick={clearExpenseFilters}>{tr('پاک‌کردنِ فیلترها')}</Button>
          </div>
        )}

        {recurring.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="me-2">
              <Amount>{tr('جمعِ معادلِ یورو: {sum}', { sum: format(eurTotal.toFixed(2)) })}</Amount>
              {eurMissing > 0 && ` (${tr('{n} مورد بی‌نرخ', { n: eurMissing })})`}
            </span>
          </div>
        )}

        {/*
          ⚠️ یک جدول با یک سرستون، نه یک جدولِ بی‌سرستون برای هر سبد: هر سبد
          پهنای ستون‌های خودش را می‌گرفت و مبلغ و سررسیدِ «معوق» زیرِ مبلغ و
          سررسیدِ «این هفته» نمی‌افتاد. حالا نامِ سبد ردیفِ گروه است.
        */}
        {visibleRecurring.length === 0 ? (
          <EmptyState title={t("هزینهٔ دوره‌ای ثبت نشده")} />
        ) : (
          <Table data-tour="finance-expense-table" stack>
            <TableHeader>
              <TableRow>
                <TableHead>{t("هزینه")}</TableHead>
                <TableHead numeric>{t("مبلغ")}</TableHead>
                <TableHead numeric>{t("معادل یورو")}</TableHead>
                <TableHead>{t("سررسیدِ بعدی")}</TableHead>
                {canManage && <TableActionsHead />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {bucketOrder.filter((b) => buckets.has(b)).map((bucket) => (
                <Fragment key={bucket}>
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={canManage ? 5 : 4} className={`bg-muted/30 py-1.5 text-xs font-semibold ${BUCKET_STYLE[bucket]}`}>
                      {t(BUCKET_LABELS[bucket])}
                    </TableCell>
                  </TableRow>
                  {buckets.get(bucket)!.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>
                        {r.title}
                        <span className="ms-2 text-xs text-muted-foreground">
                          {t(KIND_LABELS[r.kind as 'recurring'] ?? r.kind)}
                          {r.kind === 'recurring' && ` · ${intervalLabel(r.intervalUnit as IntervalUnit, r.intervalCount, t)}`}
                          {!r.isActive && ` · ${t('غیرفعال')}`}
                        </span>
                        {r.vendorName && (
                          <Badge variant="secondary" className="ms-2">{r.vendorName}</Badge>
                        )}
                        {r.categoryName && (
                          <Badge variant="outline" className="ms-1">{r.categoryName}</Badge>
                        )}
                        {r.accountName && (
                          <span className="ms-2 text-xs text-muted-foreground">{r.accountName}</span>
                        )}
                        {r.chargeUserId && (
                          <Badge variant="warning" className="ms-1">
                            {Number(r.chargePct) < 100
                              ? tr('به حسابِ {name} ({pct}٪)', { name: r.chargeUserName ?? '', pct: String(Number(r.chargePct)) })
                              : tr('به حسابِ {name}', { name: r.chargeUserName ?? '' })}
                          </Badge>
                        )}
                      </TableCell>
                      <TableNumericCell><Amount>{formatIn(r.amount, r.currencyCode)} {r.currencyCode ?? ''}</Amount></TableNumericCell>
                      <TableNumericCell className="text-muted-foreground">
                        {r.amountEur === null ? '—' : <Amount>{format(r.amountEur)}</Amount>}
                      </TableNumericCell>
                      <TableDateCell>{r.nextDueDate}</TableDateCell>
                      {canManage && (
                        <TableActionsCell>
                          <Hint label={r.accountId === null ? tr('بدونِ حساب فقط سررسید جلو می‌رود') : undefined}>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={pending}
                            onClick={async () => {
                              // پورتِ `pay()`: بدونِ حساب هیچ ردیفی نوشته نمی‌شود، فقط نوبت می‌گذرد.
                              if (r.accountId === null && !(await confirm({
                                title: t('پرداخت بدونِ ثبت در دفتر؟'),
                                description: t('این هزینه حسابِ پرداخت ندارد؛ فقط سررسیدش جلو می‌رود و ردیفی در دفتر نوشته نمی‌شود.'),
                              }))) return;
                              act(() => payRecurringAction(r.id, r.nextDueDate));
                            }}
                          >
                            <Banknote className="size-3.5" />
                            {tr("ثبت پرداخت")}
                          </Button>
                          </Hint>
                          <IconButton
                            variant="ghost"
                            className="size-8"
                            label={t("ویرایش")}
                            onClick={() => { setEditing(r); setExpenseOpen(true); }}
                          >
                            <Pencil className="size-3.5" />
                          </IconButton>
                          <IconButton
                            variant="ghost"
                            className="size-8 text-muted-foreground hover:text-destructive"
                            label={t("حذف")}
                            disabled={pending}
                            onClick={async () => {
                              if (await confirm({ title: t('این هزینه حذف شود؟') })) act(() => deleteRecurringAction(r.id));
                            }}
                          >
                            <Trash2 className="size-3.5" />
                          </IconButton>
                        </TableActionsCell>
                      )}
                    </TableRow>
                  ))}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>
      )}

      {/* ---- مودالِ ردِ درخواست با دلیل (پورتِ فرمِ inline ِ «رد کردن») ---- */}
      <Dialog open={rejectTarget !== null} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("ردِ درخواست")}</DialogTitle>
            <DialogDescription>
              {tr("دلیل برای عضو فرستاده می‌شود؛ خالی هم می‌تواند بماند.")}
            </DialogDescription>
          </DialogHeader>
          {rejectTarget && (
            <div className="grid gap-3">
              <p className="flex items-center gap-1.5 text-sm">
                <UserName userId={rejectTarget.userId} name={rejectTarget.userName} size="sm" /> — <Amount className="num">{format(rejectTarget.amount)}</Amount>
              </p>
              <Textarea
                aria-label={tr("دلیل رد (اختیاری)")}
                placeholder={tr("دلیل رد (اختیاری)")}
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
              />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setRejectTarget(null)}>{t("انصراف")}</Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={pending}
                  onClick={() => {
                    const target = rejectTarget;
                    setRejectTarget(null);
                    act(() => decideRequestAction(target.id, 'rejected', rejectNote));
                  }}
                >
                  {tr("رد کردن")}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ---- مودالِ پرداختِ درخواست ---- */}
      <Dialog open={payTarget !== null} onOpenChange={(o) => !o && setPayTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("ثبت پرداخت در حسابداری")}</DialogTitle>
            <DialogDescription>
              {tr("یک ردیفِ خرج در حسابِ انتخابی نوشته می‌شود و درخواست «پرداخت‌شده» می‌گردد.")}
            </DialogDescription>
          </DialogHeader>

          {payTarget && (
            <form action={payAction} className="grid gap-3">
              <input type="hidden" name="requestId" value={payTarget.id} />
              <p className="flex items-center gap-1.5 text-sm">
                <UserName userId={payTarget.userId} name={payTarget.userName} size="sm" /> — <Amount className="num">{format(payTarget.amount)}</Amount>
              </p>

              <Field>
                <FieldLabel htmlFor="pay-account">{t("حساب")}</FieldLabel>
                <SearchableSelect id="pay-account" name="accountId" containerClassName="w-full" defaultValue={accounts[0]?.id ?? ''}>
                  {accounts.map((a) => (
                    <NativeSelectOption key={a.id} value={a.id}>{a.name} ({a.currencyCode})</NativeSelectOption>
                  ))}
                </SearchableSelect>
              </Field>

              <Field>
                <FieldLabel htmlFor="pay-date">{t("تاریخ")}</FieldLabel>
                <DatePicker id="pay-date" name="entryDate" defaultValue={today} required />
              </Field>

              {/* پورتِ `record_payment_url`: مبلغِ درخواست معادلِ تعهد است؛ مبلغِ واقعی از حساب اختیاری. */}
              <Field>
                <FieldLabel htmlFor="pay-amount">{t("مبلغِ واقعی از حساب (اختیاری)")}</FieldLabel>
                <Input id="pay-amount" name="amount" inputMode="decimal" className="num" placeholder={payTarget.amount} />
                <FieldDescription>
                  {tr("در ارزِ حساب؛ خالی یعنی همان مبلغِ درخواست. مبلغِ درخواست به‌عنوانِ معادلِ تعهدِ عضو ثبت می‌شود.")}
                </FieldDescription>
              </Field>

              {payState.error && (
                <Alert variant="destructive">
                  <CircleAlert />
                  <AlertDescription>
                    {tr(payState.error)}
                  </AlertDescription>
                </Alert>
              )}

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setPayTarget(null)}>{t("انصراف")}</Button>
                <Submit label={t("ثبت پرداخت")} />
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* ---- مودالِ پرداختِ مستقیمِ کارکرد (پورتِ from_unit) ---- */}
      <Dialog open={unitTarget !== null} onOpenChange={(o) => !o && setUnitTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("ثبت در حسابداری")}</DialogTitle>
            <DialogDescription>
              {tr("یک ردیفِ برداشت به عضو نوشته می‌شود و کارکرد «پرداخت‌شده» می‌گردد.")}
            </DialogDescription>
          </DialogHeader>
          {unitTarget && (
            <form action={unitAction} className="grid gap-3">
              <input type="hidden" name="unitEntryId" value={unitTarget.id} />
              <p className="flex flex-wrap items-center gap-1.5 text-sm">
                <UserName userId={unitTarget.userId} name={unitTarget.userName} size="sm" /> — {unitTarget.projectTitle} — <Amount className="num">{formatIn(unitTarget.amount, unitTarget.currencyCode)} {unitTarget.currencyCode ?? ''}</Amount>
              </p>
              {/* قسط (۲.۲۵.۰): پیش‌فرض کلِ مانده؛ کمتر بنویسید تا ردیف «بخشی پرداخت‌شده» بماند. */}
              <Field>
                <FieldLabel htmlFor="unit-part">
                  {tr('مبلغِ این قسط ({code})', { code: unitTarget.currencyCode ?? '' })}
                </FieldLabel>
                <Input
                  id="unit-part" name="part" inputMode="decimal" className="num" dir="ltr"
                  defaultValue={String(Number(unitTarget.remaining ?? unitTarget.amount))}
                />
                <FieldDescription>
                  {Number(unitTarget.paidAmount ?? 0) > 0
                    ? tr('تا امروز {paid} پرداخت شده؛ مانده {left}. کمتر از مانده = قسطی دیگر.', {
                        paid: format(unitTarget.paidAmount ?? '0'), left: format(unitTarget.remaining ?? unitTarget.amount),
                      })
                    : tr('کمتر از کلِ مبلغ بنویسید تا بقیه بعداً پرداخت شود.')}
                </FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="unit-account">{t("حساب")}</FieldLabel>
                <SearchableSelect id="unit-account" name="accountId" containerClassName="w-full" defaultValue={accounts[0]?.id ?? ''}>
                  {accounts.map((a) => (
                    <NativeSelectOption key={a.id} value={a.id}>{a.name} ({a.currencyCode})</NativeSelectOption>
                  ))}
                </SearchableSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="unit-date">{t("تاریخ")}</FieldLabel>
                <DatePicker id="unit-date" name="entryDate" defaultValue={today} required />
              </Field>
              <Field>
                <FieldLabel htmlFor="unit-amount">{t("مبلغِ واقعی از حساب (اختیاری)")}</FieldLabel>
                <Input id="unit-amount" name="amount" inputMode="decimal" className="num" placeholder={unitTarget.remaining ?? unitTarget.amount} />
              </Field>
              {unitState.error && (
                <Alert variant="destructive">
                  <CircleAlert />
                  <AlertDescription>
                    {tr(unitState.error)}
                  </AlertDescription>
                </Alert>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setUnitTarget(null)}>{t("انصراف")}</Button>
                <Submit label={t("ثبت پرداخت")} />
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* ---- جزئیاتِ پرداختِ بی‌پروژه (۳.۱۵.۰) ---- */}
      <Dialog open={detached !== null} onOpenChange={(open) => { if (!open) setDetached(null); }}>
        <DialogContent dismissable className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{tr('جزئیاتِ پرداخت')}</DialogTitle>
            <DialogDescription className="num">#{detached?.id ?? ''}</DialogDescription>
          </DialogHeader>
          {detached && (
            <div className="grid gap-4 text-sm">
              <Table frame={false}>
                <TableBody>
                  {([
                    [tr('تاریخ'), detached.paidAt ?? '—'],
                    [tr('طرف'), detached.userName ? <UserName userId={detached.userId ?? null} name={detached.userName} size="sm" /> : '—'],
                    [tr('نوع'), t(PAY_DIRECTION_LABELS[detached.direction] ?? detached.direction)],
                    [tr('مبلغ'), <Amount>{`${formatIn(detached.amount, detached.currencyCode)} ${detached.currencyCode ?? ''}`.trim()}</Amount>],
                    [tr('حساب'), detached.accountName || '—'],
                    [tr('توضیحات'), detached.note || '—'],
                    ...(detached.ledgerDescription && detached.ledgerDescription !== detached.note
                      ? [[tr('شرحِ ردیفِ دفتر'), detached.ledgerDescription]]
                      : []),
                    [tr('ردیفِ دفتر'), detached.ledgerId ? <span className="num">#{detached.ledgerId}</span> : '—'],
                  ] as Array<[string, React.ReactNode]>).map(([label, value]) => (
                    <TableRow key={label}>
                      <TableCell className="w-32 ps-0 text-muted-foreground">{label}</TableCell>
                      <TableCell className="pe-0 break-words whitespace-normal">{value}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="grid gap-2">
                <p className="text-xs font-medium text-muted-foreground">{tr('رسیدها')}</p>
                {(detached.receipts ?? []).length === 0 ? (
                  <p className="text-muted-foreground">{tr('رسیدی پیوست نشده.')}</p>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    {(detached.receipts ?? []).map((rc, i) => (
                      <ReceiptThumb key={rc.id} receipt={rc} index={i + 1} size={64} onZoom={setZoom} />
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Lightbox src={zoom} onClose={() => setZoom(null)} />

      {/* ---- مودالِ هزینه ---- */}
      <Dialog open={expenseOpen} onOpenChange={setExpenseOpen}>
        <DialogContent data-tour="finance-expense-dialog" className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? tr('ویرایش هزینه') : tr('افزودن هزینه')}</DialogTitle>
            <DialogDescription>
              {tr("هزینهٔ «یک‌بار» پس از پرداخت بسته می‌شود؛ «دوره‌ای» سررسیدش جلو می‌رود.")}
            </DialogDescription>
          </DialogHeader>

          <form key={editing?.id ?? 'new'} action={expenseAction} className="grid gap-3">
            {editing && <input type="hidden" name="id" value={editing.id} />}

            <div className="grid gap-3 sm:grid-cols-3">
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor="e-title">{t("عنوان")}</FieldLabel>
                <Input id="e-title" name="title" defaultValue={editing?.title ?? ''} required />
              </Field>
              <Field>
                <FieldLabel htmlFor="e-amount">{t("مبلغ")}</FieldLabel>
                <Input id="e-amount" name="amount" inputMode="decimal" className="num" defaultValue={editing?.amount ?? ''} required />
              </Field>
            </div>

            <div data-tour="finance-expense-schedule" className="grid gap-3 sm:grid-cols-4">
              <Field>
                <FieldLabel htmlFor="e-cur">{t("ارز")}</FieldLabel>
                <NativeSelect id="e-cur" name="currencyId" containerClassName="w-full" defaultValue={editing?.currencyId ?? currencies.find((c) => c.isDefault)?.id ?? ''}>
                  {currencies.map((c) => <NativeSelectOption key={c.id} value={c.id}>{c.code}</NativeSelectOption>)}
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="e-kind">{t("نوع")}</FieldLabel>
                <NativeSelect id="e-kind" name="kind" containerClassName="w-full" defaultValue={editing?.kind ?? 'recurring'} onChange={(e) => setFormKind(e.target.value === 'once' ? 'once' : 'recurring')}>
                  <NativeSelectOption value="recurring">{t("دوره‌ای")}</NativeSelectOption>
                  <NativeSelectOption value="once">{t("یک‌بار")}</NativeSelectOption>
                </NativeSelect>
              </Field>
              {/*
                ۳.۱۵.۰ — «دوره» و «هر چند دوره» یک فیلد شدند: «هر [۱] [ماه]». پیش از این «هر چند دوره = ۱»
                کنارِ «ماهانه» گنگ بود (۳ یعنی هر سه ماه یک‌بار). برای «یک‌بار» پنهان است ولی مقدارش می‌رود.
              */}
              <Field className={cn('sm:col-span-2', formKind === 'once' && 'hidden')}>
                <FieldLabel htmlFor="e-count">{t("تکرار")}</FieldLabel>
                <div className="flex items-center gap-2">
                  <InputGroup className="w-28 shrink-0">
                    <InputGroupAddon><InputGroupText>{t('هر')}</InputGroupText></InputGroupAddon>
                    <InputGroupInput
                      id="e-count" name="intervalCount" type="number" min={1} step={1} dir="ltr"
                      className="num text-center" defaultValue={editing?.intervalCount ?? 1}
                    />
                  </InputGroup>
                  <NativeSelect id="e-unit" name="intervalUnit" containerClassName="w-full" aria-label={t('دوره')} defaultValue={editing?.intervalUnit ?? 'month'}>
                    {(Object.keys(PERIOD_NOUNS) as IntervalUnit[]).map((u) => (
                      <NativeSelectOption key={u} value={u}>{t(PERIOD_NOUNS[u])}</NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
              </Field>
            </div>

            <div data-tour="finance-expense-account" className="grid gap-3 sm:grid-cols-4">
              <Field>
                <FieldLabel htmlFor="e-start">{t("تاریخ شروع")}</FieldLabel>
                <DatePicker id="e-start" name="startDate" defaultValue={editing?.nextDueDate ?? today} required />
              </Field>
              <Field>
                <FieldLabel htmlFor="e-next">{t("سررسیدِ بعدی")}</FieldLabel>
                <DatePicker id="e-next" name="nextDueDate" defaultValue={editing?.nextDueDate ?? ''} />
              </Field>
              <Field>
                <FieldLabel htmlFor="e-account">{t("حسابِ پرداخت")}</FieldLabel>
                <SearchableSelect
                  id="e-account"
                  name="accountId"
                  containerClassName="w-full"
                  defaultValue={editing?.accountId ? String(editing.accountId) : ''}
                >
                  <NativeSelectOption value="">{t("— بدونِ حساب —")}</NativeSelectOption>
                  {accounts.map((a) => <NativeSelectOption key={a.id} value={a.id}>{a.name}</NativeSelectOption>)}
                </SearchableSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="e-vendor">{t("طرف‌حساب")}</FieldLabel>
                {/*
                  ۳.۱۵.۰ — یک انتخابگر، نه انتخابگر + کادرِ «یا طرف‌حسابِ تازه»: نامِ تازه را همین‌جا
                  بنویسید و «ساختن» را بزنید (پورتِ `find_or_create`؛ ساختن هنگامِ ذخیره است).
                */}
                <SearchableSelect
                  id="e-vendor" name="vendorId" containerClassName="w-full"
                  defaultValue={editing?.vendorId ? String(editing.vendorId) : ''}
                  createName="vendorName" searchPlaceholder={tr('جستجو یا نامِ طرف‌حسابِ تازه…')}
                >
                  <NativeSelectOption value="">{t("بدون طرف‌حساب")}</NativeSelectOption>
                  {/* ⚠️ غیرفعال پیشنهاد نمی‌شود، مگر همانی که این هزینه دارد — وگرنه ویرایش آن را پاک می‌کرد. */}
                  {vendors
                    .filter((v) => v.isActive !== false || v.id === editing?.vendorId)
                    .map((v) => <NativeSelectOption key={v.id} value={v.id}>{v.name}</NativeSelectOption>)}
                </SearchableSelect>
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="e-cat">{t("دسته")}</FieldLabel>
                <SearchableSelect id="e-cat" name="categoryTagId" containerClassName="w-full" defaultValue={editing?.categoryTagId ? String(editing.categoryTagId) : ''}>
                  <NativeSelectOption value="">{t("— بدونِ دسته —")}</NativeSelectOption>
                  {categories.map((c) => <NativeSelectOption key={c.id} value={c.id}>{c.name ?? ''}</NativeSelectOption>)}
                </SearchableSelect>
              </Field>
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor="e-note">{t("یادداشت")}</FieldLabel>
                <Input id="e-note" name="note" defaultValue={editing?.note ?? ''} />
              </Field>
            </div>
            {/* اشتراکِ یک عضو (۲.۴۹.۰): هر نوبتِ پرداخت سهمش را در «حسابِ اعضا» بدهکار می‌کند. */}
            <div data-tour="finance-expense-charge" className="grid gap-3 sm:grid-cols-3">
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor="e-charge">{t("به حسابِ عضو")}</FieldLabel>
                <SearchableSelect id="e-charge" name="chargeUserId" containerClassName="w-full" defaultValue={editing?.chargeUserId ? String(editing.chargeUserId) : ''}>
                  <NativeSelectOption value="">{t("— هزینهٔ خودِ شرکت —")}</NativeSelectOption>
                  {members.map((m) => <NativeSelectOption key={m.id} value={m.id}>{m.name}</NativeSelectOption>)}
                </SearchableSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="e-charge-pct">{t("سهمِ عضو (٪)")}</FieldLabel>
                <Input id="e-charge-pct" name="chargePct" inputMode="decimal" className="num" defaultValue={editing ? String(Number(editing.chargePct)) : '100'} />
              </Field>
              {/* ⚠️ توضیح بیرونِ ستون (۳.۱۵.۰): داخلِ ستونِ اول بود و دو کادر را هم‌تراز نمی‌گذاشت. */}
              <FieldDescription className="-mt-1 sm:col-span-3">{tr("هر بار «ثبت پرداخت» بزنید، سهمِ او به بدهی‌اش اضافه می‌شود.")}</FieldDescription>
            </div>
            {/* ⚠️ پیش از این ویرایش، طرف‌حساب و ارز را بی‌صدا پاک می‌کرد و دسته/یادداشت/فعال ذخیره نمی‌شدند. */}
            <label className="flex items-center gap-2 text-sm">
              <Checkbox name="isActive" defaultChecked={editing?.isActive ?? true} />
              {tr("فعال")}
            </label>
            {!editing && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox name="payNow" />
                {tr("نوبتِ اول همین حالا پرداخت شود")}
                <span className="text-xs text-muted-foreground">{tr("(با حساب، ردیفِ دفتر نوشته می‌شود)")}</span>
              </label>
            )}

            <p className="text-xs text-muted-foreground">
              {tr("بدونِ «حسابِ پرداخت» هزینه ثبت می‌شود ولی پرداختی در دفتر نوشته نمی‌شود.")}
            </p>

            {expenseState.error && (
              <Alert variant="destructive">
                <CircleAlert />
                <AlertDescription>
                  {tr(expenseState.error)}
                </AlertDescription>
              </Alert>
            )}

            <DialogFooter data-tour="finance-expense-submit">
              <Button type="button" variant="outline" onClick={() => setExpenseOpen(false)}>{t("انصراف")}</Button>
              <Submit label={t("ذخیره")} />
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/*
        ⚠️ کنارِ درخواست‌های پرداخت می‌ماند، نه کنارِ هزینه‌های شرکت — نسخهٔ
        قبلی هم هر دو را روی صفحهٔ «مالی اعضا» دارد، چون شمارهٔ حساب درست
        وقتی لازم می‌شود که کسی دارد به یک **عضو** پرداخت می‌کند. هزینهٔ
        دوره‌ای ربطی به آن ندارد.
      */}
      {section === 'members' && (
        <BankDirectory rows={directory.rows} showPhone={directory.showPhone} />
      )}
    </div>
  );
}
