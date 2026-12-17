'use client';

import { shortName } from '@/lib/short-name';
import { rememberAccount } from './account-picker';
import { UserName } from '@/components/user-avatar';
import Link from 'next/link';
import { useActionState, useEffect, useState, useTransition } from 'react';
import { useFormStatus } from 'react-dom';
import { ArrowLeftRight, CircleAlert, Lock, Paperclip, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import {
  deleteEntryAction, saveEntryAction, transferAction, type FinanceState,
} from './_form/actions';
import { EntryForm } from './entry-form';
import { LedgerDetail, ReceiptThumb } from './ledger-detail';
import { Lightbox } from '@/components/lightbox';
import type { LedgerEvent } from '@/domain/ledger/timeline';
import type { DatedRate } from '@/domain/ledger/form-rules';
import { format, formatIn } from '@/domain/money/money';
import { humanSize, MAX_SIZE } from '@/domain/files/upload';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { Field, FieldLabel, FieldDescription } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Table, TableActionsCell, TableActionsHead, TableBody, TableCell, TableHead, TableHeader, TableDateCell, TableNumericCell, TableRow } from '@/components/ui/table';
import { useActionToast, useToast } from '@/components/ui/toast';
import { useT } from '@/i18n/client';
import { ltr } from '@/i18n/bidi';
import { LedgerFilter, type LedgerPaging } from './ledger-filter';
import { TableSearch, useTableView } from '@/components/ui/table-search';
import { useConfirm } from '@/components/ui/confirm';
import { NativeSelectOption } from '@/components/ui/native-select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { DatePicker } from '@/components/ui/date-picker';
import { StatCard } from '@/components/stat-card';
import { FileInput } from '@/components/ui/file-input';
import { Hint } from '@/components/ui/tooltip';
import { Amount } from '@/components/amount-privacy';
import { localizeProjectTag } from '@/domain/ledger/mirror';

/** یک حساب — همان شکلی که `listAccounts` برمی‌گرداند. */
export interface AccountOption {
  id: number;
  name: string;
  type: string;
  currencyId: number;
  currencyCode: string | null;
  openingBalance: string;
  officeId: number | null;
  officeName: string | null;
  isActive: boolean;
  note: string;
  sortOrder: number;
  scope: 'company' | 'private';
  /** ماندهٔ فعلی — اولیه + خالصِ دفتر. */
  balance: string;
  /** مشخصاتِ بانکی (۲.۱۸.۰) — خالی یعنی ثبت نشده. */
  bankName?: string;
  holderName?: string;
  accountNumber?: string;
  iban?: string;
  cardNumber?: string;
}

export interface EntryRow {
  id: number;
  entryDate: string;
  direction: string;
  description: string;
  amount: string;
  currencyId: number;
  amountAccount: string;
  amountEur: string;
  /** هزینهٔ انتقالِ به عهدهٔ عضو، درصد (۲.۲۵.۰). */
  transferFeePct?: string | null;
  payerLabel: string;
  payerName: string | null;
  receiverLabel: string;
  receiverName: string | null;
  payerUserId: number | null;
  receiverUserId: number | null;
  officeId: number | null;
  tagIds: number[];
  amountSettled: string | null;
  settledCurrencyId: number | null;
  billable: boolean;
  amountAccountOverride: string | null;
  projectId: number | null;
  projectTitle: string | null;
  receipts: ReceiptView[];
  /** آخرین ثبت/ویرایش‌کننده — پورتِ ستونِ «توسط» ِ نسخهٔ قبلی. */
  lastActor: string | null;
  /** لِگِ انتقال — نشانِ «انتقال» (پورتِ `is_transfer`). */
  isTransfer: boolean;
  /** «یک واریز برای چند پروژه» (۲.۲۷.۰) — نشانِ «۱ از ۳». */
  splitGroup?: string | null;
  splitCount?: number | null;
  splitIndex?: number | null;
  splitTotal?: string | null;
  /** خانهٔ «معادل یورو» به قاعدهٔ `eur_cell()`؛ null یعنی «—». */
  eurDisplay: string | null;
  /** تاریخچهٔ که/کِی — پورتِ `edit_log`؛ در مودالِ جزئیات نشان داده می‌شود. */
  timeline: LedgerEvent[];
}

/** رسیدِ پیوستِ ردیف — همیشه از مسیرِ گیت‌شده خوانده می‌شود، نه S3. */
export interface ReceiptView {
  id: number;
  originalName: string;
  mime: string;
  size: number;
  href: string;
  kind: string;
}

export interface FormOptions {
  accounts: AccountOption[];
  currencies: Array<{ id: number; code: string; isDefault: boolean }>;
  /** `dir` = both | in | out — تگ با جهت فیلتر می‌شود (R-FORM-04). */
  categories: Array<{ id: number; name: string; dir?: string; billable?: boolean }>;
  projects: Array<{ id: number; title: string; currencyId?: number | null }>;
  people: Array<{ id: number; name: string; email?: string }>;
  /** پروژه ← شناسهٔ اعضایش (R-FORM-02). */
  projectMemberIds: Record<number, number[]>;
  /** پروژه ← کارفرمایانش — باریک‌سازیِ پروژه به طرفِ حساب (پورتِ `projectUsers`). */
  projectClientIds?: Record<number, number[]>;
  /** «projectId:userId» ← ارزِ قرارداد (R-FORM-05). */
  memberCurrency: Record<string, number>;
  /** تاریخچهٔ نرخ‌ها — نرخِ روزِ پرداخت برای «از طلبِ … کم شود» (۲.۲۵.۰). */
  rates?: DatedRate[];
  defaultCurrencyId: number | null;
  /** فروشندگان — کاندیدای گیرندهٔ برداشت (پورتِ کاندیدای طرف‌حساب). */
  vendors?: Array<{ id: number; name: string; isActive?: boolean }>;
  /** «projectId:userId» ← کارکردهای پرداخت‌نشده (پورتِ `unitUnpaid`) — انتخابگرِ داخلِ فرم. */
  unitUnpaid?: Record<string, Array<{ id: number; amount: string; currencyId: number | null; text: string }>>;
}


/** برچسبِ حساب «دفتر · حساب (ارز)» — پورتِ `Accounts::label()`. */
const accountLabel = (a: AccountOption) =>
  `${a.officeName ? `${a.officeName} · ` : ''}${a.name} (${a.currencyCode ?? ''})`;

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  const tr = useT();
  return <Button type="submit" disabled={pending}>{pending ? <><Spinner />{tr('در حالِ ثبت…')}</> : label}</Button>;
}

/**
 * دفترکل — بازسازیِ:
 * انتخابِ حساب ← کارت‌های مانده ← جدولِ ردیف‌ها ← ثبت/ویرایش/حذف ← انتقال.
 *
 * ⚠️ نشانِ قفلِ دوره بالای صفحه دیده می‌شود تا کاربر پیش از پر کردنِ فرم
 * بداند کدام تاریخ‌ها بسته‌اند.
 */
export function LedgerView({
  accountId,
  accounts,
  entries,
  totals,
  currencyCode,
  lockDate,
  options,
  canManage,
  paging,
  periodScoped = false,
  accountProjectIds,
  onSelectAccount,
  isOwner = false,
}: {
  /** مالک — پیوندِ «مدیریتِ دوره» در بنرِ قفل (تبِ «دورهٔ مالی» ِ تنظیمات). */
  isOwner?: boolean;
  accountId: number;
  accounts: AccountOption[];
  entries: EntryRow[];
  totals: { in: string; out: string; balance: string; opening: string; carried: boolean };
  currencyCode: string | null;
  lockDate: string | null;
  options: FormOptions;
  canManage: boolean;
  paging: LedgerPaging;
  /** نمای دوره: ردیف‌های تا قفل پنهان و مانده‌شان منتقل شده. */
  periodScoped?: boolean;
  /** پروژه‌هایی که در این حساب ردیف دارند — فیلتر فقط این‌ها را پیشنهاد می‌کند (پورتِ `projects_in_account`). */
  accountProjectIds?: number[];
  onSelectAccount: (id: number) => void;
}) {
  const tr = useT();
  const confirm = useConfirm();
  const t = useT();
  // بازهٔ نمای دورهٔ بسته — از همان نشانیِ فیلتر (۲.۲۵.۰).
  const search = useSearchParams();
  const viewFrom = search.get('from') ?? '';
  const viewTo = search.get('to') ?? '';

  /**
   * جستجوی زندهٔ ردیف‌های صفحهٔ جاری.
   * ⚠️ مبلغ هم گشته می‌شود، چون نسخهٔ قبلی صریحاً «مبلغ، پروژه، توضیحات» نوشته:
   * حسابدار اغلب عددی را به یاد دارد، نه شرح را.
   */
  const entriesView = useTableView(
    entries,
    (e) => [
      e.description, e.projectTitle ?? '', e.payerName ?? '', e.payerLabel ?? '',
      e.receiverLabel ?? '', e.amount, e.amountAccount, e.entryDate,
    ].join(' '),
    30,
  );
  const [formOpen, setFormOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [editing, setEditing] = useState<EntryRow | null>(null);
  /** ردیفی که مودالِ جزئیاتش باز است (پورتِ `.kteam-ledger-open`). */
  const [detail, setDetail] = useState<EntryRow | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const [entryState, entryAction] = useActionState<FinanceState, FormData>(saveEntryAction, {});
  const { show } = useToast();
  const [transferState, transferFormAction] = useActionState<FinanceState, FormData>(transferAction, {});
  useActionToast(entryState, { success: 'ردیف ثبت شد.' });
  useActionToast(transferState, { success: 'انتقال ثبت شد.' });

  useEffect(() => { if (entryState.ok) { setFormOpen(false); setEditing(null); } }, [entryState]);
  useEffect(() => { if (transferState.ok) setTransferOpen(false); }, [transferState]);

  const keep = (name: string, fallback = '') => entryState.values?.[name] ?? fallback;
  const today = new Date().toISOString().slice(0, 10);

  /** حسابی که صفحه رویش ایستاده — برای نشان‌دادنش داخلِ مودال. */
  const currentAccount = accounts.find((a) => a.id === accountId) ?? null;
  const baseCode = options.currencies.find((c) => c.isDefault)?.code ?? 'EUR';
  // پورتِ `$show_eur`: ستونِ یورو فقط وقتی ارزِ حساب خودِ یورو نیست.
  const showEur = currencyCode !== baseCode;
  const tagName = new Map(options.categories.map((c) => [c.id, c.name]));
  // ردیفِ دورهٔ بسته دکمه ندارد — 🔒 (پورتِ `$r->locked`).
  const isLocked = (date: string) => lockDate !== null && date <= lockDate;
  const rowNumber = (i: number) => (paging.page - 1) * paging.perPage + i + 1;

  const cards: Array<{ label: string; value: string; strong?: boolean }> = [
    { label: 'ارز حساب', value: currencyCode ?? '—' },
    // در نمای دوره «مانده اولیه» ماندهٔ منتقل‌شده از دورهٔ بسته است (پورتِ `balance($since)`).
    { label: totals.carried ? 'مانده از سال قبل' : 'مانده اولیه', value: formatIn(totals.opening, currencyCode) },
    { label: 'مجموع واریز', value: formatIn(totals.in, currencyCode) },
    { label: 'مجموع برداشت', value: formatIn(totals.out, currencyCode) },
    { label: 'مانده', value: formatIn(totals.balance, currencyCode), strong: true },
  ];

  // آخرین حسابِ دیده‌شده — دفعهٔ بعد همین باز می‌شود، نه کارتِ انتخاب (۲.۴۵.۰).
  useEffect(() => { rememberAccount(accountId); }, [accountId]);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/*
          ⚠️ حسابِ فعلی بزرگ و جلوی چشم (۲.۴۵.۰) — پیش از این فقط متنِ داخلِ یک
          فهرستِ کشویی بود و ردیف در حسابی ثبت می‌شد که کاربر حواسش به آن نبود.
        */}
        <div data-tour="finance-ledger-account" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <div className="grid min-w-0">
            <span className="text-xs text-muted-foreground">{tr('حسابِ فعلی')}</span>
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate text-lg font-semibold">{currentAccount?.name ?? '—'}</span>
              {currencyCode && <Badge variant="outline" className="num">{currencyCode}</Badge>}
            </span>
          </div>
          {accounts.length > 1 && (
        <SearchableSelect
          size="sm"
          containerClassName="w-full sm:w-56"
          aria-label={tr('تغییرِ حساب')}
          value={accountId}
          onValueChange={(v) => onSelectAccount(Number(v))}
        >
          {accounts.map((a) => (
            <NativeSelectOption key={a.id} value={a.id}>{accountLabel(a)}</NativeSelectOption>
          ))}
        </SearchableSelect>
          )}
        </div>

        {canManage && (
          <div className="flex gap-2">
            <Button data-tour="finance-transfer-open" size="sm" variant="outline" onClick={() => setTransferOpen(true)}>
              <ArrowLeftRight className="size-4" />
              {tr("انتقال")}
            </Button>
            <Button data-tour="finance-entry-add" size="sm" onClick={() => { setEditing(null); setFormOpen(true); }}>
              <Plus className="size-4" />
              {tr("ثبت ردیف جدید")}
            </Button>
          </div>
        )}
      </div>

      <LedgerFilter
        accountId={accountId}
        options={{
          categories: options.categories,
          projects: accountProjectIds
            ? options.projects.filter((p) => accountProjectIds.includes(p.id))
            : options.projects,
        }}
        paging={paging}
      />

      {/*
        ⚠️ نوارِ «دورهٔ بسته» از اینجا به تبِ «دوره‌های بسته» رفت (۲.۲۵.۰): با بستنِ
        سالانه دوره‌ها روی هم جمع می‌شوند. جلوی اشتباه را حالا خودِ فرم می‌گیرد —
        تاریخ‌های قفل در انتخابگرِ تاریخِ ردیف غیرفعال‌اند. فقط وقتی ردیف‌های دورهٔ
        بسته عمداً باز شده‌اند (`all=1`) یک خطِ کوتاه می‌گوید چرا دکمه ندارند.
      */}
      {/*
        نمای دورهٔ بسته (۲.۲۵.۰) — از دکمهٔ «ردیف‌ها» ِ تبِ «دوره‌های بسته» (`all=1`).
        نوارِ روشن می‌گوید چه بازه‌ای دیده می‌شود و دو راهِ بیرون آمدن دارد؛ پیش از این
        معلوم نبود دفترکل فیلتر شده یا همهٔ ردیف‌ها را نشان می‌دهد.
      */}
      {lockDate && !periodScoped && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="size-4 text-primary" />
            {viewFrom || viewTo
              ? tr('دارید ردیف‌های {range} را می‌بینید — فقط‌خواندنی.', {
                  range: viewFrom
                    ? tr('{from} تا {to}', { from: ltr(viewFrom), to: ltr(viewTo || lockDate) })
                    : tr('تا {to}', { to: ltr(viewTo || lockDate) }),
                })
              : tr('ردیف‌های تا {date} در دورهٔ بسته‌اند و تغییر نمی‌کنند.', { date: ltr(lockDate) })}
          </span>
          <span className="ms-auto flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href="/finance?tab=closed">{tr('همهٔ دوره‌های بسته')}</Link>
            </Button>
            <Button asChild size="sm">
              <Link href={`/finance?account=${accountId}`}><X className="size-4" />{tr('بستنِ این نما')}</Link>
            </Button>
          </span>
        </div>
      )}

      {/* ⚠️ پنج ستون فقط وقتی جا هست — رقمِ پولی در ستونِ باریک از کارت بیرون می‌زد. */}
      <div data-tour="finance-ledger-cards" className="grid gap-4 @xl/main:grid-cols-3 @4xl/main:grid-cols-5">
        {cards.map((c) => (
          <StatCard
            key={c.label}
            label={t(c.label)}
            // «ارزِ حساب» مبلغ نیست — پوشاندنش فقط کارت را بی‌معنا می‌کرد.
            value={c.label === 'ارز حساب' ? c.value : <Amount>{c.value}</Amount>}
            emphasis={c.strong ? 'strong' : 'quiet'}
          />
        ))}
      </div>

      {/*
        ⚠️ این **کنارِ** فیلترِ سرور می‌نشیند و جایش را نمی‌گیرد: فیلترِ بالا
        دامنه را از دیتابیس باریک می‌کند، این داخلِ همان صفحه می‌گردد —
        دقیقاً همان تقسیمِ کارِ نسخهٔ قبلی ( کنارِ فرمِ GET).
      */}
      {entries.length > 0 && (
        <TableSearch view={entriesView} placeholder={tr('جستجوی زنده (مبلغ، پروژه، توضیحات…)')} />
      )}

      {entries.length === 0 ? (
        <EmptyState title={t("ردیفی ثبت نشده")} />
      ) : (
        <Table data-tour="finance-ledger-table" stack>
          <TableHeader>
            <TableRow>
              <TableHead numeric>#</TableHead>
              <TableHead>{t("تاریخ")}</TableHead>
              <TableHead>{t("تگ‌ها")}</TableHead>
              <TableHead>{t("توضیحات")}</TableHead>
              <TableHead numeric>{t("مبلغ")}</TableHead>
              <TableHead>{t("پرداخت‌کننده")}</TableHead>
              <TableHead>{t("دریافت‌کننده")}</TableHead>
              <TableHead>{t("بابت")}</TableHead>
              <TableHead>{t("توسط")}</TableHead>
              {showEur && <TableHead numeric>{t("معادل یورو")}</TableHead>}
              <TableHead>{t("رسید")}</TableHead>
              {canManage && <TableActionsHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {entriesView.rows.map((e, i) => (
              <TableRow key={e.id}>
                {/* # و تاریخ جزئیاتِ ردیف را باز می‌کنند (پورتِ کلیک روی #/تاریخ). */}
                <TableNumericCell className="text-muted-foreground">
                  <button data-tour="finance-entry-open" type="button" className="underline-offset-2 hover:underline" onClick={() => setDetail(e)}>
                    {rowNumber(i)}
                  </button>
                </TableNumericCell>
                <TableDateCell>
                  <button type="button" className="underline-offset-2 hover:underline" onClick={() => setDetail(e)}>
                    {e.entryDate}
                  </button>
                </TableDateCell>
                <TableCell>
                  <span className="flex flex-wrap gap-1">
                    {e.isTransfer && <Badge variant="secondary">{t("انتقال")}</Badge>}
                    {/* یک واریز برای چند پروژه (۲.۲۷.۰) — جایگاه در گروه و مبلغِ کلِ واریز. */}
                    {(e.splitCount ?? 0) > 1 && (
                      <Hint label={t('بخشی از یک واریزِ {total} برای {n} پروژه', { total: formatIn(e.splitTotal ?? '0', currencyCode), n: e.splitCount ?? 0 })}>
                        <Badge variant="secondary">{t('{i} از {n}', { i: e.splitIndex ?? 0, n: e.splitCount ?? 0 })}</Badge>
                      </Hint>
                    )}
                    {e.tagIds.map((id) => tagName.get(id)).filter((n): n is string => Boolean(n)).map((name) => (
                      <Badge key={name} variant="outline">{name}</Badge>
                    ))}
                  </span>
                </TableCell>
                <TableCell>{localizeProjectTag(e.description, t) || '—'}</TableCell>
                {/* پورتِ `amount_html`/`amount_color`: علامت و رنگ جهت را می‌گویند. */}
                <TableNumericCell className={e.direction === 'in' ? 'text-emerald-700 dark:text-emerald-500' : 'text-destructive'}>
                  <Amount>{e.direction === 'in' ? '+' : '−'}{formatIn(e.amountAccount, currencyCode)}</Amount>
                </TableNumericCell>
                {/* عضوِ سامانه با آواتار؛ طرف‌حسابِ بیرونی (برچسبِ آزاد) فقط نام. */}
                <TableCell>{e.payerName ? <UserName userId={e.payerUserId} name={e.payerName} /> : (e.payerLabel || '—')}</TableCell>
                <TableCell>{e.receiverName ? <UserName userId={e.receiverUserId} name={e.receiverName} /> : (e.receiverLabel || '—')}</TableCell>
                <TableCell>{e.projectTitle ? <Badge variant="secondary">{e.projectTitle}</Badge> : '—'}</TableCell>
                <TableCell className="text-muted-foreground">{e.lastActor ?? '—'}</TableCell>
                {showEur && (
                  <TableNumericCell className="text-muted-foreground">
                    {e.eurDisplay === null ? '—' : <Amount>{formatIn(e.eurDisplay, baseCode)}</Amount>}
                  </TableNumericCell>
                )}
                <TableCell>
                  {e.receipts.length === 0 ? '—' : (
                    <span className="flex flex-wrap gap-1">
                      {e.receipts.map((r, n) => (
                        <ReceiptThumb key={r.id} receipt={r} index={n + 1} size={28} onZoom={setZoom} />
                      ))}
                    </span>
                  )}
                </TableCell>
                {canManage && (
                  <TableActionsCell>
                    {isLocked(e.entryDate) ? (
                      <Hint label={t('دورهٔ قفل‌شده')}>
                        <span className="flex size-8 items-center justify-center text-muted-foreground" aria-label={t('دورهٔ قفل‌شده')}>
                          <Lock className="size-3.5" />
                        </span>
                      </Hint>
                    ) : (
                    <>
                      <IconButton
                        variant="ghost"
                        className="size-8"
                        label={t("ویرایش")}
                        onClick={() => { setEditing(e); setFormOpen(true); }}
                      >
                        <Pencil className="size-3.5" />
                      </IconButton>
                      <IconButton
                        variant="ghost"
                        className="size-8 text-muted-foreground hover:text-destructive"
                        label={t("حذفِ ردیف")}
                        disabled={pending}
                        onClick={async () => {
                          /**
                           * ردیفِ «یک واریز برای چند پروژه» (۲.۲۷.۰): اول کلِ گروه پیشنهاد
                           * می‌شود (واریزِ واقعی یکی بود)؛ «نه» یعنی فقط همین سهم.
                           */
                          let wholeSplit = false;
                          if ((e.splitCount ?? 0) > 1) {
                            wholeSplit = await confirm({
                              title: t('کلِ این واریزِ گروهی حذف شود؟'),
                              description: t('این ردیف یکی از {n} ردیفِ یک واریز است. «حذفِ کلِ گروه» همه را برمی‌دارد؛ برای حذفِ فقط همین سهم «انصراف» را بزنید.', { n: e.splitCount ?? 0 }),
                              confirmLabel: t('حذفِ کلِ گروه'),
                              destructive: true,
                            });
                            if (!wholeSplit && !(await confirm({ title: t('فقط همین سهم حذف شود؟') }))) return;
                          } else if (!(await confirm({ title: t('این ردیفِ دفتر حذف شود؟') }))) return;
                          startTransition(async () => {
                            const result = await deleteEntryAction(e.id, wholeSplit);
                            if (result.error) show(tr(result.error), 'error');
                            else if (wholeSplit) show(tr('کلِ واریزِ گروهی حذف شد ({n} ردیف).', { n: e.splitCount ?? 0 }), 'success');
                            else show(e.description ? tr('ردیفِ «{name}» از دفتر حذف شد.', { name: shortName(e.description) }) : tr('ردیفِ دفتر حذف شد.'), 'success');
                          });
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </IconButton>
                    </>
                    )}
                  </TableActionsCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {/* ---- جزئیاتِ ردیف ---- */}
      <LedgerDetail
        entry={detail}
        onClose={() => setDetail(null)}
        currencyCode={currencyCode}
        showEur={showEur}
        tagName={tagName}
        currencyCodeOf={(id) => options.currencies.find((c) => c.id === id)?.code ?? ''}
      />
      <Lightbox src={zoom} onClose={() => setZoom(null)} />

      {/* ---- فرمِ ردیف ---- */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent data-tour="finance-entry-dialog" className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              {editing ? tr('ویرایش ردیف در حسابِ') : tr('ثبت ردیف جدید در حسابِ')}
              {/*
                ⚠️ نامِ حساب داخلِ مودال: ردیف همیشه روی حسابی می‌نشیند که
                صفحه نشان می‌دهد، ولی مودال که باز می‌شود جدول پشتش می‌رود و
                کاربر دیگر نمی‌بیند برای کدام حساب دارد واریز می‌زند.
              */}
              {currentAccount && (
                <Badge className="text-sm">
                  {currentAccount.name}
                  {currentAccount.currencyCode ? ` · ${currentAccount.currencyCode}` : ''}
                </Badge>
              )}
            </DialogTitle>
            <DialogDescription>
              {tr("مبلغ در ارزِ دلخواه وارد می‌شود؛ معادلِ حساب و یورو خودکار محاسبه می‌شوند.")}
            </DialogDescription>
          </DialogHeader>

          <form key={editing?.id ?? 'new'} action={entryAction} className="grid gap-3">
            <EntryForm
              editing={editing}
              options={options}
              accountId={accountId}
              today={today}
              lockDate={lockDate}
              keep={keep}
              fieldErrors={entryState.fieldErrors}
              error={entryState.error ? tr(entryState.error) : undefined}
              onCancel={() => setFormOpen(false)}
            />
          </form>
        </DialogContent>
      </Dialog>

      {/* ---- انتقال ---- */}
      <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("انتقال بینِ حساب‌ها")}</DialogTitle>
            <DialogDescription>
              {tr("مبلغِ خروجی و مبلغِ واقعاً رسیده جدا وارد می‌شوند تا کارمزد طبیعی ثبت شود.")}
            </DialogDescription>
          </DialogHeader>

          <form action={transferFormAction} className="grid gap-3">
            <div data-tour="finance-transfer-fields" className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="t-from">{t("از حساب")}</FieldLabel>
                <SearchableSelect id="t-from" name="fromAccountId" containerClassName="w-full" defaultValue={accountId}>
                  {accounts.map((a) => (
                    <NativeSelectOption key={a.id} value={a.id}>{accountLabel(a)}</NativeSelectOption>
                  ))}
                </SearchableSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="t-to">{t("به حساب")}</FieldLabel>
                <SearchableSelect id="t-to" name="toAccountId" containerClassName="w-full" defaultValue={String(accounts.find((a) => a.id !== accountId)?.id ?? '')}>
                  <NativeSelectOption value="">{t("— انتخاب —")}</NativeSelectOption>
                  {accounts.map((a) => (
                    <NativeSelectOption key={a.id} value={a.id}>{accountLabel(a)}</NativeSelectOption>
                  ))}
                </SearchableSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="t-famount">{t("مبلغِ خروجی")}</FieldLabel>
                <Input id="t-famount" name="fromAmount" inputMode="decimal" className="num" required />
              </Field>
              <Field>
                <FieldLabel htmlFor="t-tamount">{t("مبلغِ رسیده")}</FieldLabel>
                <Input id="t-tamount" name="toAmount" inputMode="decimal" className="num" required />
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="t-date">{t("تاریخ")}</FieldLabel>
                <DatePicker id="t-date" name="entryDate" defaultValue={today} required />
              </Field>
              <Field>
                <FieldLabel htmlFor="t-desc">{t("توضیحات")}</FieldLabel>
                <Input id="t-desc" name="description" placeholder={tr("مثلاً: شارژِ حسابِ دلاری")} />
              </Field>
            </div>

            {/* رسیدِ انتقال (یک فایل) — روی هر دو لِگ می‌نشیند (پورتِ فیلدِ رسیدِ فرمِ انتقال). */}
            <Field data-tour="finance-transfer-receipt">
              <FieldLabel htmlFor="t-receipt" className="flex items-center gap-1.5">
                <Paperclip className="size-3.5" />
                {t("رسید")}
              </FieldLabel>
              <FileInput id="t-receipt" name="receipt" accept="image/*,application/pdf" />
              <FieldDescription>
                {tr('روی هر دو لِگِ انتقال می‌نشیند — تصویر یا PDF تا {size}.', { size: humanSize(MAX_SIZE.receipt, tr) })}
              </FieldDescription>
            </Field>

            {transferState.error && (
              <Alert variant="destructive">
                <CircleAlert />
                <AlertDescription>
                  {tr(transferState.error)}
                </AlertDescription>
              </Alert>
            )}

            <DialogFooter data-tour="finance-transfer-submit">
              <Button type="button" variant="outline" onClick={() => setTransferOpen(false)}>{t("انصراف")}</Button>
              <SubmitButton label={t("ثبتِ انتقال")} />
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
