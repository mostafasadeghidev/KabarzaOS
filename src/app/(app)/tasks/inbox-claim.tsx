'use client';

import { useState, useTransition } from 'react';
import { Hand } from 'lucide-react';
import { claimTaskAction } from '@/app/(app)/projects/_form/tab-actions';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useT } from '@/i18n/client';
import { useToast } from '@/components/ui/toast';

/**
 * دکمهٔ «این تسک را برمی‌دارم» — روی ردیفِ صندوق و در مودالِ تسک
 * (پورتِ `claim_button()`). قاعدهٔ نمایش در سرور سنجیده شده (`claimable`).
 */
export function ClaimTaskButton({
  taskId,
  projectId,
  onDone,
}: {
  taskId: number;
  projectId: number;
  onDone?: () => void;
}) {
  const tr = useT();
  const { show } = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <span className="flex items-center gap-2">
      <Button
        type="button"
        size="sm"
        variant="secondary"
        // ⚠️ رنگِ اصلیِ ملایم: «برمی‌دارم» دعوت به اقدام است و میانِ چیپ‌های خاکستری گم می‌شد.
        // `secondary` نه `outline`: لایهٔ تصویری (visual-layer.css) پس‌زمینه و مرزِ outline را بازنویسی می‌کند.
        className="border border-primary/40 bg-primary/10 font-medium text-primary hover:bg-primary/20 dark:bg-primary/15 dark:hover:bg-primary/25"
        disabled={pending}
        onClick={() => startTransition(async () => {
          const result = await claimTaskAction(taskId, projectId);
          setError(result?.error ?? null);
          if (!result?.error) {
            show(tr(result?.message ?? 'تسک را برداشتید.'));
            onDone?.();
          }
        })}
      >
        <Hand className="size-3.5" />
        {pending ? <><Spinner />{tr('صبر کنید…')}</> : tr('برمی‌دارم')}
      </Button>
      {error && <span className="text-xs text-destructive">{tr(error)}</span>}
    </span>
  );
}
