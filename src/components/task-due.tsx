/**
 * ددلاینِ تسک با شروعِ اختیاری (۳.۲۳.۰) — «شروع – ددلاین» یا فقط ددلاین.
 *
 * ⚠️ دو span ِ جدا در جهتِ متن، نه رشتهٔ «a – b»: در سلولِ چپ‌به‌راست ِ عدد ترتیبِ
 * دو تاریخ در فارسی برعکس دیده می‌شد (همان تلهٔ جدولِ دوره‌ها).
 */
export function TaskDue({ start, due }: { start?: string | null; due: string | null }) {
  if (!due) return null;
  if (!start) return <span className="num">{due}</span>;
  return (
    <bdi className="whitespace-nowrap">
      <span className="num">{start}</span>
      <span className="mx-0.5 opacity-60">–</span>
      <span className="num">{due}</span>
    </bdi>
  );
}
