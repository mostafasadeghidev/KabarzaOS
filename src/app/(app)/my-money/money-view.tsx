'use client';

import Link from 'next/link';
import { ArrowLeft, ChevronDown, ChevronLeft, Paperclip } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import type { MyClientProject, MyMemberProject, MyPaymentLine } from '@/server/finance/my-money';
import type { MyAccount } from '@/server/finance/member-accounts';
import type { MySalary } from '@/server/finance/salaries';
import { Adjustments } from '@/app/(app)/finance/salaries-view';
import { debtSign, MEMBER_ACCOUNT_LABELS } from '@/domain/team-money/member-account';
import { format } from '@/domain/money/money';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableDateCell, TableNumericCell, TableRow,
} from '@/components/ui/table';
import { useT, useTimeZone } from '@/i18n/client';
import { formatDate } from '@/i18n/datetime';
import { Section } from '@/components/page-shell';
import { Button } from '@/components/ui/button';
import { Amount } from '@/components/amount-privacy';
import { PaidAmount } from '@/components/paid-amount';
import { localizeProjectTag } from '@/domain/ledger/mirror';

/** برچسبِ وضعیتِ پرداخت — همان سه حالتِ `Payments::status_label`. */
const STATUS_LABEL: Record<string, string> = {
  unpaid: 'پرداخت‌نشده',
  partial: 'پرداختِ جزئی',
  paid: 'تسویه‌شده',
};

const REQUEST_LABEL: Record<string, string> = {
  pending: 'در انتظار',
  approved: 'تأییدشده',
  rejected: 'ردشده',
  paid: 'پرداخت‌شده',
};

/** وضعیتِ تسویه — همان نشان‌های معناییِ ملایم (DESIGN.md §۲)، نه قابِ رنگیِ دستی. */
function StatusChip({ status }: { status: string }) {
  const t = useT();
  const variant = status === 'paid' ? 'success' : status === 'partial' ? 'warning' : 'outline';
  return <Badge variant={variant}>{t(STATUS_LABEL[status] ?? status)}</Badge>;
}

function money(value: string, code: string | null) {
  return <Amount>{`${format(value)}${code ? ` ${code}` : ''}`}</Amount>;
}

/** جدولِ ردیف‌های پرداخت — تاریخ، مبلغ، معادلِ محاسبه‌شده، توضیح، رسید. */
function PaymentLines({
  lines, currencyCode, showCounted = true, frame = true,
}: {
  lines: MyPaymentLine[];
  currencyCode: string | null;
  showCounted?: boolean;
  /** داخلِ جعبهٔ بازشوندهٔ ردیف بی‌قاب — جعبه خودش قاب است. */
  frame?: boolean;
}) {
  const t = useT();
  if (lines.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('ردیفی ثبت نشده.')}</p>;
  }
  return (
    <Table frame={frame}>
      <TableHeader>
        <TableRow>
          <TableHead>{t('تاریخ')}</TableHead>
          <TableHead numeric>{t('مبلغ')}</TableHead>
          {showCounted && <TableHead numeric>{t('معادل (محاسبه)')}</TableHead>}
          <TableHead>{t('توضیحات')}</TableHead>
          <TableHead>{t('رسید')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {lines.map((l) => (
          <TableRow key={l.id}>
            <TableDateCell>{l.paidAt}</TableDateCell>
            <TableNumericCell>
              <PaidAmount amount={l.amount} currencyCode={l.currencyCode} original={l.original} />
              {l.feePct !== null && (
                <div dir="auto" className="text-xs text-muted-foreground">{t('کارمزدِ انتقال {pct}٪', { pct: l.feePct })}</div>
              )}
            </TableNumericCell>
            {showCounted && (
              <TableNumericCell className="text-muted-foreground">
                {l.counted ? money(l.counted, currencyCode) : '—'}
              </TableNumericCell>
            )}
            <TableCell>{localizeProjectTag(l.note ?? '', t) || '—'}</TableCell>
            <TableCell>
              {l.receiptId ? (
                <a
                  href={`/api/files/${l.receiptId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                >
                  <Paperclip className="size-3" />
                  {t('مشاهده')}
                </a>
              ) : '—'}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/**
 * یک پروژه به‌صورتِ ردیفِ بازشو — پورتِ `finance_row()`: خلاصه در سرِ ردیف،
 * جزئیات پس از باز کردن. کاربر معمولاً فقط ماندهٔ کل را می‌خواهد، نه ریز
 * تراکنش‌ها.
 */
function Row({
  title, href, chips, status, children, linkLabel = 'پروژه',
}: {
  title: string;
  href: string;
  /** متنِ پیوند — برای عضو «درخواست پرداخت» که مستقیم به تبِ مالیِ پروژه می‌رود. */
  linkLabel?: string;
  chips: Array<{ label: string; value: React.ReactNode; strong?: boolean }>;
  status: string;
  children: React.ReactNode;
}) {
  const t = useT();
  // ⚠️ Collapsible ِ shadcn، نه دکمهٔ دست‌سازِ `aria-expanded`: همان رفتار، و
  // aria-controls و حالتِ باز/بسته را خودش درست می‌گذارد.
  return (
    <Collapsible className="group/row rounded-lg border bg-card">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3">
        <CollapsibleTrigger data-tour="money-row-toggle" className="flex items-center gap-1.5 rounded-sm text-sm font-medium outline-none hover:text-primary focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <ChevronDown className="hidden size-4 group-data-[state=open]/row:block" />
          <ChevronLeft className="size-4 ltr:rotate-180 group-data-[state=open]/row:hidden" />
          {title}
        </CollapsibleTrigger>
        <StatusChip status={status} />
        <div className="ms-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-xs" data-tour="money-row-chips">
          {chips.map((c) => (
            <span key={c.label} className="text-muted-foreground">
              {t(c.label)}:{' '}
              <b className={`num ${c.strong ? 'text-sm text-foreground' : ''}`}>{c.value}</b>
            </span>
          ))}
          <Button variant="outline" size="sm" asChild>
            <Link href={href} data-tour="money-row-link">
              {t(linkLabel)}
              <ArrowLeft className="size-3.5 ltr:rotate-180" aria-hidden />
            </Link>
          </Button>
        </div>
      </div>
      <CollapsibleContent className="grid gap-3 border-t bg-muted/30 p-3" data-tour="money-row-details">{children}</CollapsibleContent>
    </Collapsible>
  );
}

export function MyMoneyView({
  memberProjects, clientProjects, noProjectPayouts, noProjectIncoming, isMember, isClient, bankHref, account = null, salary = null,
}: {
  /** حقوقِ ماهانه (۲.۵۰.۰) — دوره‌ها و پرداخت‌ها؛ null یعنی حقوقی ندارد. */
  salary?: MySalary | null;
  /** حسابِ عضو با شرکت (۲.۴۹.۰) — قرض، هدیه، هزینه و تسویه‌ها؛ null یعنی ردیفی ندارد. */
  account?: MyAccount | null;
  memberProjects: MyMemberProject[];
  clientProjects: MyClientProject[];
  noProjectPayouts: MyPaymentLine[];
  noProjectIncoming: MyPaymentLine[];
  isMember: boolean;
  isClient: boolean;
  bankHref: string;
}) {
  const t = useT();
  const tr = useT();
  const tz = useTimeZone();

  if (!isMember && !isClient) {
    return <EmptyState title={t('اطلاعات مالی‌ای برای نمایش نیست')} />;
  }

  return (
    <div className="grid gap-4 md:gap-6">
      {isClient && (
        <Section title={t('صورت‌حسابِ پروژه‌های شما (کارفرما)')}>
          {clientProjects.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('پروژه‌ای ندارید')}</p>
          ) : (
            <div className="grid gap-2" data-tour="money-client-list">
              {clientProjects.map((p) => (
                <Row
                  key={p.projectId}
                  title={p.title}
                  href={`/projects/${p.projectId}`}
                  status={p.status}
                  chips={[
                    { label: 'قیمت', value: money(p.price, p.currencyCode) },
                    { label: 'هزینه‌های قابلِ صورت‌حساب', value: money(p.billableExpenses, p.currencyCode) },
                    { label: 'جمعِ بدهی', value: money(p.totalDue, p.currencyCode) },
                    { label: 'پرداختی', value: money(p.paid, p.currencyCode) },
                    { label: 'مانده', value: money(p.remaining, p.currencyCode), strong: true },
                  ]}
                >
                  <div>
                    <h4 className="mb-1 text-xs font-semibold text-muted-foreground">{t('پرداخت‌های شما')}</h4>
                    <PaymentLines lines={p.payments} currencyCode={p.currencyCode} frame={false} />
                  </div>
                  {/* جدولِ جدا، نه ستونِ «نوع» — پورتِ «هزینه‌های انجام‌شده برای این پروژه». */}
                  {p.expenses.length > 0 && (
                    <div>
                      <h4 className="mb-1 text-xs font-semibold text-muted-foreground">{t('هزینه‌های انجام‌شده برای این پروژه')}</h4>
                      <PaymentLines lines={p.expenses} currencyCode={p.currencyCode} frame={false} />
                    </div>
                  )}
                </Row>
              ))}
            </div>
          )}
        </Section>
      )}

      {isClient && noProjectIncoming.length > 0 && (
        <Section title={t('پرداخت‌های بدون پروژه')}>
          <PaymentLines lines={noProjectIncoming} currencyCode={null} showCounted={false} />
        </Section>
      )}

      {isMember && (
        <Section
          title={t('دریافتی‌های شما (عضوِ تیم)')}
          description={tr('برای پروژه‌هایی که هنوز کامل پرداخت نشده‌اند می‌توانید از صفحهٔ پروژه درخواستِ پرداخت ثبت کنید (حداکثر تا ماندهٔ خودتان).')}
          actions={(
            // ⚠️ دکمه، نه پیوندِ متنی (۲.۳.۱) — همان شکلِ دکمه‌های دیگرِ برنامه.
            <Button variant="outline" size="sm" asChild>
              <Link href={bankHref} data-tour="money-bank-link">
                {t('اطلاعاتِ حسابِ بانکی')}
                <ArrowLeft className="size-3.5 ltr:rotate-180" aria-hidden />
              </Link>
            </Button>
          )}
        >
          {memberProjects.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('پروژه‌ای ندارید')}</p>
          ) : (
            <div className="grid gap-2" data-tour="money-member-list">
              {memberProjects.map((p) => (
                <Row
                  key={p.projectId}
                  title={p.title}
                  href={`/projects/${p.projectId}?tab=finance`}
                  linkLabel="درخواست پرداخت"
                  status={p.isUnitBased ? (Number(p.unitUnpaid) > 0 ? 'partial' : 'paid') : p.status}
                  chips={p.isUnitBased
                    ? [
                      { label: 'پرداختی', value: money(p.unitPaid, p.currencyCode) },
                      { label: 'پرداخت‌نشده', value: money(p.unitUnpaid, p.currencyCode), strong: true },
                    ]
                    : [
                      { label: 'مبلغِ قرارداد', value: money(p.agreed, p.currencyCode) },
                      { label: 'پرداختی', value: money(p.paid, p.currencyCode) },
                      { label: 'مانده', value: money(p.remaining, p.currencyCode), strong: true },
                    ]}
                >
                  {p.isUnitBased && (
                    <div>
                      <h4 className="mb-1 text-xs font-semibold text-muted-foreground">{t('کارکردِ تعدادی')}</h4>
                      {p.units.length === 0 ? (
                        <p className="text-sm text-muted-foreground">{t('هنوز ردیفی ثبت نشده.')}</p>
                      ) : (
                        <Table frame={false}>
                          <TableHeader>
                            <TableRow>
                              <TableHead>{t('تاریخ')}</TableHead>
                              <TableHead numeric>{t('تعداد')}</TableHead>
                              <TableHead numeric>{t('مبلغ')}</TableHead>
                              <TableHead>{t('وضعیت')}</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {p.units.map((u) => (
                              <TableRow key={u.id}>
                                <TableDateCell>{u.entryDate}</TableDateCell>
                                <TableNumericCell>{u.quantity}</TableNumericCell>
                                <TableNumericCell>{money(u.amount, p.currencyCode)}</TableNumericCell>
                                <TableCell>
                                  {u.isPaid ? (
                                    <Badge variant="success">{t('پرداخت‌شده')}</Badge>
                                  ) : (
                                    <Badge variant="outline">{t('پرداخت‌نشده')}</Badge>
                                  )}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      )}
                    </div>
                  )}

                  <div>
                    <h4 className="mb-1 text-xs font-semibold text-muted-foreground">{t('پرداختی‌های شما')}</h4>
                    <PaymentLines lines={p.payouts} currencyCode={p.currencyCode} frame={false} />
                  </div>

                  {p.requests.length > 0 && (
                    <div>
                      <h4 className="mb-1 text-xs font-semibold text-muted-foreground">{t('درخواست‌های پرداخت')}</h4>
                      <ul className="grid gap-1 text-xs">
                        {p.requests.map((r) => (
                          <li key={r.id} className="flex flex-wrap items-center gap-2">
                            <b className="num">{money(r.amount, r.currencyCode)}</b>
                            <span className="num text-muted-foreground">{formatDate(r.createdAt, tz)}</span>
                            <Badge variant="outline">{t(REQUEST_LABEL[r.status] ?? r.status)}</Badge>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </Row>
              ))}
            </div>
          )}
        </Section>
      )}

      {isMember && salary && (
        <div id="salary" className="scroll-mt-20" data-tour="money-salary">
          <Section
            title={t('حقوقِ ماهانه')}
            description={t('حقوقِ کارهای ثابتِ آژانس — جدا از دستمزدِ پروژه‌ها.')}
          >
            <div className="mb-3 flex flex-wrap gap-2 text-sm">
              {salary.current
                ? <Badge variant="success">{t('حقوقِ فعلی')}: {money(salary.current.amount, salary.current.currencyCode)} · {t('روزِ {day}', { day: String(salary.current.payDay) })}</Badge>
                : <Badge variant="outline">{t('این ماه حقوقی ندارید.')}</Badge>}
              {salary.periods.map((p) => (
                <Badge key={p.id} variant="secondary">
                  <span className="num" dir="ltr">{p.startMonth.slice(0, 7)}</span>
                  {' → '}
                  {p.endMonth ? <span className="num" dir="ltr">{p.endMonth.slice(0, 7)}</span> : t('ادامه دارد')}
                  {' · '}{money(p.amount, p.currencyCode)}
                </Badge>
              ))}
            </div>
            {salary.payments.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('هنوز پرداختی ثبت نشده.')}</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('ماه')}</TableHead>
                    <TableHead numeric>{t('حقوق')}</TableHead>
                    <TableHead>{t('پاداش / کسر')}</TableHead>
                    <TableHead numeric>{t('خالص')}</TableHead>
                    <TableHead>{t('تاریخِ پرداخت')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {salary.payments.map((x) => (
                    <TableRow key={x.id}>
                      <TableCell><span className="num" dir="ltr">{x.month.slice(0, 7)}</span></TableCell>
                      <TableNumericCell>{money(x.baseAmount, x.currencyCode)}</TableNumericCell>
                      <TableCell className="text-xs"><Adjustments row={x} /></TableCell>
                      <TableNumericCell>{money(x.netAmount, x.currencyCode)}</TableNumericCell>
                      <TableDateCell>{x.paidAt}</TableDateCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Section>
        </div>
      )}

      {isMember && account && (
        <div id="account" className="scroll-mt-20" data-tour="money-account">
          <Section
            title={t('حسابِ شما با شرکت')}
            description={account.balances.length === 0 ? t('بدهیِ بازی ندارید.') : undefined}
          >
            <div className="mb-3 flex flex-wrap gap-2 text-sm">
              {account.balances.map((b) => (
                <Badge key={b.currencyId} variant="warning">{t('بدهی')}: {money(b.amount, b.currencyCode)}</Badge>
              ))}
              {account.gifts.map((g) => (
                <Badge key={g.currencyId} variant="secondary">{t('هدیه و بخشیده')}: {money(g.amount, g.currencyCode)}</Badge>
              ))}
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('تاریخ')}</TableHead>
                  <TableHead>{t('نوع')}</TableHead>
                  <TableHead numeric>{t('مبلغ')}</TableHead>
                  <TableHead>{t('توضیحات')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {account.lines.map((l) => (
                  <TableRow key={l.id}>
                    <TableDateCell>{l.entryDate}</TableDateCell>
                    <TableCell>{t(MEMBER_ACCOUNT_LABELS[l.kind])}</TableCell>
                    <TableNumericCell>
                      {debtSign(l.kind) === -1 ? '−' : debtSign(l.kind) === 1 ? '+' : ''}
                      {money(l.amount, l.currencyCode)}
                    </TableNumericCell>
                    <TableCell>
                      <span dir="auto">{[l.recurringTitle, l.projectTitle, l.note && localizeProjectTag(l.note, t)].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' — ') || '—'}</span>
                      {l.dueDate && <>{' '}<span className="ms-1 text-xs text-muted-foreground">{t('موعد: {date}', { date: l.dueDate })}</span></>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>
        </div>
      )}

      {isMember && noProjectPayouts.length > 0 && (
        <Section title={t('دریافتی‌های بدون پروژه')}>
          <PaymentLines lines={noProjectPayouts} currencyCode={null} showCounted={false} />
        </Section>
      )}
    </div>
  );
}
