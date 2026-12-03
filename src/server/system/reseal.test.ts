import { afterEach, describe, expect, it, vi } from 'vitest';

// فقط تابعِ خالصِ JSON آزموده می‌شود؛ اتصالِ دیتابیس لازم نیست.
vi.mock('@/db/client', () => ({ db: {} }));

const { resealJson } = await import('./reseal');
const { open, seal } = await import('@/server/ai/secret-box');

afterEach(() => vi.unstubAllEnvs());

describe('بازمُهرِ تنظیماتِ JSON', () => {
  it('هر رشتهٔ مُهرِ قدیم در هر عمقی ← v2؛ بقیه دست‌نخورده', () => {
    vi.stubEnv('SESSION_SECRET', 'session-secret-0123456789abcdef0123456789');
    vi.stubEnv('DATA_KEY', '');
    const raw = JSON.stringify({ host: 'smtp.example.com', passwordSealed: seal('p1'), nested: [{ token: seal('t2') }], note: 'v1.not.sealed!' });
    vi.stubEnv('DATA_KEY', 'data-key-0123456789abcdef0123456789abcdef');
    const r = resealJson(raw)!;
    expect(r.changed).toBe(2);
    const out = JSON.parse(r.value);
    expect(out.host).toBe('smtp.example.com');
    expect(out.note).toBe('v1.not.sealed!');
    expect(out.passwordSealed).toMatch(/^v2:/);
    expect(open(out.passwordSealed)).toBe('p1');
    expect(open(out.nested[0].token)).toBe('t2');
    // بارِ دوم کاری نمی‌ماند.
    expect(resealJson(r.value)!.changed).toBe(0);
  });

  it('JSON ِ خراب ← null (ردیف دست نمی‌خورد)', () => {
    expect(resealJson('{not json')).toBeNull();
  });
});
