import { describe, expect, it } from 'vitest';
import { localizeUnit } from './billing-units';

describe('localizeUnit', () => {
  it('shows a built-in unit in the viewer language, whatever language stored it', () => {
    expect(localizeUnit('ساعت', 'en')).toBe('hour');
    expect(localizeUnit('Hour', 'fa')).toBe('ساعت');
    expect(localizeUnit('Stunde', 'tr')).toBe('saat');
    expect(localizeUnit('page', 'de')).toBe('Seite');
  });
  it('uses the plural after a number where the language needs it', () => {
    expect(localizeUnit('ساعت', 'en', 25)).toBe('hours');
    expect(localizeUnit('ساعت', 'en', 1)).toBe('hour');
    expect(localizeUnit('hours', 'fa', 25)).toBe('ساعت');
    expect(localizeUnit('ساعت', 'tr', 25)).toBe('saat');
  });
  it('keeps custom units and falls back to Persian words for an unknown locale', () => {
    expect(localizeUnit('بنر', 'en')).toBe('بنر');
    expect(localizeUnit('', 'en')).toBe('');
    expect(localizeUnit('ساعت', 'xx')).toBe('ساعت');
  });
});
