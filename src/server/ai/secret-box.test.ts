import { afterEach, describe, it, expect, vi } from 'vitest';
import { currentDataKey, looksSealed, open, resealed, seal } from './secret-box';

const SESSION = 'session-secret-0123456789abcdef0123456789';
const DATA = 'data-key-0123456789abcdef0123456789abcdef';

afterEach(() => vi.unstubAllEnvs());

describe('رمزگذاریِ کلید', () => {
  it('رفت و برگشت؛ هر بار متنِ رمزِ تازه', () => {
    const a = seal('sk-secret');
    expect(a).not.toContain('sk-secret');
    expect(seal('sk-secret')).not.toBe(a);
    expect(open(a)).toBe('sk-secret');
  });

  it('دست‌کاری‌شده یا خراب ← null', () => {
    vi.stubEnv('DATA_KEY', '');
    const [v, iv, tag, body] = seal('sk-secret').split('.');
    const flipped = body!.slice(0, -2) + (body!.endsWith('A') ? 'BB' : 'AA');
    expect(open([v, iv, tag, flipped].join('.'))).toBeNull();
    expect(open('garbage')).toBeNull();
  });
});

describe('DATA_KEY (v2)', () => {
  it('با DATA_KEY قالبِ v2 با شناسهٔ کلید', () => {
    vi.stubEnv('SESSION_SECRET', SESSION);
    vi.stubEnv('DATA_KEY', DATA);
    const s = seal('smtp-pass');
    expect(s).toMatch(/^v2:[0-9a-f]{8}:/);
    expect(s.split(':')[1]).toBe(currentDataKey()!.id);
    expect(looksSealed(s)).toBe(true);
    expect(open(s)).toBe('smtp-pass');
  });

  it('مُهرِ قدیم (v1 از SESSION_SECRET) پس از آمدنِ DATA_KEY هم باز می‌شود', () => {
    vi.stubEnv('SESSION_SECRET', SESSION);
    vi.stubEnv('DATA_KEY', '');
    const old = seal('legacy');
    expect(old.startsWith('v1.')).toBe(true);
    vi.stubEnv('DATA_KEY', DATA);
    expect(open(old)).toBe('legacy');
  });

  it('عوض‌شدنِ SESSION_SECRET مُهرِ v2 را از کار نمی‌اندازد', () => {
    vi.stubEnv('SESSION_SECRET', SESSION);
    vi.stubEnv('DATA_KEY', DATA);
    const s = seal('kept');
    vi.stubEnv('SESSION_SECRET', 'another-session-secret-0123456789abcdef');
    expect(open(s)).toBe('kept');
  });

  it('کلیدِ دیگر یا دست‌کاری ← null', () => {
    vi.stubEnv('SESSION_SECRET', SESSION);
    vi.stubEnv('DATA_KEY', DATA);
    const s = seal('x');
    const parts = s.split(':');
    parts[4] = parts[4]!.slice(0, -2) + (parts[4]!.endsWith('A') ? 'BB' : 'AA');
    expect(open(parts.join(':'))).toBeNull();
    vi.stubEnv('DATA_KEY', 'another-data-key-0123456789abcdef01234567');
    expect(open(s)).toBeNull();
    vi.stubEnv('DATA_KEY', '');
    expect(open(s)).toBeNull();
  });

  it('resealed: v1 ← v2؛ v2 ِ همین کلید بی‌تغییر؛ ناخوانا دست‌نخورده', () => {
    vi.stubEnv('SESSION_SECRET', SESSION);
    vi.stubEnv('DATA_KEY', '');
    const old = seal('token');
    expect(resealed(old)).toBeNull(); // بی DATA_KEY کاری نمی‌کند
    vi.stubEnv('DATA_KEY', DATA);
    const next = resealed(old)!;
    expect(next).toMatch(/^v2:/);
    expect(open(next)).toBe('token');
    expect(resealed(next)).toBeNull();
    expect(resealed('v1.aaaa.bbbb.cccc')).toBeNull();
    expect(resealed('not sealed')).toBeNull();
  });
});
