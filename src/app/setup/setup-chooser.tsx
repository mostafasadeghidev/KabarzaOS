'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n/client';
import { RestorePanel } from './restore-panel';
import { SetupForm } from './setup-form';

/**
 * ویزاردِ نصب: «حسابِ تازه» یا «برگرداندنِ سامانهٔ قبلی از پشتیبان».
 *
 * ⚠️ نصبِ تازه پیش‌فرض است و بازگردانی فقط یک پیوندِ زیرِ کارت: بیشترِ نصب‌ها
 * تازه‌اند، و دکمهٔ «جایگزین کن» نباید اولین چیزی باشد که کسی می‌بیند.
 */
export function SetupChooser({ codeRequired }: { codeRequired: boolean }) {
  const t = useT();
  const [mode, setMode] = useState<'install' | 'restore'>('install');
  // کدِ نصب یک بار تایپ می‌شود و بینِ «نصبِ تازه» و «بازگردانی» می‌ماند.
  const [code, setCode] = useState('');
  const codeField = { required: codeRequired, value: code, onChange: setCode };

  if (mode === 'restore') return <RestorePanel onBack={() => setMode('install')} setupCode={codeField} />;
  return (
    <div className="flex flex-col gap-3">
      <SetupForm setupCode={codeField} />
      <p className="text-center text-sm text-muted-foreground">
        {t('سامانه را به سرورِ تازه منتقل می‌کنید؟')}{' '}
        <Button variant="link" className="h-auto p-0" onClick={() => setMode('restore')}>
          {t('بازگردانی از فایلِ پشتیبان')}
        </Button>
      </p>
    </div>
  );
}
