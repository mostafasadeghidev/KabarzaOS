/**
 * واحدهای پیشنهادی — واحدِ دلخواه هم پذیرفته می‌شود.
 * ⚠️ با زبانِ ویرایشگر ذخیره می‌شود (کاربرِ انگلیسی «hour» می‌نویسد)؛ هنگامِ نمایش `localizeUnit` چهار واحدِ آماده را به زبانِ بیننده برمی‌گرداند.
 * ⚠️ از `t('ساعت')` استفاده نمی‌شود: آن کلیدها جای دیگر جمع/عنوان‌اند («Hours»، «tasks»)
 * و وسطِ «{rate} per {unit}» غلط درمی‌آمدند. اینجا اسمِ مفرد و ساده لازم است.
 * ⚠️ نامِ نگاشت عمداً `*_NAMES`/`*_LABELS` نیست: استخراج‌گرِ i18n مقدارهای آن نگاشت‌ها را کلیدِ ترجمه می‌شمارد.
 */
export const UNIT_WORDS: Record<string, [string, string, string, string]> = {
  fa: ['ساعت', 'جلسه', 'تسک', 'صفحه'],
  en: ['hour', 'meeting', 'task', 'page'],
  de: ['Stunde', 'Meeting', 'Aufgabe', 'Seite'],
  fr: ['heure', 'réunion', 'tâche', 'page'],
  es: ['hora', 'reunión', 'tarea', 'página'],
  pt: ['hora', 'reunião', 'tarefa', 'página'],
  tr: ['saat', 'toplantı', 'görev', 'sayfa'],
  ar: ['ساعة', 'اجتماع', 'مهمة', 'صفحة'],
  ckb: ['کاتژمێر', 'کۆبوونەوە', 'ئەرک', 'پەڕە'],
};

/**
 * واحدِ ذخیره‌شده به زبانِ بیننده (۳.۲۴.۱) — فقط چهار واحدِ آماده، به هر زبانی که ثبت
 * شده باشند؛ واحدِ دلخواه («بنر»، «ویدیو») همان‌طور می‌ماند.
 * ⚠️ فقط هنگامِ **نمایش**: فرمِ قرارداد مقدارِ خام را نشان می‌دهد تا ذخیرهٔ دوباره
 * واحد را بی‌صدا به زبانِ ویرایشگر برنگرداند.
 */
export function localizeUnit(unit: string, locale: string, count?: number): string {
  const key = unit.trim().toLocaleLowerCase();
  if (!key) return unit;
  for (const words of [...Object.values(UNIT_WORDS), ...Object.values(UNIT_PLURALS)]) {
    const i = words.findIndex((w) => w.toLocaleLowerCase() === key);
    if (i < 0) continue;
    // «25 hours» نه «25 hour» — فقط زبان‌هایی که پس از عدد جمع می‌بندند جدول دارند.
    const plural = count !== undefined && count !== 1 ? UNIT_PLURALS[locale] : undefined;
    return (plural ?? UNIT_WORDS[locale] ?? UNIT_WORDS.fa!)[i]!;
  }
  return unit;
}

/**
 * شکلِ جمع پس از عدد — فارسی، ترکی، عربی و کردی پس از عدد مفرد می‌مانند («۲۵ ساعت»، «25 saat»).
 * ⚠️ عربی جمعِ پیچیده (مثنی/جمع/تمییز) دارد؛ مفرد برای نمایشِ «عدد + واحد» پذیرفتنی‌تر از جمعِ غلط است.
 */
const UNIT_PLURALS: Record<string, [string, string, string, string]> = {
  en: ['hours', 'meetings', 'tasks', 'pages'],
  de: ['Stunden', 'Meetings', 'Aufgaben', 'Seiten'],
  fr: ['heures', 'réunions', 'tâches', 'pages'],
  es: ['horas', 'reuniones', 'tareas', 'páginas'],
  pt: ['horas', 'reuniões', 'tarefas', 'páginas'],
};
