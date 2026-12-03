'use client';

import { startTransition, useEffect, useRef, type FormEvent } from 'react';

/**
 * فرمی که با خطا پاک نمی‌شود (ممیزیِ ۲۰۲۶-۱۲).
 *
 * ⚠️ React 19 هر فرمِ `<form action={…}>` را پس از پایانِ اکشن `reset` می‌کند — **چه موفق چه
 * ناموفق**. پس کامنت/یادداشت/ویرایشی که با خطای سرور (سقفِ متن، فایلِ ردشده، پروژهٔ منجمد…)
 * برمی‌گشت، متن و پیوست‌های کاربر را پاک می‌کرد و باید از نو نوشته می‌شد.
 *
 * این قلاب اکشن را از `onSubmit` و درونِ `startTransition` می‌فرستد (پس React فرم را خودکار
 * پاک نمی‌کند) و فقط وقتی نتیجه موفق بود خودش `reset` می‌کند — رویدادِ `reset` همان است که
 * `FormFileDrop` و شمارنده‌ها به آن گوش می‌دهند.
 *
 * ⚠️ `useFormStatus` در چنین فرمی «در حالِ ارسال» نمی‌بیند؛ دکمه باید `isPending` ِ
 * `useActionState` را بگیرد.
 */
export function useKeepOnError<S>(
  dispatch: (data: FormData) => void,
  state: S,
  isOk: (state: S) => boolean,
) {
  const ref = useRef<HTMLFormElement>(null);
  const seen = useRef(state);
  useEffect(() => {
    if (state === seen.current) return;
    seen.current = state;
    if (isOk(state)) ref.current?.reset();
    // isOk تابعِ ثابتِ فراخوان است؛ فقط تغییرِ نتیجه مهم است.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter ?? null;
    const data = new FormData(event.currentTarget, submitter);
    startTransition(() => dispatch(data));
  };

  return { ref, onSubmit };
}
