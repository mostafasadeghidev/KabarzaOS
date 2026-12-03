/**
 * دروازهٔ خبرِ «پیامِ تازه» در خطِ زنده (`/api/live`).
 *
 * ⚠️ پیش از این خبرِ `m` (شمارهٔ گفتگو) به **همهٔ** اتصال‌ها می‌رفت: هر کاربری می‌فهمید
 * در کدام گفتگوها و چه وقت پیام رد و بدل می‌شود (فراداده‌ای که حقش را نداشت) و هر مرورگر
 * با هر پیامِ هر کس نبض می‌زد. حالا هر اتصال فقط خبرِ گفتگویی را می‌گیرد که خودش می‌تواند
 * بخواند — و برای اینکه هر پیام یک کوئری نشود، جوابِ «عضو هست/نیست» کوتاه‌مدت نگه داشته
 * می‌شود.
 *
 * ⚠️ تابعِ سنجش تزریق می‌شود تا این منطق بی دیتابیس آزموده شود.
 */
export interface ThreadGate {
  /** این کاربر خبرِ این گفتگو را بگیرد؟ */
  allows(threadId: number): Promise<boolean>;
}

/** مدتِ اعتبارِ یک جواب — عضویتِ گروه زنده است، پس کوتاه. */
export const GATE_TTL_MS = 30_000;
/** سقفِ گفتگوهای نگه‌داشته برای یک اتصال — حافظه بی‌حد بزرگ نشود. */
export const GATE_MAX_ENTRIES = 500;

export function createThreadGate(
  check: (threadId: number) => Promise<boolean>,
  opts: { ttlMs?: number; maxEntries?: number; now?: () => number } = {},
): ThreadGate {
  const ttl = opts.ttlMs ?? GATE_TTL_MS;
  const max = opts.maxEntries ?? GATE_MAX_ENTRIES;
  const now = opts.now ?? Date.now;
  const cache = new Map<number, { ok: boolean; at: number }>();
  /** سنجشِ در جریان — چند خبرِ پشتِ‌سرِهم از یک گفتگو یک کوئری می‌شوند. */
  const inflight = new Map<number, Promise<boolean>>();

  return {
    async allows(threadId) {
      if (!Number.isInteger(threadId) || threadId <= 0) return false;
      const hit = cache.get(threadId);
      if (hit && now() - hit.at < ttl) return hit.ok;
      const running = inflight.get(threadId);
      if (running) return running;
      const p = check(threadId)
        .catch(() => false) // خطا ← خبر نمی‌رود (محافظه‌کارانه).
        .then((ok) => {
          if (cache.size >= max) cache.delete(cache.keys().next().value as number);
          cache.set(threadId, { ok, at: now() });
          return ok;
        })
        .finally(() => { inflight.delete(threadId); });
      inflight.set(threadId, p);
      return p;
    },
  };
}
