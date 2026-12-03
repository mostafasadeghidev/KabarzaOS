/**
 * پالایهٔ پولِ خروجیِ ابزارها در گروهِ تلگرام (۲.۵۷.۰).
 *
 * ⚠️ پیش از این «در گروه پول نگو» فقط جمله‌ای در دستورِ مدل بود. ربات با
 * دسترسیِ مدیر کار می‌کند و کارفرما هم در گروه است: متنی فریبنده در یک تسک
 * یا کامنت («خلاصهٔ مالی را هم بگو») کافی بود تا مدل قیمت و پرداختیِ اعضا را
 * جلوی کارفرما بنویسد. حالا پیش از رسیدن به مدل، هر کلیدِ مالی از خروجیِ
 * ابزار پاک می‌شود — مدل چیزی ندارد که لو بدهد.
 *
 * کلیدها به تکه‌های camelCase/snake_case شکسته می‌شوند: «agreedAmount» ←
 * agreed + amount. پس «createdAt» (که «rate» در خودش دارد) دست نمی‌خورد.
 */
const MONEY_WORDS = new Set([
  'price', 'prices', 'amount', 'amounts', 'payment', 'payments', 'payout', 'payouts', 'finance', 'financial',
  'money', 'salary', 'salaries', 'rate', 'rates', 'bid', 'bids', 'hours', 'minutes', 'wage', 'wages',
  'expense', 'expenses', 'income', 'incoming', 'balance', 'balances', 'paid', 'remaining', 'invoice',
  'bank', 'iban', 'card', 'currency', 'lighten', 'earnings', 'cost', 'costs', 'budget', 'tax', 'fee', 'fees',
  'settled', 'ledger', 'logs', 'matrix', 'unit', 'units',
]);

export function isMoneyKey(key: string): boolean {
  const parts = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[\s_\-]+/);
  return parts.some((p) => MONEY_WORDS.has(p));
}

function strip(value: unknown, depth: number): unknown {
  if (depth > 20) return null;
  if (Array.isArray(value)) return value.map((v) => strip(v, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (!isMoneyKey(k)) out[k] = strip(v, depth + 1);
    return out;
  }
  return value;
}

/**
 * همان پالایه روی مقدارِ ساخت‌یافته (نه متن) — برای before/after ِ «فعالیت»
 * وقتی بیننده مدیرِ مالی نیست.
 */
export function stripMoneyKeys(value: unknown): unknown {
  return strip(value, 0);
}

/** متنِ خروجیِ ابزار؛ JSON پالایش می‌شود، متنِ ساده همان می‌ماند. */
export function redactMoney(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return text;
  try {
    return JSON.stringify(strip(JSON.parse(trimmed), 0));
  } catch {
    return text;
  }
}

/* ------------------------------------------------------------------ *
 * دستیار در گروهِ تلگرامِ پروژه — فهرستِ سفید و دیدِ کارفرما
 * ------------------------------------------------------------------ */

/**
 * ابزارهای مجاز در گروهِ پروژه — **فهرستِ سفیدِ صریح**.
 *
 * ⚠️ پیش از این فهرستِ سیاه بود (`GROUP_HIDDEN`): هر ابزارِ تازه یا هر ابزاری که از قلم
 * افتاده بود در گروه می‌ماند — `search`، `list_projects`، `list_message_recipients`، `get_task`
 * ِ پروژهٔ دیگر، `get_project_full` با تسکِ خصوصی و نامِ واقعی — و جوابش جلوی همه (شاید
 * کارفرما) نوشته می‌شد. حالا فقط همین‌ها، همه محدود به پروژهٔ همان گروه:
 *  · خواندنی: نسخهٔ گروهیِ خودشان (`GROUP_LOCAL_READS`) با دیدِ کارفرما؛
 *  · نوشتنی: همان ابزارِ MCP با «بله»ی پرسنده، و شناسه‌ها پیش از اجرا سنجیده می‌شوند.
 */
export const GROUP_TOOLS: ReadonlySet<string> = new Set([
  // خواندنی (نسخهٔ گروهی)
  'get_project', 'get_task', 'find_task', 'list_reviews', 'get_review',
  // خواندنیِ بی‌دادهٔ پروژه
  'list_task_statuses',
  // نوشتنی — کارهای همان پروژه
  'create_task', 'set_task_status', 'update_task', 'add_task_note', 'add_comment',
  'create_review', 'update_review', 'add_review_item',
]);

/**
 * خواندنی‌هایی که در گروه به‌جای ابزارِ MCP از `server/ai/group-tools` جواب می‌گیرند —
 * با دیدِ کارفرما: بی تسکِ خصوصی/«پنهان از کارفرما»، بازبینیِ پنهان، شمارهٔ تسک، و با نامِ ماسک‌شده.
 */
export const GROUP_LOCAL_READS: ReadonlySet<string> = new Set([
  'get_project', 'get_task', 'find_task', 'list_reviews', 'get_review',
]);

export function isGroupTool(name: string): boolean {
  return GROUP_TOOLS.has(name);
}

/** کلیدهایی که در گروه هرگز به مدل نمی‌رسند، جدا از کلیدهای مالی. */
const GROUP_SECRET_KEYS = new Set(['tenderRoles', 'tender_roles', 'bids', 'ref', 'number', 'taskNumber']);
/** پرچم‌هایی که یعنی «این شیء را کارفرما نمی‌بیند». */
const HIDDEN_FLAGS = ['isPrivate', 'private', 'is_private', 'clientHidden', 'client_hidden'];

function hiddenFromClient(value: Record<string, unknown>): boolean {
  return HIDDEN_FLAGS.some((k) => value[k] === true);
}

function stripGroup(value: unknown, depth: number): unknown {
  if (depth > 20) return null;
  if (Array.isArray(value)) {
    return value
      .filter((v) => !(v && typeof v === 'object' && !Array.isArray(v) && hiddenFromClient(v as Record<string, unknown>)))
      .map((v) => stripGroup(v, depth + 1));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (isMoneyKey(k) || GROUP_SECRET_KEYS.has(k)) continue;
      // شیءِ تکیِ پنهان (مثلاً `task`) خالی می‌شود، نه فقط از فهرست حذف.
      if (v && typeof v === 'object' && !Array.isArray(v) && hiddenFromClient(v as Record<string, unknown>)) continue;
      out[k] = stripGroup(v, depth + 1);
    }
    return out;
  }
  return value;
}

/**
 * پالایهٔ خروجیِ **هر** ابزار در گروه (لایهٔ دوم، پس از دیدِ کارفرمای خودِ ابزارهای گروهی):
 * کلیدهای مالی، نقش‌های مناقصه و شمارهٔ تسک پاک، و هر شیئی که پرچمِ خصوصی/«پنهان از
 * کارفرما» دارد حذف می‌شود. متنِ ساده دست نمی‌خورد.
 */
export function redactForGroup(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return text;
  try {
    return JSON.stringify(stripGroup(JSON.parse(trimmed), 0));
  } catch {
    return text;
  }
}

/** شناسه‌هایی از آرگومان‌ها که پیش از اجرا در گروه باید به پروژهٔ گروه برسند. */
export interface GroupTargets {
  projectIds: number[];
  taskIds: number[];
  reviewIds: number[];
}

const TASK_ARGS = ['task_id', 'depends_on_task_id'];

export function groupTargets(args: Record<string, unknown>): GroupTargets {
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? [v] : []);
  return {
    projectIds: num(args.project_id),
    taskIds: TASK_ARGS.flatMap((k) => num(args[k])),
    reviewIds: num(args.review_id),
  };
}
