'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Ban, SendHorizontal, Trash2 } from 'lucide-react';
import {
  cancelInvoiceAction, deleteInvoiceAction, markInvoiceSentAction, type InvoiceActionResult,
} from '../../_form/invoice-actions';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Spinner } from '@/components/ui/spinner';
import { useT } from '@/i18n/client';

type Kind = 'send' | 'delete' | 'cancel';

/**
 * کارهای روی فاکتورِ صادرشده.
 * فرستاده‌نشده: «به مشتری فرستاده شد» + حذف (یا ابطال، اگر شمارهٔ بعدی داده شده).
 * فرستاده‌شده: فقط ابطال، که سندی با شمارهٔ خودش می‌سازد.
 */
export function InvoiceControls({ projectId, invoiceId, number, sent, deletable }: {
  projectId: number; invoiceId: number; number: string; sent: boolean; deletable: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const confirm = useConfirm();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<Kind | null>(null);
  const [pending, start] = useTransition();

  function run(kind: Kind, action: () => Promise<InvoiceActionResult>, done: (id: number) => void) {
    setError('');
    setBusy(kind);
    start(async () => {
      const result = await action();
      if (result.ok) done(result.id);
      else setError(result.errors[0] ?? 'ذخیره نشد.');
    });
  }

  async function send() {
    const yes = await confirm({
      title: t('فاکتورِ {number} به مشتری فرستاده شد؟', { number }),
      description: t('برنامه ایمیلی نمی‌فرستد؛ فایلِ PDF را خودتان بفرستید. از این لحظه کارفرما فاکتور را در پروژه می‌بیند و دیگر نمی‌شود پاکش کرد.'),
      confirmLabel: t('به مشتری فرستاده شد'),
      destructive: false,
    });
    if (yes) run('send', () => markInvoiceSentAction(projectId, invoiceId), () => router.refresh());
  }

  async function remove() {
    const yes = await confirm({
      title: t('فاکتورِ {number} پاک شود؟', { number }),
      description: t('فقط اگر به دستِ مشتری نرسیده پاکش کنید. شماره‌اش به فاکتورِ بعدی می‌رسد و این کار برگشت ندارد.'),
      confirmLabel: t('حذفِ فاکتور'),
    });
    if (yes) run('delete', () => deleteInvoiceAction(projectId, invoiceId), () => router.replace(`/projects/${projectId}/invoice`));
  }

  async function cancel() {
    const yes = await confirm({
      title: t('فاکتورِ {number} باطل شود؟', { number }),
      description: t('یک سندِ ابطال با شمارهٔ جدا و مبلغِ منفی ساخته می‌شود. این کار برگشت ندارد.'),
      confirmLabel: t('ابطالِ فاکتور'),
    });
    if (yes) run('cancel', () => cancelInvoiceAction(projectId, invoiceId), (id) => router.push(`/projects/${projectId}/invoice/${id}`));
  }

  const icon = (kind: Kind, Icon: typeof Ban) => (pending && busy === kind ? <Spinner /> : <Icon />);

  return (
    <>
      {error && <span role="alert" className="text-sm text-destructive">{t(error)}</span>}
      {deletable ? (
        <Button type="button" size="sm" variant="outline" onClick={remove} disabled={pending}>{icon('delete', Trash2)}{t('حذفِ فاکتور')}</Button>
      ) : (
        <Button type="button" size="sm" variant="outline" onClick={cancel} disabled={pending}>{icon('cancel', Ban)}{t('ابطالِ فاکتور')}</Button>
      )}
      {!sent && (
        <Button type="button" size="sm" onClick={send} disabled={pending}>{icon('send', SendHorizontal)}{t('به مشتری فرستاده شد')}</Button>
      )}
    </>
  );
}
