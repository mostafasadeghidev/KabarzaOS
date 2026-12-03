/**
 * رازی که در `scheduler_stamps` می‌ماند (توکنِ ربات تلگرام، کلیدِ خصوصیِ VAPID) —
 * مُهرشده با `seal` ِ `secret-box`، نه متنِ خام. نشتِ دیتابیس (یا پشتیبانِ آن) به‌تنهایی
 * دیگر ربات یا امضای اعلان‌ها را لو نمی‌دهد.
 *
 * ⚠️ سازگاری با ردیف‌های قدیمی: مقداری که مُهر نشده (متنِ خام ِ پیش از این نسخه) همان‌طور
 * خوانده می‌شود و `legacy` برمی‌گردد تا صدازننده در اولین فرصت مُهرش کند.
 * ⚠️ مقدارِ مُهرشده‌ای که باز نمی‌شود (رازِ سرور عوض شده) «نامعلوم» است، نه متنِ خام —
 * هرگز رشتهٔ `v1.…` به‌جای توکن به کار نمی‌رود.
 *
 * `seal`/`open` تزریق می‌شوند تا این منطق بی رازِ سرور آزموده شود.
 */

export type Sealer = (plain: string) => string;
export type Opener = (sealed: string) => string | null;

/** شکلِ خروجیِ `seal` ِ `secret-box`: `v1.<iv>.<tag>.<body>`. */
export function looksSealed(value: string): boolean {
  return /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/.test(value);
}

/** مقدارِ خالی خالی می‌ماند (یعنی «تنظیم نشده»)؛ بقیه مُهر می‌شوند. */
export function sealSecret(plain: string, seal: Sealer): string {
  return plain === '' ? '' : seal(plain);
}

export type OpenedSecret =
  | { state: 'empty'; value: '' }
  | { state: 'sealed'; value: string }
  | { state: 'legacy'; value: string }
  | { state: 'unreadable'; value: '' };

export function openSecret(stored: unknown, open: Opener): OpenedSecret {
  const raw = typeof stored === 'string' ? stored : '';
  if (raw === '') return { state: 'empty', value: '' };
  if (!looksSealed(raw)) return { state: 'legacy', value: raw };
  const plain = open(raw);
  return plain === null ? { state: 'unreadable', value: '' } : { state: 'sealed', value: plain };
}
