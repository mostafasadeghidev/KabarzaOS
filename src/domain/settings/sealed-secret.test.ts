import { describe, expect, it } from 'vitest';
import { looksSealed, openSecret, sealSecret } from './sealed-secret';

// مُهرِ ساختگی با همان شکلِ `secret-box`.
const seal = (p: string) => `v1.aaaa.bbbb.${Buffer.from(p).toString('base64url')}`;
const open = (s: string) => {
  const body = s.split('.')[3];
  return body === 'bad' ? null : Buffer.from(body ?? '', 'base64url').toString('utf8');
};

describe('رازِ مُهرشده در scheduler_stamps', () => {
  it('توکنِ ربات و کلیدِ VAPID شکلِ مُهر ندارند', () => {
    expect(looksSealed('123456789:AAH-abcdefghijklmnopqrstuvwxyz012345')).toBe(false);
    expect(looksSealed('Xk3p9-q_Zr0abc')).toBe(false);
    expect(looksSealed(seal('x'))).toBe(true);
  });

  it('مُهر و بازکردن برمی‌گردد؛ خالی خالی می‌ماند', () => {
    const token = '123456789:AAH-abcdefghijklmnopqrstuvwxyz012345';
    const stored = sealSecret(token, seal);
    expect(stored).not.toContain(token);
    expect(openSecret(stored, open)).toEqual({ state: 'sealed', value: token });
    expect(sealSecret('', seal)).toBe('');
    expect(openSecret('', open)).toEqual({ state: 'empty', value: '' });
    expect(openSecret(undefined, open)).toEqual({ state: 'empty', value: '' });
  });

  it('مقدارِ خامِ قدیمی خوانده و «legacy» علامت می‌خورد', () => {
    expect(openSecret('123456789:AAH-old', open)).toEqual({ state: 'legacy', value: '123456789:AAH-old' });
  });

  it('مُهرِ بازنشدنی هرگز به‌جای راز به کار نمی‌رود', () => {
    expect(openSecret('v1.aaaa.bbbb.bad', open)).toEqual({ state: 'unreadable', value: '' });
  });
});
