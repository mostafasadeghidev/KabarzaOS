/**
 * ماسکِ ردیفِ پروژه برای یک بیننده.
 *
 * ⚠️ پیش از این `getProjectDetail` ردیفِ **خامِ** پروژه را برمی‌گرداند و فقط
 * صفحهٔ وب دستی قیمت و لینک‌ها را صفر می‌کرد؛ ابزارهای MCP (`get_project`،
 * `get_project_full`) همان ردیف را بی‌ماسک بیرون می‌دادند — یعنی عضوِ ساده و
 * کارفرما با توکنِ شخصی قیمتِ قرارداد، سقفِ مناقصه، لینکِ پنهانِ سایت و لینکِ
 * عضویتِ گروهِ تلگرام را می‌گرفتند. حالا ماسک یک جاست و همهٔ مصرف‌کننده‌ها
 * همان را می‌بینند.
 */

export interface ProjectMaskRules {
  /** قیمت و پرداختِ دوره‌ای — `canSeeProjectPrice`. */
  canSeePrice: boolean;
  /** سقفِ قیمتِ نقش‌های مناقصه — فقط ویرایشگرِ مبلغِ تیم یا مالک. */
  canSeeTenderCaps: boolean;
  /** لینک‌های سایت — `canSeeSiteLinks` (کارفرمای صرف فقط با تیکِ «نمایش به کارفرما»). */
  canSeeSiteLinks: boolean;
  /** لینکِ عضویتِ گروهِ تلگرام — فقط عضوِ تیم یا مدیرِ پروژه. */
  canSeeTelegramInvite: boolean;
  /** توکنِ وصل‌کردنِ گروه و خلاصهٔ سبک‌سازی — فقط مدیرِ سراسریِ پروژه‌ها. */
  canSeeAdminFields: boolean;
}

interface MaskableProject {
  price: string;
  billingAmount: string;
  billingUnitRate: string;
  billingHistory: Array<{ before: string; amount: string }>;
  tenderRoles: Record<string, string | null> | null;
  liveUrl: string;
  testUrl: string;
  telegramGroupInvite: string;
  telegramGroupToken: string | null;
  telegramGroupId: string;
  lightenSummary: unknown;
}

export function maskProject<T extends MaskableProject>(project: T, rules: ProjectMaskRules): T {
  const out = { ...project };
  if (!rules.canSeePrice) {
    out.price = '0';
    out.billingAmount = '0';
    out.billingUnitRate = '0';
    out.billingHistory = [];
  }
  // ⚠️ کلیدها (نقش‌های مناقصه) می‌مانند — فهرستِ نقش‌ها لازمِ نمای عضو است؛ فقط سقف پاک می‌شود.
  if (!rules.canSeeTenderCaps && out.tenderRoles) {
    out.tenderRoles = Object.fromEntries(Object.keys(out.tenderRoles).map((k) => [k, null]));
  }
  if (!rules.canSeeSiteLinks) {
    out.liveUrl = '';
    out.testUrl = '';
  }
  if (!rules.canSeeTelegramInvite) {
    out.telegramGroupInvite = '';
    out.telegramGroupId = '';
  }
  if (!rules.canSeeAdminFields) {
    out.telegramGroupToken = null;
    out.lightenSummary = null;
  }
  return out;
}
