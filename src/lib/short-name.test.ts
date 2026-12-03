import { describe, expect, it } from 'vitest';
import { shortName } from './short-name';

describe('shortName', () => {
  it('keeps short names and collapses whitespace', () => {
    expect(shortName('  طراحیِ   صفحه ')).toBe('طراحیِ صفحه');
    expect(shortName(null)).toBe('');
  });
  it('cuts long names on whole characters with an ellipsis', () => {
    expect(shortName('a'.repeat(50), 10)).toBe(`${'a'.repeat(9)}…`);
    expect(Array.from(shortName('😀'.repeat(20), 5))).toHaveLength(5);
  });
});
