'use server';

import { TG_CATEGORIES } from '@/domain/telegram/prefs';
import { FileRejected, rejectMessage } from '@/domain/files/upload';
import { revalidatePath } from 'next/cache';
import { reissueSession, requireActor } from '@/server/auth';
import { disconnectTelegram, saveBankInfo, saveCompany, saveNotifyPrefs, saveTimezone, startTelegramLink,
  tryConnectTelegram, changeMyPassword, PasswordError, updateMyProfile, ProfileValidationError, saveTelegramPrefs,
  signOutEverywhere,
} from '@/server/people/profile-service';
import { removeAvatar, setAvatar } from '@/server/files/service';
import { ForbiddenError } from '@/domain/access/guard';

export interface ProfileState {
  error?: string;
  message?: string;
  /** پیوندِ اتصالِ تلگرام، وقتی تازه ساخته شده. */
  link?: string;
}

function message(error: unknown): string {
  if (error instanceof ForbiddenError) {
    if (error.required === 'company.vat_rate') return 'درصدِ مالیات را درست بنویسید.';
    return error.required === 'company.owner_only'
      ? 'مشخصاتِ شرکت را فقط مدیرِ کل تغییر می‌دهد.'
      : 'دسترسی ندارید.';
  }
  return 'انجام نشد.';
}

export async function saveBankAction(_prev: ProfileState, formData: FormData): Promise<ProfileState> {
  try {
    // عضوِ سابقِ «فقط مالی» هم حساب بانکی‌اش را نگه می‌دارد (پورتِ guard_offboarded_actions).
    await saveBankInfo(await requireActor({ allowOffboarded: true }), {
      account: String(formData.get('account') ?? ''),
      iban: String(formData.get('iban') ?? ''),
      card: String(formData.get('card') ?? ''),
    });
  } catch (error) {
    return { error: message(error) };
  }
  revalidatePath('/profile');
  return { message: 'اطلاعاتِ حساب ذخیره شد.' };
}

export async function saveTimezoneAction(_prev: ProfileState, formData: FormData): Promise<ProfileState> {
  try {
    const saved = await saveTimezone(await requireActor(), String(formData.get('timezone') ?? ''));
    revalidatePath('/profile');
    return {
      message: saved
        ? 'منطقهٔ زمانی ذخیره شد.'
        : 'منطقهٔ زمانی به پیش‌فرضِ سامانه برگشت.',
    };
  } catch (error) {
    return { error: message(error) };
  }
}

export async function connectTelegramAction(): Promise<ProfileState> {
  try {
    const link = await startTelegramLink(await requireActor());
    if (!link) return { error: 'باتِ تلگرام پیکربندی نشده است.' };
    return { link, message: 'بات را باز کنید و Start را بزنید.' };
  } catch (error) {
    return { error: message(error) };
  }
}

/** «ارسال پیام تست» به تلگرامِ خودِ کاربر (dash-2 #59). */
export async function sendMyTelegramTestAction(): Promise<ProfileState> {
  const { sendTelegramTestToSelf } = await import('@/server/notifications/service');
  const { getT } = await import('@/i18n/server');
  const t = await getT();
  const ok = await sendTelegramTestToSelf(await requireActor(), `✅ ${t('این یک پیامِ آزمایشی از KabarzaOS است؛ اتصالِ تلگرامِ شما کار می‌کند.')}`);
  return ok
    ? { message: 'پیامِ آزمایشی به تلگرامِ شما فرستاده شد.' }
    : { error: 'ارسال نشد؛ اتصالِ تلگرام یا توکنِ بات را بررسی کنید.' };
}

export async function disconnectTelegramAction(): Promise<ProfileState> {
  try {
    await disconnectTelegram(await requireActor());
  } catch (error) {
    return { error: message(error) };
  }
  revalidatePath('/profile');
  return { message: 'اتصال تلگرام قطع شد.' };
}

export async function saveCompanyAction(_prev: ProfileState, formData: FormData): Promise<ProfileState> {
  const read = (key: string) => String(formData.get(key) ?? '');
  try {
    await saveCompany(await requireActor(), {
      name: read('name'),
      address: read('address'),
      taxId: read('taxId'),
      email: read('email'),
      phone: read('phone'),
      website: read('website'),
      bank: read('bank'),
      invoiceFooter: read('invoiceFooter'),
      invoicing: {
        vatId: read('vatId'), vatMode: read('vatMode'), vatRate: read('vatRate'), vatNote: read('vatNote'),
        pricesIncludeVat: read('pricesIncludeVat') === '1',
        invoicePrefix: read('invoicePrefix'), invoiceStart: read('invoiceStart'), invoiceDueDays: read('invoiceDueDays'),
      },
    });
  } catch (error) {
    return { error: message(error) };
  }
  revalidatePath('/profile');
  // ⚠️ این فرم در /settings است؛ بی‌این، پس از ریستِ فرم مقدارِ کهنه دیده می‌شد.
  revalidatePath('/settings');
  return { message: 'مشخصاتِ شرکت ذخیره شد.' };
}

/**
 * ذخیرهٔ ترجیحاتِ اعلان.
 * ⚠️ چک‌باکسِ تیک‌نخورده در FormData نیست؛ «نبودن» یعنی خاموش.
 */
export async function saveNotifyAction(
  _prev: ProfileState,
  formData: FormData,
): Promise<ProfileState> {
  try {
    const actor = await requireActor();
    await saveNotifyPrefs(actor, {
      email: String(formData.get('notifyEmail') ?? ''),
      emailOn: formData.get('emailOn') !== null,
      // ⚠️ فهرست، **بی‌صداها** را نگه می‌دارد نه روشن‌ها: دستهٔ تازه‌ای که
      // فردا اضافه شود باید پیش‌فرض روشن باشد، نه ساکت.
      muted: formData.getAll('muted').map(String),
      telegramOn: formData.get('telegramOn') !== null,
    });
    // یادآورهای تلگرام — فقط وقتی کادرش در فرم بود (تلگرامِ وصل).
    if (formData.get('tgPrefs') !== null) {
      const on = new Set(formData.getAll('tgOn').map(String));
      const kinds = ['timer_running', 'no_timelog', 'meeting_soon', 'onboarding.overdue', 'brief'];
      const cats = new Set(formData.getAll('tgCat').map(String));
      await saveTelegramPrefs(actor, {
        briefAt: on.has('brief') ? String(formData.get('briefAt') ?? '') : '',
        muted: kinds.filter((k) => !on.has(k)),
        // ۲.۴۱.۰ — فهرستِ **خاموش‌ها**، مثلِ ایمیل: دستهٔ تازه پیش‌فرض روشن است.
        prefs: {
          off: TG_CATEGORIES.filter((c) => !cats.has(c)),
          quiet: on.has('quiet') ? { from: String(formData.get('quietFrom') ?? ''), to: String(formData.get('quietTo') ?? '') } : null,
          evening: on.has('evening') ? String(formData.get('eveningAt') ?? '') : '',
        },
      });
    }
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return { error: error.required === 'email.invalid' ? 'ایمیل معتبر نیست.' : 'ذخیره نشد.' };
    }
    return { error: 'ذخیره نشد.' };
  }
  revalidatePath('/profile');
  return { message: 'ترجیحاتِ اعلان ذخیره شد.' };
}

/**
 * آپلودِ لوگوی شرکت — فقط مالک (گارد در سرویس).
 *
 * ⚠️ فاکتور همه‌جا از همین لوگو استفاده می‌کند، پس مسیرهای فاکتور هم تازه
 * می‌شوند، نه فقط صفحهٔ پروفایل.
 */
export async function setCompanyLogoAction(formData: FormData): Promise<ProfileState> {
  const file = formData.get('logo');
  if (!(file instanceof File) || file.size === 0) return { error: 'تصویری انتخاب نشده است.' };

  try {
    // ⚠️ پویا — `files/service` به `sharp` می‌رسد و آن باندلِ کلاینت را می‌شکند.
    const { setCompanyLogo } = await import('@/server/files/service');
    await setCompanyLogo(await requireActor(), {
      name: file.name,
      mime: file.type,
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
  } catch (error) {
    if (error instanceof FileRejected) return { error: rejectMessage(error.reason) };
    if (error instanceof ForbiddenError) return { error: 'دسترسی ندارید.' };
    return { error: 'ذخیره نشد.' };
  }

  revalidatePath('/profile');
  revalidatePath('/projects', 'layout');
  return { message: 'لوگو ثبت شد.' };
}

/**
 * تکمیلِ اتصالِ تلگرام — پس از آن‌که کاربر به بات پیام داد.
 *
 * ⚠️ کاربر باید **دو** کار کند: باز کردنِ لینک و زدنِ Start، بعد این دکمه.
 * نسخهٔ قبلی هم همین دو مرحله را دارد، چون بدونِ وب‌هوک راهِ دیگری نیست که
 * سرور بفهمد پیام رسیده.
 */
export async function completeTelegramAction(): Promise<ProfileState> {
  const result = await tryConnectTelegram(await requireActor());
  if (result.ok) {
    revalidatePath('/profile');
    return { message: 'تلگرام وصل شد.' };
  }

  switch (result.reason) {
    case 'no_token':
      return { error: 'باتِ تلگرام روی این سامانه پیکربندی نشده است.' };
    case 'taken':
      return { error: 'این تلگرام قبلاً به حسابِ کاربریِ دیگری وصل شده است.' };
    case 'network':
      return { error: 'ارتباط با تلگرام برقرار نشد.' };
    default:
      return { error: 'پیامی از شما پیدا نشد. لینک را باز کنید و Start را بزنید، بعد دوباره امتحان کنید.' };
  }
}

const PASSWORD_MESSAGES: Record<string, string> = {
  wrong_current: 'رمزِ فعلی درست نیست.',
  too_short: 'رمزِ تازه دستِ‌کم ۱۰ نویسه باشد.',
  too_common: 'این رمز خیلی پرتکرار است؛ یکی دیگر انتخاب کنید.',
  throttled: 'تلاش‌های ناموفق زیاد شد؛ ۱۵ دقیقهٔ دیگر دوباره امتحان کنید.',
};

/**
 * تغییرِ رمزِ خودِ کاربر.
 * ⚠️ رمزِ فعلی لازم است — نشستِ دزدیده‌شده نباید بتواند حساب را قفل کند.
 */
export async function changePasswordAction(
  _prev: ProfileState,
  formData: FormData,
): Promise<ProfileState> {
  const next = String(formData.get('next') ?? '');
  const repeat = String(formData.get('repeat') ?? '');
  if (next !== repeat) return { error: 'دو رمزِ تازه یکی نیستند.' };

  try {
    const actor = await requireActor();
    await changeMyPassword(actor, {
      current: String(formData.get('current') ?? ''),
      next,
    });
    // بقیهٔ دستگاه‌ها بیرون رفتند؛ این یکی کوکیِ تازه می‌گیرد (۲.۵۷.۰).
    await reissueSession(actor.id);
  } catch (error) {
    if (error instanceof PasswordError) {
      return { error: PASSWORD_MESSAGES[error.reason] ?? 'رمز عوض نشد.' };
    }
    return { error: 'رمز عوض نشد.' };
  }

  revalidatePath('/profile');
  return { message: 'رمزِ ورود عوض شد؛ دستگاه‌های دیگر، توکن‌های MCP و اتصالِ تلگرام قطع شدند.' };
}

const ACCOUNT_MESSAGES: Record<ProfileValidationError['code'], string> = {
  name: 'نام الزامی است.',
  email: 'ایمیل معتبر نیست.',
  email_taken: 'این ایمیل قبلاً ثبت شده است.',
  wrong_password: 'برای تغییرِ ایمیل، رمزِ فعلی را درست بنویسید.',
  password_needed: 'برای تغییرِ ایمیل اول از تبِ «رمزِ ورود» یک رمز بگذارید.',
  throttled: 'تلاش‌های ناموفق زیاد شد؛ ۱۵ دقیقهٔ دیگر دوباره امتحان کنید.',
};

/**
 * نام، ایمیل و تلفنِ خودم.
 * ⚠️ تغییرِ ایمیل رمزِ فعلی می‌خواهد (`currentPassword`، فقط وقتی ایمیل عوض شده).
 */
export async function saveAccountAction(_prev: ProfileState, formData: FormData): Promise<ProfileState> {
  try {
    await updateMyProfile(await requireActor(), {
      name: String(formData.get('name') ?? ''),
      email: String(formData.get('email') ?? ''),
      phone: String(formData.get('phone') ?? ''),
      currentPassword: String(formData.get('currentPassword') ?? ''),
    });
  } catch (error) {
    if (error instanceof ProfileValidationError) return { error: ACCOUNT_MESSAGES[error.code] };
    return { error: message(error) };
  }
  revalidatePath('/', 'layout');
  return { message: 'مشخصات ذخیره شد.' };
}

/**
 * «خروج از همهٔ دستگاه‌ها» — همهٔ نشست‌ها، توکن‌های MCP، اتصال‌های وب و پیوندِ
 * تلگرام بسته می‌شوند؛ همین مرورگر کوکیِ تازه می‌گیرد و می‌ماند.
 */
export async function signOutEverywhereAction(): Promise<ProfileState> {
  try {
    const actor = await requireActor();
    await signOutEverywhere(actor);
    await reissueSession(actor.id);
  } catch (error) {
    return { error: message(error) };
  }
  revalidatePath('/profile');
  return { message: 'از همهٔ دستگاه‌های دیگر خارج شدید.' };
}

/** تصویرِ پروفایلِ خودم. */
export async function setMyAvatarAction(formData: FormData): Promise<ProfileState> {
  const file = formData.get('avatar');
  if (!(file instanceof File) || file.size === 0) return { error: 'تصویری انتخاب نشده است.' };
  try {
    await setAvatar(await requireActor(), (await requireActor()).id, {
      name: file.name,
      mime: file.type || 'application/octet-stream',
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
  } catch (error) {
    if (error instanceof FileRejected) return { error: rejectMessage(error.reason) };
    return { error: message(error) };
  }
  revalidatePath('/', 'layout');
  return { message: 'تصویر ذخیره شد.' };
}

export async function removeMyAvatarAction(): Promise<ProfileState> {
  try {
    const actor = await requireActor();
    await removeAvatar(actor, actor.id);
  } catch (error) {
    return { error: message(error) };
  }
  revalidatePath('/', 'layout');
  return { message: 'تصویر حذف شد.' };
}

/** حذفِ لوگوی شرکت — قرینهٔ `setCompanyLogoAction`. */
export async function removeCompanyLogoAction(): Promise<ProfileState> {
  try {
    const { removeCompanyLogo } = await import('@/server/files/service');
    await removeCompanyLogo(await requireActor());
  } catch (error) {
    if (error instanceof ForbiddenError) return { error: 'دسترسی ندارید.' };
    return { error: 'حذف نشد.' };
  }
  revalidatePath('/profile');
  revalidatePath('/settings');
  revalidatePath('/projects', 'layout');
  return { message: 'لوگو حذف شد.' };
}
