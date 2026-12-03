'use client';

import { Input } from '@/components/ui/input';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { useT } from '@/i18n/client';

export interface SetupCodeProps {
  /** در توسعه بی کد هم کار می‌کند؛ آن‌وقت فیلد پنهان است. */
  required: boolean;
  value: string;
  onChange: (value: string) => void;
}

/**
 * فیلدِ «کدِ نصب» — مشترکِ نصبِ تازه و بازگردانی.
 * ⚠️ کد فقط در لاگِ کانتینر و فایلِ setup_code است؛ یعنی فقط صاحبِ سرور آن را دارد.
 */
export function SetupCodeField({ required, value, onChange }: SetupCodeProps) {
  const t = useT();
  if (!required) return null;
  return (
    <Field>
      <FieldLabel htmlFor="s-code">{t('کدِ نصب')}</FieldLabel>
      <Input
        id="s-code" name="setupCode" required dir="ltr" autoComplete="off" spellCheck={false}
        value={value} onChange={(e) => onChange(e.target.value)}
        placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"
      />
      <FieldDescription>
        {t('این کد هنگامِ راه‌اندازی در لاگِ کانتینر چاپ شده و در فایلِ setup_code روی والیومِ داده هم هست.')}
      </FieldDescription>
    </Field>
  );
}
