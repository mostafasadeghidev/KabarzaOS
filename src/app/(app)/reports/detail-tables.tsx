'use client';

import { Fragment, useId, useState, type MouseEvent } from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { ProjectStatus } from '@/app/(app)/projects/project-status';
import { format, formatIn } from '@/domain/money/money';
import { hoursLabel } from '@/domain/reports/summary';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableNumericCell, TableRow,
} from '@/components/ui/table';
import { TablePager, TableSearch, useTableView } from '@/components/ui/table-search';
import { useT } from '@/i18n/client';
import { Hint } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { localizeProjectTag } from '@/domain/ledger/mirror';

/**
 * جدول‌های ریزِ عضو/کارفرما در گزارش‌ها — پورتِ `member-detail.php` /
 * `client-detail.php`: جستجوی نامِ پروژه، ردیفِ هر پروژه در ارزِ **خودش**،
 * ردیف‌های پرداخت/هزینه زیرِ همان پروژه با ارز و رسید.
 */

export const STATUS_LABEL: Record<string, string> = {
  unpaid: 'پرداخت‌نشده',
  partial: 'پرداختِ جزئی',
  paid: 'تسویه‌شده',
};

export interface PaymentLine {
  projectId: number;
  date: string | null;
  amount: string;
  currencyCode: string | null;
  /** معادل به ارزِ قرارداد، وقتی پرداخت به ارزِ دیگری بوده (تومان ← یورو). */
  settledAmount?: string | null;
  settledCode?: string | null;
  note: string;
  receiptIds: number[] | null;
}

function Lines({ lines, showNote }: { lines: PaymentLine[]; showNote: boolean }) {
  const t = useT();
  if (lines.length === 0) return null;
  // جدولِ مشترکِ بی‌قاب (زیرِ ردیفِ پروژه)، نه جدولِ خام — همان سرستون و فاصله‌ها، ریزتر.
  return (
    <Table frame={false} className="mt-1 text-xs">
      <TableHeader>
        <TableRow>
          <TableHead>{t("تاریخ")}</TableHead>
          <TableHead>{t("مبلغ")}</TableHead>
          {showNote && <TableHead>{t("شرح")}</TableHead>}
          <TableHead>{t("رسید")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {lines.map((l, i) => (
          <TableRow key={i}>
            <TableCell className="num whitespace-nowrap text-muted-foreground" dir="ltr">{l.date ?? '—'}</TableCell>
            {/*
              ۳.۱۴.۱ — مبلغِ واقعیِ پرداخت با ارزِ خودش و رقمِ اعشارِ همان ارز (تومان بی اعشار)، و اگر به
              ارزِ دیگری تسویه شده، معادلش کم‌رنگ زیرش — همان عددی که در جمعِ یوروییِ بالای صفحه است.
            */}
            <TableCell className="text-muted-foreground">
              {/* ⚠️ dir=ltr + nowrap: وگرنه روی گوشی «IRR» به خطِ بعد می‌رفت و «=» به تهِ سطرِ راست‌به‌چپ. */}
              <span dir="ltr" className="num block whitespace-nowrap text-end">{formatIn(l.amount, l.currencyCode)} {l.currencyCode ?? ''}</span>
              {l.settledAmount && l.settledCode && l.settledCode !== l.currencyCode && (
                <span dir="ltr" className="num block whitespace-nowrap text-end text-[11px] opacity-80">= {formatIn(l.settledAmount, l.settledCode)} {l.settledCode}</span>
              )}
            </TableCell>
            {showNote && <TableCell className="text-muted-foreground">{localizeProjectTag(l.note ?? '', t) || '—'}</TableCell>}
            <TableCell className="text-muted-foreground">
              {(l.receiptIds?.length ?? 0) > 0
                ? <a href={`/api/files/${l.receiptIds![0]}`} target="_blank" rel="noopener noreferrer" className="underline">{t("مشاهده")}</a>
                : '—'}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/**
 * ردیفِ بازشوندهٔ پروژه، مشترکِ جدولِ عضو و کارفرما.
 *
 * ۳.۳۱.۰ — ریزِ پرداختِ هر پروژه بسته است و با کلیک روی همان ردیف باز می‌شود. هر ردیف مستقل: باز شدنِ
 * یکی بقیه را نمی‌بندد، و با جستجو یا ورق زدن هم باز می‌ماند (کلید شناسهٔ پروژه است، نه جای ردیف).
 */
function useFoldRows(total: number) {
  const uid = useId();
  const [opened, setOpened] = useState<ReadonlySet<number>>(() => new Set());
  const toggle = (id: number) => setOpened((prev) => {
    const next = new Set(prev);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  return (id: number, count: number, index: number) => {
    const open = count > 0 && opened.has(id);
    return {
      open,
      count,
      detailId: `${uid}-${id}`,
      toggle: () => toggle(id),
      props: {
        'data-open': open || undefined,
        className: cn(count > 0 && 'cursor-pointer', (open || index === total - 1) && 'border-b-0'),
        onClick: count > 0 ? (e: MouseEvent<HTMLElement>) => {
          // پیوندِ پروژه و دکمه کارِ خودشان را می‌کنند؛ کسی هم که عددی را برای کپی انتخاب کرده، ردیف را باز نکند.
          if ((e.target as HTMLElement).closest('a, button') || window.getSelection()?.toString()) return;
          toggle(id);
        } : undefined,
      },
    };
  };
}

type FoldRow = ReturnType<ReturnType<typeof useFoldRows>>;

/** `label`: در عضو «پرداخت‌ها»؛ در کارفرما «هزینه‌ها»، چون ردیف‌های آنجا هزینه‌های پروژه‌اند نه دریافتی. */
function FoldButton({ row, title, label }: { row: FoldRow; title: string; label: string }) {
  if (row.count === 0) return null;
  return (
    <button
      type="button"
      aria-expanded={row.open}
      aria-controls={row.detailId}
      aria-label={`${label} (${row.count}) — ${title}`}
      onClick={row.toggle}
      className={cn(
        'inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-normal text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring',
        row.open && 'bg-accent text-foreground',
      )}
    >
      {label} <span className="num">{row.count}</span>
      <ChevronDown aria-hidden className={cn('size-3.5 transition-transform duration-200', row.open && 'rotate-180')} />
    </button>
  );
}

/** همیشه در DOM تا باز و بسته شدن نرم باشد؛ `inert` پیوندِ رسیدِ ردیفِ بسته را از Tab بیرون می‌برد. */
function FoldDetail({ row, colSpan, lines, showNote }: { row: FoldRow; colSpan: number; lines: PaymentLine[]; showNote: boolean }) {
  if (row.count === 0) return null;
  return (
    <TableRow id={row.detailId} data-detail data-open={row.open || undefined} inert={!row.open} className={cn(!row.open && 'border-b-0')}>
      <TableCell colSpan={colSpan} className="p-0">
        <div className={cn(
          'grid w-full transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none',
          row.open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
        )}>
          <div className="min-h-0 overflow-hidden">
            <div className={cn('px-3 pb-3 max-md:px-0 max-md:pb-0', showNote ? 'max-w-4xl' : 'max-w-2xl')}><Lines lines={lines} showNote={showNote} /></div>
          </div>
        </div>
      </TableCell>
    </TableRow>
  );
}

export interface MemberProjectRow {
  projectId: number;
  title: string;
  currencyCode: string | null;
  agreed: string;
  paid: string;
  remaining: string;
  status: string;
  minutes: number;
}

export function MemberProjectsTable({
  rows,
  lines,
  canOpen,
}: {
  rows: MemberProjectRow[];
  lines: PaymentLine[];
  canOpen: boolean;
}) {
  const t = useT();
  const view = useTableView(rows, (r) => r.title, 15);
  const fold = useFoldRows(view.rows.length);
  const linesOf = (id: number) => lines.filter((l) => l.projectId === id);
  return (
    <div data-tour="reports-member-projects" className="grid gap-2">
      <TableSearch view={view} placeholder={t("جستجوی نام پروژه…")} />
      <Table stack>
        <TableHeader>
          <TableRow>
            <TableHead>{t("پروژه")}</TableHead>
            <TableHead numeric>{t("توافق‌شده")}</TableHead>
            <TableHead numeric>{t("پرداخت‌شده")}</TableHead>
            <TableHead numeric>{t("مانده")}</TableHead>
            <TableHead>{t("وضعیت")}</TableHead>
            <TableHead numeric>{t("ساعت کاری")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {view.rows.map((p, i) => {
            const payments = linesOf(p.projectId);
            const row = fold(p.projectId, payments.length, i);
            return (
              <Fragment key={p.projectId}>
                <TableRow {...row.props}>
                  <TableCell>
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      {canOpen
                        ? <Link href={`/projects/${p.projectId}?tab=finance`} className="hover:underline">{p.title}</Link>
                        : p.title}
                      <FoldButton row={row} title={p.title} label={t("پرداخت‌ها")} />
                    </span>
                  </TableCell>
                  <TableNumericCell data-label={t("توافق‌شده")}>{format(p.agreed)} {p.currencyCode ?? ''}</TableNumericCell>
                  <TableNumericCell data-label={t("پرداخت‌شده")}>{format(p.paid)} {p.currencyCode ?? ''}</TableNumericCell>
                  <TableNumericCell data-label={t("مانده")} className={Number(p.remaining) > 0.001 ? 'font-semibold text-amber-700 dark:text-amber-500' : 'font-semibold'}>
                    {format(p.remaining)} {p.currencyCode ?? ''}
                  </TableNumericCell>
                  <TableCell data-label={t("وضعیت")}>
                    <Badge variant={p.status === 'paid' ? 'success' : p.status === 'unpaid' ? 'outline' : 'secondary'}>
                      {t(STATUS_LABEL[p.status] ?? p.status)}
                    </Badge>
                  </TableCell>
                  <TableNumericCell data-label={t("ساعت کاری")}>{hoursLabel(p.minutes)}</TableNumericCell>
                </TableRow>
                <FoldDetail row={row} colSpan={6} lines={payments} showNote={false} />
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
      <TablePager view={view} />
    </div>
  );
}

export interface ClientProjectRow {
  projectId: number;
  title: string;
  currencyCode: string | null;
  statusName: string | null;
  statusColor?: string | null;
  statusGroup?: string | null;
  price: string;
  expenses: string;
  paid: string;
  remaining: string;
  status: string;
  shared: boolean;
}

export function ClientProjectsTable({
  rows,
  lines,
  canOpen,
}: {
  rows: ClientProjectRow[];
  lines: PaymentLine[];
  canOpen: boolean;
}) {
  const t = useT();
  const view = useTableView(rows, (r) => r.title, 15);
  const fold = useFoldRows(view.rows.length);
  const linesOf = (id: number) => lines.filter((l) => l.projectId === id);
  return (
    <div data-tour="reports-client-projects" className="grid gap-2">
      <TableSearch view={view} placeholder={t("جستجوی نام پروژه…")} />
      <Table stack>
        <TableHeader>
          <TableRow>
            <TableHead>{t("پروژه")}</TableHead>
            <TableHead>{t("وضعیت")}</TableHead>
            <TableHead numeric>{t("قیمت")}</TableHead>
            <TableHead numeric>{t("هزینه‌های قابلِ صورت‌حساب")}</TableHead>
            <TableHead numeric>{t("دریافت‌شده")}</TableHead>
            <TableHead numeric>{t("مانده")}</TableHead>
            <TableHead>{t("تسویه")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {view.rows.map((p, i) => {
            const payments = linesOf(p.projectId);
            const row = fold(p.projectId, payments.length, i);
            return (
            <Fragment key={p.projectId}>
            <TableRow {...row.props}>
              <TableCell>
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                {canOpen
                  ? <Link href={`/projects/${p.projectId}?tab=finance`} className="hover:underline">{p.title}</Link>
                  : p.title}
                {/* پورتِ نشانِ «شریک»: پروژهٔ مشترک که این کارفرما اصلی‌اش نیست — چیزی بدهکار نیست. */}
                {p.shared && (
                  <Hint label={t("پروژهٔ مشترک؛ صورت‌حساب به کارفرمای اصلی می‌رود.")}>
                    <Badge variant="outline" className="text-[10px]">
                      {t("شریک")}
                    </Badge>
                  </Hint>
                )}
                <FoldButton row={row} title={p.title} label={t("هزینه‌ها")} />
                </span>
              </TableCell>
              <TableCell data-label={t("وضعیت")}><ProjectStatus name={p.statusName} group={p.statusGroup ?? null} color={p.statusColor ?? null} /></TableCell>
              <TableNumericCell data-label={t("قیمت")}>{format(p.price)} {p.currencyCode ?? ''}</TableNumericCell>
              <TableNumericCell data-label={t("هزینه‌های قابلِ صورت‌حساب")}>{format(p.expenses)} {p.currencyCode ?? ''}</TableNumericCell>
              <TableNumericCell data-label={t("دریافت‌شده")}>{format(p.paid)} {p.currencyCode ?? ''}</TableNumericCell>
              <TableNumericCell data-label={t("مانده")} className={Number(p.remaining) > 0.001 ? 'font-semibold text-amber-700 dark:text-amber-500' : 'font-semibold'}>
                {format(p.remaining)} {p.currencyCode ?? ''}
              </TableNumericCell>
              <TableCell data-label={t("تسویه")}>
                <Badge variant={p.status === 'paid' ? 'success' : p.status === 'unpaid' ? 'outline' : 'secondary'}>
                  {t(STATUS_LABEL[p.status] ?? p.status)}
                </Badge>
              </TableCell>
            </TableRow>
            <FoldDetail row={row} colSpan={7} lines={payments} showNote />
            </Fragment>
            );
          })}
        </TableBody>
      </Table>
      <TablePager view={view} />
    </div>
  );
}
