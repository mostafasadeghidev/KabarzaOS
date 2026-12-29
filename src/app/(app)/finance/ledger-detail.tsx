'use client';

import { UserName } from '@/components/user-avatar';
import { useState } from 'react';
import { FileText, Paperclip } from 'lucide-react';
import type { EntryRow, ReceiptView } from './ledger-view';
import { grossFromNet } from '@/domain/ledger/form-rules';
import { feeBearer, netAfterFee } from '@/domain/ledger/transfer-fee';
import { format, formatIn } from '@/domain/money/money';
import { humanSize } from '@/domain/files/upload';
import { Badge } from '@/components/ui/badge';
import {
  Attachment, AttachmentContent, AttachmentDescription, AttachmentMedia, AttachmentTitle,
  AttachmentTrigger,
} from '@/components/ui/attachment';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Lightbox } from '@/components/lightbox';
import { Hint } from '@/components/ui/tooltip';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { formatDateTime } from '@/i18n/datetime';
import { useT, useTimeZone } from '@/i18n/client';
import { Amount } from '@/components/amount-privacy';

/**
 * بندانگشتیِ رسید — تصویر با بزرگ‌نمایی، فایلِ دیگر با پیوندِ تبِ جدید
 * (پورتِ `receipt_thumb_ro()`). همیشه از مسیرِ گیت‌شده، نه S3 (R-FILE-01).
 */
export function ReceiptThumb({
  receipt,
  index,
  size = 40,
  onZoom,
}: {
  receipt: ReceiptView;
  index: number;
  size?: number;
  onZoom: (src: string) => void;
}) {
  const name = receipt.originalName || `#${index}`;
  if (receipt.kind === 'image') {
    return (
      <Hint label={name}>
        <button
          type="button"
          onClick={() => onZoom(receipt.href)}
          aria-label={name}
          className="shrink-0 overflow-hidden rounded-md border"
          style={{ width: size, height: size }}
        >
          {/* نسخهٔ کوچک — اصلِ چندمگابایتی فقط در بزرگ‌نمایی می‌آید (R-FILE-16). */}
          <img src={`${receipt.href}?thumb`} alt="" loading="lazy" className="size-full object-cover" />
        </button>
      </Hint>
    );
  }
  return (
    <Hint label={name}>
      <a
        href={receipt.href} target="_blank" rel="noopener noreferrer" aria-label={name}
        className="inline-flex items-center gap-0.5 text-muted-foreground hover:text-foreground"
      >
        <Paperclip className="size-3" /><span className="num text-xs">{index}</span>
      </a>
    </Hint>
  );
}

/**
 * جزئیاتِ ردیفِ دفتر — پورتِ مودالِ `row_detail_html()`: همهٔ فیلدها،
 * رسیدها با بندانگشتی و بزرگ‌نمایی، و تاریخچهٔ که/کِی.
 */
export function LedgerDetail({
  entry,
  onClose,
  currencyCode,
  showEur,
  tagName,
  currencyCodeOf,
}: {
  entry: EntryRow | null;
  onClose: () => void;
  currencyCode: string | null;
  showEur: boolean;
  tagName: Map<number, string>;
  currencyCodeOf: (id: number) => string;
}) {
  const t = useT();
  const tz = useTimeZone();
  const [zoom, setZoom] = useState<string | null>(null);

  const rows: Array<[string, React.ReactNode]> = [];
  if (entry) {
    const tags = entry.tagIds.map((id) => tagName.get(id)).filter((n): n is string => Boolean(n));
    rows.push([t('تاریخ'), entry.entryDate]);
    rows.push([t('جهت'), entry.direction === 'out' ? t('برداشت / هزینه') : t('واریز / درآمد')]);
    rows.push([t('مبلغ'), <Amount>{`${entry.direction === 'out' ? '−' : '+'}${formatIn(entry.amountAccount, currencyCode)} ${currencyCode ?? ''}`.trim()}</Amount>]);
    if (showEur) rows.push([t('معادل یورو'), entry.eurDisplay === null ? '—' : <Amount>{format(entry.eurDisplay)}</Amount>]);
    if (entry.amountSettled) {
      const code = entry.settledCurrencyId ? currencyCodeOf(entry.settledCurrencyId) : '';
      rows.push([t('معادلِ تسویه'), <Amount>{`${formatIn(entry.amountSettled, code)} ${code}`.trim()}</Amount>]);
      // هزینهٔ انتقالِ به عهدهٔ عضو (۲.۲۵.۰): درصد و سهمش از همان عددِ کسرشده.
      const pct = Number(entry.transferFeePct ?? 0);
      if (pct > 0) {
        const byCompany = feeBearer(entry.transferFeeBy) === 'company';
        const gross = byCompany ? grossFromNet(Number(entry.amountSettled), pct) ?? 0 : Number(entry.amountSettled);
        const feeAmount = (gross * pct / 100).toFixed(2);
        rows.push([byCompany ? t('هزینهٔ انتقال (به عهدهٔ شرکت)') : t('هزینهٔ انتقال (به عهدهٔ عضو)'), <>{pct}% · <Amount>{`${formatIn(feeAmount, code)} ${code}`.trim()}</Amount></>]);
      }
    }
    // هزینهٔ انتقالِ بینِ حساب‌ها (۳.۳۳.۰): سهمِ هزینه و آنچه راهیِ مقصد شد، به ارزِ مبدأ.
    const transferPct = entry.isTransfer ? Number(entry.transferFeePct ?? 0) : 0;
    if (transferPct > 0) {
      const amount = Number(entry.amountAccount);
      const net = netAfterFee(amount, transferPct) ?? 0;
      const money = (n: number) => <Amount>{`${formatIn(n.toFixed(2), currencyCode)} ${currencyCode ?? ''}`.trim()}</Amount>;
      rows.push([t('هزینهٔ انتقال'), <>{transferPct}% · {money(amount - net)}</>]);
      rows.push([t('پس از کسرِ هزینه'), money(net)]);
    }
    // عضوِ سامانه با آواتار؛ طرف‌حسابِ بیرونی (برچسبِ آزاد) فقط نام.
    rows.push([t('پرداخت‌کننده'), entry.payerName
      ? <UserName userId={entry.payerUserId} name={entry.payerName} size="sm" />
      : (entry.payerLabel || '—')]);
    rows.push([t('دریافت‌کننده'), entry.receiverName
      ? <UserName userId={entry.receiverUserId} name={entry.receiverName} size="sm" />
      : (entry.receiverLabel || '—')]);
    rows.push([t('بابت'), entry.projectTitle ?? '—']);
    rows.push([t('تگ‌ها'), tags.length > 0 ? tags.join(t('، ')) : '—']);
    rows.push([t('توضیحات'), entry.description || '—']);
  }

  return (
    <>
      <Dialog open={entry !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
        <DialogContent data-tour="finance-entry-detail" dismissable className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              {t('جزئیات ردیف')}
              {entry?.isTransfer && <Badge variant="secondary" className="font-normal">{t('انتقال')}</Badge>}
            </DialogTitle>
            <DialogDescription className="num">#{entry?.id ?? ''}</DialogDescription>
          </DialogHeader>

          {entry && (
            <div className="grid gap-4 text-sm">
              {/* جدولِ مشترک (بی‌قاب، داخلِ دیالوگ)، نه جدولِ خام — همان خط‌ها و فاصله‌ها. */}
              <Table frame={false}>
                <TableBody>
                  {rows.map(([label, value]) => (
                    <TableRow key={label}>
                      <TableCell className="w-36 ps-0 text-muted-foreground">{label}</TableCell>
                      <TableCell className="pe-0 break-words whitespace-normal">{value}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              {entry.receipts.length > 0 && (
                <div className="grid gap-2">
                  <h4 className="text-sm font-semibold">{t('رسیدها')}</h4>
                  {/* تصویر در همین‌جا بزرگ می‌شود؛ PDF و فایلِ دیگر در تبِ تازه باز می‌شود. */}
                  <ul className="flex flex-wrap gap-2">
                    {entry.receipts.map((r) => {
                      const name = r.originalName || `#${r.id}`;
                      return (
                        <li key={r.id}>
                          <Attachment orientation="vertical">
                            <AttachmentMedia variant={r.kind === 'image' ? 'image' : 'icon'}>
                              {r.kind === 'image'
                                ? <img src={`${r.href}?thumb`} alt="" loading="lazy" />
                                : <FileText />}
                            </AttachmentMedia>
                            <AttachmentContent>
                              <AttachmentTitle title={name}>{name}</AttachmentTitle>
                              <AttachmentDescription>{humanSize(r.size, t)}</AttachmentDescription>
                            </AttachmentContent>
                            {r.kind === 'image' ? (
                              <AttachmentTrigger aria-label={name} onClick={() => setZoom(r.href)} />
                            ) : (
                              <AttachmentTrigger asChild>
                                <a href={r.href} target="_blank" rel="noopener noreferrer" aria-label={name} />
                              </AttachmentTrigger>
                            )}
                          </Attachment>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              <div className="grid gap-2">
                <h4 className="text-sm font-semibold">{t('تاریخچهٔ تغییرات')}</h4>
                {entry.timeline.length === 0 ? (
                  <p className="text-muted-foreground">—</p>
                ) : (
                  <ul className="grid gap-1">
                    {entry.timeline.map((e, i) => (
                      <li key={i} className="flex flex-wrap items-baseline gap-1">
                        <b>{e.name || '—'}</b>
                        <span>— {e.action === 'create' ? t('ساخت') : t('ویرایش')} ·</span>
                        <span className="num text-xs text-muted-foreground">{formatDateTime(e.at, tz)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Lightbox src={zoom} onClose={() => setZoom(null)} />
    </>
  );
}
