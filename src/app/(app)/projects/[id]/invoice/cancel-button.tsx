'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Ban } from 'lucide-react';
import { cancelInvoiceAction } from '../../_form/invoice-actions';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Spinner } from '@/components/ui/spinner';
import { useT } from '@/i18n/client';

/** ابطالِ فاکتور — سندِ ابطال با شمارهٔ خودش ساخته و همان باز می‌شود. */
export function CancelInvoiceButton({ projectId, invoiceId, number }: { projectId: number; invoiceId: number; number: string }) {
  const t = useT();
  const router = useRouter();
  const confirm = useConfirm();
  const [error, setError] = useState('');
  const [pending, start] = useTransition();

  async function cancel() {
    const yes = await confirm({
      title: t('فاکتورِ {number} باطل شود؟', { number }),
      description: t('یک سندِ ابطال با شمارهٔ جدا و مبلغِ منفی ساخته می‌شود. این کار برگشت ندارد.'),
      confirmLabel: t('ابطالِ فاکتور'),
    });
    if (!yes) return;
    start(async () => {
      const result = await cancelInvoiceAction(projectId, invoiceId);
      if (result.ok) router.push(`/projects/${projectId}/invoice/${result.id}`);
      else setError(result.errors[0] ?? 'ذخیره نشد.');
    });
  }

  return (
    <>
      {error && <span role="alert" className="text-sm text-destructive">{t(error)}</span>}
      <Button type="button" size="sm" variant="outline" onClick={cancel} disabled={pending}>
        {pending ? <Spinner /> : <Ban />}{t('ابطالِ فاکتور')}
      </Button>
    </>
  );
}
