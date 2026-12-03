import { describe, expect, it } from 'vitest';
import { createThreadGate } from './live-gate';

describe('دروازهٔ خبرِ پیام در خطِ زنده', () => {
  it('فقط گفتگوی دیدنی را رد می‌کند و جواب را کش می‌کند', async () => {
    const calls: number[] = [];
    let t = 0;
    const gate = createThreadGate(async (id) => { calls.push(id); return id === 7; }, { ttlMs: 1000, now: () => t });
    expect(await gate.allows(7)).toBe(true);
    expect(await gate.allows(8)).toBe(false);
    expect(await gate.allows(7)).toBe(true);
    expect(calls).toEqual([7, 8]);
    t = 1500; // پس از انقضا دوباره سنجیده می‌شود (عضویتِ گروه زنده است).
    expect(await gate.allows(7)).toBe(true);
    expect(calls).toEqual([7, 8, 7]);
  });

  it('چند خبرِ هم‌زمان از یک گفتگو یک سنجش‌اند', async () => {
    let n = 0;
    const gate = createThreadGate(async () => { n++; await new Promise((r) => setTimeout(r, 5)); return true; });
    await Promise.all([gate.allows(3), gate.allows(3), gate.allows(3)]);
    expect(n).toBe(1);
  });

  it('خطای سنجش و شناسهٔ نامعتبر یعنی «نه»', async () => {
    const gate = createThreadGate(async () => { throw new Error('db'); });
    expect(await gate.allows(5)).toBe(false);
    expect(await gate.allows(0)).toBe(false);
    expect(await gate.allows(Number.NaN)).toBe(false);
  });

  it('حافظه از سقف بیشتر نمی‌شود', async () => {
    const seen: number[] = [];
    const gate = createThreadGate(async (id) => { seen.push(id); return true; }, { maxEntries: 2 });
    await gate.allows(1); await gate.allows(2); await gate.allows(3);
    await gate.allows(1); // ۱ بیرون رفته بود ← دوباره سنجیده می‌شود
    expect(seen).toEqual([1, 2, 3, 1]);
  });
});
