import { describe, it, expect } from 'vitest';
import { redactUrls, withVideoSlot } from './media';
import { capMedia, type MediaItem } from './agent';

/** مهارِ پردازشِ رسانه (۳.۲۷.۰، ممیزیِ ربات). */

const item = (id: string, mb: number): MediaItem => ({ id, name: id, mime: 'image/jpeg', bytes: new Uint8Array(mb * 1024 * 1024) });

describe('صفِ ویدیو', () => {
  it('هم‌زمان دو کار؛ سومی در صف می‌ماند و از هر کاربر یکی', async () => {
    const release: Array<() => void> = [];
    const job = () => new Promise<string>((r) => release.push(() => r('done')));
    let queued = 0;
    const a = withVideoSlot(1, job);
    const b = withVideoSlot(2, job);
    const c = withVideoSlot(3, job, async () => { queued++; });
    // همان کاربرِ ۱ تا کارش تمام نشده کارِ دوم نمی‌گیرد.
    expect(await withVideoSlot(1, job)).toEqual({ ok: false });
    await new Promise((r) => setTimeout(r, 0));
    expect(release).toHaveLength(2);
    expect(queued).toBe(1);
    release[0]!();
    expect(await a).toEqual({ ok: true, value: 'done' });
    await new Promise((r) => setTimeout(r, 0));
    expect(release).toHaveLength(3);
    release[1]!();
    release[2]!();
    expect(await b).toEqual({ ok: true, value: 'done' });
    expect(await c).toEqual({ ok: true, value: 'done' });
    // پس از پایان، کاربرِ ۱ دوباره می‌تواند.
    expect(await withVideoSlot(1, async () => 'again')).toEqual({ ok: true, value: 'again' });
  });

  it('شکستِ کار جای صف را آزاد می‌کند', async () => {
    await expect(withVideoSlot(9, async () => { throw new Error('x'); })).rejects.toThrow('x');
    expect(await withVideoSlot(9, async () => 1)).toEqual({ ok: true, value: 1 });
  });
});

describe('لاگ و حافظه', () => {
  it('نشانیِ امضاشده بی پارامتر در لاگ می‌آید', () => {
    expect(redactUrls('failed https://cdn.loom.com/v/a.mp4?Policy=abc&Signature=xyz end'))
      .toBe('failed https://cdn.loom.com/v/a.mp4?… end');
  });

  it('رسانهٔ گفت‌وگو تا ۲۵ مگابایت؛ کهنه‌ترها اول کنار می‌روند', () => {
    const kept = capMedia([item('old', 10), item('mid', 10), item('new', 10)]);
    expect(kept.map((m) => m.id)).toEqual(['mid', 'new']);
    expect(capMedia(Array.from({ length: 50 }, (_, i) => ({ ...item(`f${i}`, 0) })))).toHaveLength(40);
  });
});
