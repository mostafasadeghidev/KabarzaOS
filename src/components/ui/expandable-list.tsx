'use client';

import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { useT } from '@/i18n/client';
import { cn } from '@/lib/utils';

/**
 * فهرستِ جمع‌شونده (۳.۸.۰) — کارت‌های داشبورد (ریسک و نیازمندِ توجه) بلند نشوند.
 *
 * چند موردِ اول دیده می‌شوند، ردیفِ بعدی زیرِ یک محوشدگیِ نرم (mask + کمی blur) پیدا
 * می‌ماند تا معلوم باشد ادامه دارد، و «مشاهدهٔ بیشتر» قاب را با حرکتِ نرم باز می‌کند.
 *
 * ⚠️ همهٔ ردیف‌ها همیشه رندر می‌شوند (فقط ارتفاع بریده می‌شود)، نه slice: لینک‌ها برای
 * جستجوی صفحه و صفحه‌خوان هم هستند و باز شدن بی رفت‌وبرگشت به سرور است.
 * ⚠️ ارتفاعِ بسته از خودِ ردیف‌ها سنجیده می‌شود (پایینِ ردیفِ limit+۱)، پس با فونت، زبان
 * و ردیفِ دوخطی هم درست است. سنجش با getBoundingClientRect است، نه offsetTop: offsetParent ِ
 * ردیف و فهرست همیشه یکی نیست و قابِ بسته گاهی تا ته باز می‌ماند.
 *
 * «مشاهدهٔ بیشتر» همه‌جا خودِ کارت را بلند می‌کند (۳.۲۹.۰، به خواستِ کاربر) — مثلِ «ثبتِ دستی» ِ کارتِ
 * ساعت: کارت‌های زیرین پایین می‌روند و با «نمایش کمتر» همه چیز برمی‌گردد. پیش از این در شبکهٔ داشبورد
 * کارت ثابت می‌ماند و فهرست داخلِ خودش اسکرول می‌خورد.
 * در شبکهٔ داشبورد فقط یک فهرست باز می‌ماند (۳.۳۰.۰): باز شدنِ یکی قبلی را جمع می‌کند و خودِ شبکه جای
 * کارتِ تازه را روی صفحه ثابت نگه می‌دارد (dashboard-grid.tsx، EXPAND_EVENT) تا صفحه زیرِ دستِ کاربر نپرد.
 * `inPlace` = کارتِ شبکهٔ داشبورد: قدِ ثابتِ کاربر را می‌فهمد و فوکوس روی ردیفِ پنهان بازش می‌کند.
 *
 * سرگروه (`<li data-group-head>`، مثلِ سرِ روز یا نامِ پروژه): در شمارش و limit حساب نمی‌شود — فهرستِ
 * گروه‌دار را تخت بنویسید (سرگروه و ردیف‌ها هم‌سطح) تا «مشاهدهٔ بیشتر» ردیف‌ها را بشمارد، نه گروه‌ها.
 *
 * حالتِ «پر کردن» (`ExpandFillProvider`، کارتی با قدِ ثابتِ کاربر): فهرست هر جایی که در کارت مانده
 * می‌گیرد و هر چه جا نشد پشتِ «مشاهدهٔ بیشتر» می‌رود — شمارِ ردیف‌ها از قدِ کارت می‌آید، نه از limit.
 * باز که شد، قاعدهٔ `:has([data-expandable='open'])` در globals.css قدِ ثابتِ کارت را آزاد می‌کند.
 */

const FillCtx = React.createContext(false);
/** کارتی که قدش ثابت است: فهرست‌های داخلش جای باقی‌مانده را پر می‌کنند. */
export function ExpandFillProvider({ fill, children }: { fill: boolean; children: React.ReactNode }) {
  return <FillCtx.Provider value={fill}>{children}</FillCtx.Provider>;
}
/** آیا این تکه داخلِ کارتی با قدِ ثابت است؟ (برای فهرست‌هایی که خودشان اسکرول دارند، مثلِ صندوق.) */
export function useExpandFill() {
  return React.useContext(FillCtx);
}

/** باز شدنِ یک فهرستِ داشبورد — `detail` همان `<ul>` است. بقیه جمع می‌شوند و شبکه جایش را نگه می‌دارد. */
export const EXPAND_EVENT = 'kz-expandable-open';
/** زمانِ بلند و کوتاه شدنِ فهرست (همان `duration-300` ِ پایین). */
export const GROW_MS = 300;
/** جای سربرگِ چسبانِ بالای صفحه (پیکسل). */
const HEADER = 72;

export function ExpandableList({
  children,
  limit = 5,
  inPlace = false,
  className,
  listRef,
  listProps,
}: {
  children: React.ReactNode;
  limit?: number;
  /** کارت‌های شبکهٔ داشبورد — قدِ ثابتِ کاربر و باز شدن با فوکوس. */
  inPlace?: boolean;
  className?: string;
  /** دسترسی به خودِ ul (مثلاً میان‌برهای صفحه‌کلیدِ صندوق). */
  listRef?: React.RefObject<HTMLUListElement | null>;
  /** ویژگی‌های data-* روی ul. */
  listProps?: Record<`data-${string}`, string | boolean>;
}) {
  const t = useT();
  const fill = React.useContext(FillCtx) && inPlace;
  const items = React.Children.toArray(children);
  const isHead = (x: React.ReactNode) => React.isValidElement<Record<string, unknown>>(x) && !!x.props['data-group-head'];
  const rowCount = items.filter((x) => !isHead(x)).length;
  // اندیسِ (در items) ِ اولین ردیفِ بیرون از limit — سرگروه‌ها شمرده نمی‌شوند.
  let cut = items.length;
  for (let i = 0, n = 0; i < items.length; i++) {
    if (isHead(items[i])) continue;
    if (n++ === limit) { cut = i; break; }
  }
  const ref = React.useRef<HTMLUListElement>(null);
  const setRef = (el: HTMLUListElement | null) => {
    ref.current = el;
    if (listRef) listRef.current = el;
  };
  const [open, setOpen] = React.useState(false);
  /**
   * قدِ ثابت: max-height ِ فهرست هنگامِ بلند و کوتاه شدن. قدِ بستهٔ این حالت از کارت می‌آید، نه از عدد؛
   * پس پیش از باز شدن سنجیده می‌شود تا حرکت از همان‌جا شروع و به همان‌جا ختم شود.
   */
  const [grow, setGrow] = React.useState<number | undefined>(undefined);
  const shut = React.useRef(0);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  React.useEffect(() => () => clearTimeout(timer.current), []);
  /** closed: قدِ بسته (حالتِ limit)؛ hidden: شمارِ ردیف‌هایی که کامل دیده نمی‌شوند؛ firstHidden: جای اولین‌شان. */
  const [m, setM] = React.useState<{ shown: number; closed: number; full: number; hidden: number; firstHidden: number } | null>(null);

  React.useLayoutEffect(() => {
    const ul = ref.current;
    if (!ul) return;
    const measure = () => {
      const top = ul.getBoundingClientRect().top - ul.scrollTop;
      const rows = [...ul.children] as HTMLElement[];
      if (rows.length === 0 || rows[0]!.offsetHeight === 0) return; // هنوز کشیده نشده؛ ResizeObserver بعداً
      const rel = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return { top: r.top - top, bottom: r.bottom - top, h: r.height }; };
      let closed = ul.scrollHeight;
      if (!fill && cut < rows.length) {
        const peek = rel(rows[cut]!);
        // تا نیمهٔ ردیفِ «بعدی» — همان که محو می‌شود.
        closed = peek.top + peek.h * 0.6;
      }
      // در حالتِ پر کردن، لبهٔ دیدنی همان قدِ فعلیِ قاب است.
      const edge = fill ? ul.clientHeight : closed;
      let hidden = 0;
      let firstHidden = -1;
      for (const r of rows) {
        const b = rel(r);
        if (b.bottom > edge + 1) {
          if (!r.hasAttribute('data-group-head')) hidden++;
          if (firstHidden < 0) firstHidden = b.top;
        }
      }
      setM({ shown: ul.clientHeight, closed, full: ul.scrollHeight, hidden, firstHidden: Math.max(0, firstHidden) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(ul);
    for (const c of ul.children) ro.observe(c);
    return () => ro.disconnect();
    // `open`: پس از بسته شدن پیش از نقاشی دوباره سنجیده می‌شود، وگرنه دکمه یک لحظه غیب می‌شد.
  }, [fill, cut, items.length, open]);

  // ⚠️ پیش از `return` ِ زودهنگامِ پایین؛ تابعِ جمع کردن هر رندر در ref تازه می‌شود.
  const quietCollapse = React.useRef<() => void>(() => {});
  React.useEffect(() => {
    if (!inPlace) return;
    const onOther = (e: Event) => {
      if ((e as CustomEvent<HTMLUListElement>).detail !== ref.current) quietCollapse.current();
    };
    window.addEventListener(EXPAND_EVENT, onOther);
    return () => window.removeEventListener(EXPAND_EVENT, onOther);
  }, [inPlace]);

  const overflowing = fill ? (m?.hidden ?? 0) > 0 || open : rowCount > limit;
  if (!fill && !overflowing) return <ul ref={setRef} {...listProps} className={className}>{children}</ul>;

  const collapsed = !open;
  const expand = () => {
    clearTimeout(timer.current);
    const ul = ref.current;
    if (inPlace && ul) window.dispatchEvent(new CustomEvent(EXPAND_EVENT, { detail: ul }));
    if (fill && ul) {
      if (!open) shut.current = ul.clientHeight;
      setGrow(shut.current);
      requestAnimationFrame(() => requestAnimationFrame(() => setGrow(ul.scrollHeight)));
      // پس از حرکت سقف برداشته می‌شود تا ردیفِ تازه یا دوخطی شدن بریده نشود.
      timer.current = setTimeout(() => setGrow(undefined), GROW_MS + 60);
    }
    setOpen(true);
  };
  /** `quiet`: خودکار، چون کارتِ دیگری باز شد — صفحه را سراغِ این کارت نمی‌برد. */
  const collapse = (quiet = false) => {
    clearTimeout(timer.current);
    const ul = ref.current;
    // کارت که کوتاه شد، اگر بالایش زیرِ سربرگِ چسبان مانده باشد به دید برمی‌گردد (پس از نشستنِ چیدمان).
    const back = () => quiet || requestAnimationFrame(() => requestAnimationFrame(() => {
      const top = (ul?.closest('.kz-card, [data-slot="card"], section') ?? ul)?.getBoundingClientRect().top ?? HEADER;
      if (top < HEADER) window.scrollBy({ top: top - HEADER, behavior: 'smooth' });
    }));
    if (!fill || !ul) { setOpen(false); timer.current = setTimeout(back, GROW_MS + 60); return; }
    setGrow(ul.scrollHeight);
    requestAnimationFrame(() => requestAnimationFrame(() => setGrow(shut.current)));
    // ⚠️ `open` تا پایانِ حرکت می‌ماند: با بسته شدن، کارت همان لحظه به قدِ ثابت می‌پرید.
    timer.current = setTimeout(() => { setOpen(false); setGrow(undefined); back(); }, GROW_MS + 60);
  };
  const toggle = () => (collapsed ? expand() : collapse());
  quietCollapse.current = () => { if (open) collapse(true); };

  const maxHeight = fill
    ? grow
    : m
      ? (collapsed ? m.closed : m.full)
      : `${(limit + 0.6) * 1.625}rem`; // پیش از سنجش: تخمینِ ردیفِ ۲۶px ِ RiskList، تا صفحه نپرد.
  const hiddenCount = m && (fill || m.hidden > 0) ? m.hidden : rowCount - limit;

  return (
    <div className={cn('grid gap-2', fill && (open ? 'flex flex-none flex-col' : 'flex min-h-0 flex-1 flex-col'))}>
      <ul
        ref={setRef}
        {...listProps}
        data-expandable={collapsed ? 'closed' : 'open'}
        // درجا: فوکوس (Tab یا میان‌برِ صفحه‌کلید) روی ردیفِ پنهان، فهرست را باز می‌کند.
        onFocus={inPlace && collapsed ? (e) => {
          const ul = ref.current;
          if (!ul || e.target === ul) return;
          if (e.target.getBoundingClientRect().bottom > ul.getBoundingClientRect().bottom + 1) {
            expand();
          }
        } : undefined}
        className={cn(
          'overflow-hidden',
          // ⚠️ `content-start`: در حالتِ پر کردن فهرست تا تهِ کارت کش می‌آید و ردیف‌های grid
          // به‌طورِ پیش‌فرض فضای خالی را بینِ خودشان پخش می‌کنند (دو نامِ «آنلاین اکنون» با فاصلهٔ زیاد).
          fill && (open ? 'flex-none content-start' : 'min-h-0 flex-1 content-start'),
          (!fill || open) && 'transition-[max-height] duration-300 ease-out motion-reduce:transition-none',
          // ردیفِ grid به‌طورِ پیش‌فرض از محتوایش کوچک‌تر نمی‌شود و قابِ overflow-hidden لبه‌اش را می‌بُرد.
          '[&>li]:min-w-0',
          // انتهای قابِ بسته محو می‌شود تا معلوم باشد فهرست ادامه دارد.
          collapsed && overflowing && '[mask-image:linear-gradient(to_bottom,#000_calc(100%-2.75rem),transparent)]',
          className,
        )}
        style={{ maxHeight, '--kz-list-h': fill && collapsed && m ? `${m.shown}px` : undefined } as React.CSSProperties}
      >
        {items.map((item, i) =>
          // ردیف‌های پنهان کمی تار، کنارِ محوشدگی — «متنِ انتها بلور» (فقط حالتِ limit).
          !fill && i >= cut && React.isValidElement<{ className?: string }>(item)
            ? React.cloneElement(item as React.ReactElement<{ className?: string; inert?: boolean }>, {
              className: cn(item.props.className, 'transition-[filter] duration-300', collapsed && 'blur-[1.5px]'),
              // ردیفِ پنهان با Tab یا صفحه‌خوان گرفته نشود (پیوندِ زیرِ محوشدگی). درجا: نه —
              // آنجا فوکوس فهرست را باز می‌کند (میان‌برِ j/k ِ صندوق).
              inert: (collapsed && !inPlace) || undefined,
            })
            : item)}
      </ul>
      {overflowing && (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          className="inline-flex shrink-0 items-center gap-1 justify-self-start self-start rounded-md text-xs font-medium text-primary hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {open ? t('نمایش کمتر') : t('مشاهدهٔ بیشتر ({n})', { n: hiddenCount })}
          <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
        </button>
      )}
    </div>
  );
}
