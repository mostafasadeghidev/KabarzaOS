import { describe, expect, it } from 'vitest';
import { taskStart } from './task-dates';

describe('taskStart', () => {
  it('keeps a start before the deadline', () => {
    expect(taskStart('2026-12-01', '2026-12-10')).toBe('2026-12-01');
  });
  it('drops a start without a deadline, after it, or on the same day', () => {
    expect(taskStart('2026-12-01', null)).toBeNull();
    expect(taskStart('2026-12-11', '2026-12-10')).toBeNull();
    expect(taskStart('2026-12-10', '2026-12-10')).toBeNull();
    expect(taskStart('', '2026-12-10')).toBeNull();
    expect(taskStart('bad', '2026-12-10')).toBeNull();
  });
});
