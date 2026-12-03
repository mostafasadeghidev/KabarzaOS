/**
 * نامِ کوتاه برای متنِ توست (۳.۲۵.۰) — «تسکِ «…» حذف شد» نباید با عنوانِ بلند دو سه خطی شود.
 * ⚠️ بُرش روی نویسه‌های کامل (Array.from)، نه واحدهای UTF-16: ایموجی/حرفِ ترکیبی نصفه نمی‌شود.
 */
export function shortName(name: string | null | undefined, max = 40): string {
  const clean = (name ?? '').replace(/\s+/g, ' ').trim();
  const chars = Array.from(clean);
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : clean;
}
