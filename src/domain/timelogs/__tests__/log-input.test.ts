import { describe, expect, it } from 'vitest';
import { logInputError, minutesFrom, planStop, toDateString } from '../timer';

describe('toDateString with the system time zone (3.25.0)', () => {
  it('01:00 in Tehran is already the next day while UTC is still the previous one', () => {
    const at = new Date('2026-12-02T21:30:00Z'); // 01:00 on Dec 3 in Tehran
    expect(toDateString(at, 'Asia/Tehran')).toBe('2026-12-03');
    expect(toDateString(at, 'UTC')).toBe('2026-12-02');
  });
  it('a timer started after midnight in Tehran logs on the Tehran date', () => {
    const plan = planStop({ startedAt: new Date('2026-12-02T21:30:00Z'), projectId: 1, unitEntryId: null } as never, new Date('2026-12-02T22:30:00Z'), 'Asia/Tehran');
    expect(plan.logDate).toBe('2026-12-03');
  });
  it('an invalid zone falls back instead of throwing', () => {
    expect(toDateString(new Date('2026-12-02T12:00:00Z'), 'Not/AZone')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('logInputError', () => {
  const today = '2026-12-03';
  it('accepts a normal entry', () => {
    expect(logInputError(90, '2026-12-03', today)).toBeNull();
  });
  it('rejects empty, NaN and over-a-day durations', () => {
    expect(logInputError(0, today, today)).toBe('minutes');
    expect(logInputError(Number.NaN, today, today)).toBe('minutes');
    expect(logInputError(24 * 60 + 1, today, today)).toBe('too_long');
  });
  it('rejects bad and future dates', () => {
    expect(logInputError(60, '', today)).toBe('date');
    expect(logInputError(60, '2026-02-30', today)).toBe('date');
    expect(logInputError(60, '2026-12-04', today)).toBe('future');
  });
});

describe('minutesFrom', () => {
  it('treats non-numeric input as zero, not NaN', () => {
    expect(minutesFrom(Number('abc'), 0)).toBe(0);
    expect(minutesFrom(Number.POSITIVE_INFINITY, 0)).toBe(0);
    expect(minutesFrom(1, 30)).toBe(90);
  });
});
