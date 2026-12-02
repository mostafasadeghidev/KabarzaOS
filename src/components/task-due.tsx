/**
 * ددلاینِ تسک با شروعِ اختیاری (۳.۲۳.۰) — «شروع – ددلاین» یا فقط ددلاین.
 *
 * ⚠️ دو span ِ جدا در جهتِ متن، نه رشتهٔ «a – b»: در سلولِ چپ‌به‌راست ِ عدد ترتیبِ
 * دو تاریخ در فارسی برعکس دیده می‌شد (همان تلهٔ جدولِ دوره‌ها).
 */
export function TaskDue({ start, due, compact = false }: { start?: string | null; due: string | null; compact?: boolean }) {
  if (!due) return null;
  // نمای کوتاه: تاریخِ سالِ جاری بی سال («12-18»).
  const year = `${new Date().getFullYear()}-`;
  const show = (iso: string) => (compact && iso.startsWith(year) ? iso.slice(5) : iso);
  if (!start) return <span className="num" title={due}>{show(due)}</span>;
  return (
    <bdi className="whitespace-nowrap" title={`${start} – ${due}`}>
      <span className="num">{show(start)}</span>
      <span className="mx-0.5 opacity-60">–</span>
      <span className="num">{show(due)}</span>
    </bdi>
  );
}
