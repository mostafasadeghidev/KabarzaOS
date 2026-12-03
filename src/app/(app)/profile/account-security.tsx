'use client';

import { useState, useTransition } from 'react';
import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Field, FieldLabel, FieldDescription } from '@/components/ui/field';
import { useConfirm } from '@/components/ui/confirm';
import { useActionToast } from '@/components/ui/toast';
import { useT } from '@/i18n/client';
import { signOutEverywhereAction, type ProfileState } from './_form/actions';

/**
 * فیلدِ ایمیل در فرمِ «حساب کاربری».
 *
 * ⚠️ ایمیل شناسهٔ ورود و مقصدِ بازنشانیِ رمز است؛ پس تغییرش رمزِ فعلی می‌خواهد
 * (سرور هم می‌سنجد — این فقط نمایش است). فیلدِ رمز فقط وقتی ایمیل واقعاً عوض شده
 * پیدا می‌شود تا ذخیرهٔ نام/تلفن رمز نخواهد.
 */
export function AccountEmailField({ initial }: { initial: string }) {
  const tr = useT();
  const [email, setEmail] = useState(initial);
  const changed = email.trim().toLowerCase() !== initial.trim().toLowerCase();
  return (
    <>
      <Field>
        <FieldLabel htmlFor="acc-email">{tr("ایمیل")}</FieldLabel>
        <Input
          id="acc-email" name="email" type="email" required
          value={email} onChange={(e) => setEmail(e.target.value)}
        />
      </Field>
      {changed && (
        <Field>
          <FieldLabel htmlFor="acc-current-password">{tr("رمزِ فعلی")}</FieldLabel>
          <PasswordInput id="acc-current-password" name="currentPassword" autoComplete="current-password" required />
          <FieldDescription>
            {tr("برای تغییرِ ایمیلِ ورود رمزِ فعلی لازم است؛ به ایمیلِ قبلی هم خبر داده می‌شود.")}
          </FieldDescription>
        </Field>
      )}
    </>
  );
}

/**
 * «خروج از همهٔ دستگاه‌ها» — همهٔ نشست‌های دیگر، توکن‌های MCP، اتصال‌های وب و
 * پیوندِ تلگرام بسته می‌شوند؛ همین مرورگر وارد می‌ماند.
 */
export function SignOutEverywhere() {
  const tr = useT();
  const confirm = useConfirm();
  const [state, setState] = useState<ProfileState>({});
  useActionToast(state);
  const [pending, startTransition] = useTransition();

  return (
    <div className="grid gap-2 border-t pt-4">
      <p className="text-sm text-muted-foreground">
        {tr("اگر گمان می‌کنید کسِ دیگری به حسابتان دسترسی دارد، از همهٔ دستگاه‌های دیگر خارج شوید. توکن‌های MCP، اتصال‌های وب و اتصالِ تلگرام هم قطع می‌شوند.")}
      </p>
      <div>
        <Button
          type="button" variant="outline" size="sm" disabled={pending}
          onClick={async () => {
            const ok = await confirm({
              title: tr("از همهٔ دستگاه‌های دیگر خارج شوید؟"),
              description: tr("توکن‌های MCP، اتصال‌های وب و اتصالِ تلگرام هم قطع می‌شوند و باید دوباره ساخته شوند."),
              confirmLabel: tr("خروج از همه‌جا"),
            });
            if (!ok) return;
            startTransition(async () => setState(await signOutEverywhereAction()));
          }}
        >
          {pending ? <Spinner /> : <LogOut />}
          {tr("خروج از همهٔ دستگاه‌ها")}
        </Button>
      </div>
    </div>
  );
}
