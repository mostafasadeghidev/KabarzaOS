'use client';

import Link from 'next/link';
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
            <TableCell className="num text-muted-foreground" dir="ltr">{l.date ?? '—'}</TableCell>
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
          {view.rows.map((p) => (
            <TableRow key={p.projectId}>
              <TableCell>
                {canOpen
                  ? <Link href={`/projects/${p.projectId}?tab=finance`} className="hover:underline">{p.title}</Link>
                  : p.title}
                <Lines lines={linesOf(p.projectId)} showNote={false} />
              </TableCell>
              <TableNumericCell>{format(p.agreed)} {p.currencyCode ?? ''}</TableNumericCell>
              <TableNumericCell>{format(p.paid)} {p.currencyCode ?? ''}</TableNumericCell>
              <TableNumericCell className={Number(p.remaining) > 0.001 ? 'font-semibold text-amber-700 dark:text-amber-500' : 'font-semibold'}>
                {format(p.remaining)} {p.currencyCode ?? ''}
              </TableNumericCell>
              <TableCell>
                <Badge variant={p.status === 'paid' ? 'success' : p.status === 'unpaid' ? 'outline' : 'secondary'}>
                  {t(STATUS_LABEL[p.status] ?? p.status)}
                </Badge>
              </TableCell>
              <TableNumericCell>{hoursLabel(p.minutes)}</TableNumericCell>
            </TableRow>
          ))}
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
          {view.rows.map((p) => (
            <TableRow key={p.projectId}>
              <TableCell>
                {canOpen
                  ? <Link href={`/projects/${p.projectId}?tab=finance`} className="hover:underline">{p.title}</Link>
                  : p.title}
                {/* پورتِ نشانِ «شریک»: پروژهٔ مشترک که این کارفرما اصلی‌اش نیست — چیزی بدهکار نیست. */}
                {p.shared && (
                  <Hint label={t("پروژهٔ مشترک؛ صورت‌حساب به کارفرمای اصلی می‌رود.")}>
                    <Badge variant="outline" className="ms-1.5 text-[10px]">
                      {t("شریک")}
                    </Badge>
                  </Hint>
                )}
                <Lines lines={linesOf(p.projectId)} showNote />
              </TableCell>
              <TableCell><ProjectStatus name={p.statusName} group={p.statusGroup ?? null} color={p.statusColor ?? null} /></TableCell>
              <TableNumericCell>{format(p.price)} {p.currencyCode ?? ''}</TableNumericCell>
              <TableNumericCell>{format(p.expenses)} {p.currencyCode ?? ''}</TableNumericCell>
              <TableNumericCell>{format(p.paid)} {p.currencyCode ?? ''}</TableNumericCell>
              <TableNumericCell className={Number(p.remaining) > 0.001 ? 'font-semibold text-amber-700 dark:text-amber-500' : 'font-semibold'}>
                {format(p.remaining)} {p.currencyCode ?? ''}
              </TableNumericCell>
              <TableCell>
                <Badge variant={p.status === 'paid' ? 'success' : p.status === 'unpaid' ? 'outline' : 'secondary'}>
                  {t(STATUS_LABEL[p.status] ?? p.status)}
                </Badge>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <TablePager view={view} />
    </div>
  );
}
