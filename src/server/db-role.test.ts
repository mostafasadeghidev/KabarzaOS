import { describe, expect, it } from 'vitest';
import { roleConfig, roleStatements, runtimeUrl } from './db-role';

const OWNER = 'postgres://kabarza:owner-pass@kabarzaos-db:5432/kabarza';
const PASS = '0123456789abcdef0123456789abcdef';

describe('نقشِ کم‌اختیارِ دیتابیس', () => {
  it('بی DB_APP_USER خاموش است (مثلِ قبل)', () => {
    expect(roleConfig({ DATABASE_URL: OWNER, DB_APP_PASSWORD: PASS })).toEqual({ enabled: false });
  });

  it('نامِ نامعتبر، رمزِ کوتاه یا هم‌نام با مالک ← خاموش با توضیح', () => {
    expect(roleConfig({ DATABASE_URL: OWNER, DB_APP_USER: 'Bad-Name', DB_APP_PASSWORD: PASS })).toHaveProperty('problem');
    expect(roleConfig({ DATABASE_URL: OWNER, DB_APP_USER: 'kabarza_app', DB_APP_PASSWORD: 'short' })).toHaveProperty('problem');
    expect(roleConfig({ DATABASE_URL: OWNER, DB_APP_USER: 'kabarza', DB_APP_PASSWORD: PASS })).toHaveProperty('problem');
  });

  it('تنظیمِ درست ← روشن، با نشانیِ همان میزبان', () => {
    const cfg = roleConfig({ DATABASE_URL: OWNER, DB_APP_USER: 'kabarza_app', DB_APP_PASSWORD: PASS });
    expect(cfg).toMatchObject({ enabled: true, user: 'kabarza_app' });
    expect(runtimeUrl(OWNER, 'kabarza_app', 'p@ss/w:rd')).toBe(
      'postgres://kabarza_app:p%40ss%2Fw%3Ard@kabarzaos-db:5432/kabarza',
    );
  });

  it('دستورها: بی هیچ اختیارِ ویژه، فقط DML روی public؛ رمز درست گریز داده می‌شود', () => {
    const sql = roleStatements('kabarza_app', "it's", 'kabarza').join('\n');
    expect(sql).toContain('NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS');
    expect(sql).toContain("PASSWORD 'it''s'");
    expect(sql).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "kabarza_app"');
    expect(sql).not.toMatch(/GRANT ALL|CREATE ON SCHEMA|TRUNCATE|SUPERUSER(?! )/);
  });
});
