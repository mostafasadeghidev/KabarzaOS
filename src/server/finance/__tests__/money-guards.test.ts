import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * گاردهای منبع برای مسیرهای پولی که بی‌دیتابیس آزموده نمی‌شوند (ممیزیِ ۲۰۲۶-۱۲).
 * آزمونِ رفتاری‌شان در `src/db/__tests__` با Postgres است؛ این‌ها جلوی برگشتِ
 * تصادفیِ همان الگوهای خطرناک را می‌گیرند.
 */
const read = (name: string) => readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), 'utf8');
const fnBody = (src: string, name: string) => {
  const start = src.indexOf(`function ${name}(`);
  expect(start, name).toBeGreaterThan(-1);
  const next = src.indexOf('\nexport ', start + 1);
  return src.slice(start, next === -1 ? undefined : next);
};

describe('درستیِ پول — الگوهای منبع', () => {
  const service = read('service.ts');
  const payouts = read('payouts.ts');
  const salaries = read('salaries.ts');

  it('بستنِ دوره روزِ اول را می‌شمارد (gte، نه gt) و تراکنشی است', () => {
    const body = fnBody(service, 'closePeriodTx');
    expect(body).toContain('gte(ledger.entryDate, from)');
    expect(body).not.toContain('gt(ledger.entryDate, from)');
    expect(fnBody(service, 'closePeriod')).toContain('inTx(');
  });

  it('تعیین‌تکلیفِ درخواست فقط از «در انتظار» و اتمی', () => {
    const body = fnBody(payouts, 'decideRequest');
    expect(body).toContain("eq(paymentRequests.status, 'pending')");
    expect(body).toContain('.returning(');
    expect(body).toContain("new EntryGuardError('already_decided')");
    // ردِ درخواستِ کارکرد، کارکرد را از «درخواست‌شده» بیرون می‌آورد.
    expect(body).toContain('syncUnit(request.unitEntryId)');
  });

  it('پرداخت‌ها در تراکنش با قفلِ ردیف', () => {
    expect(fnBody(payouts, 'payRequest')).toContain('inTx(');
    expect(fnBody(payouts, 'payRequestTx')).toContain(".for('update')");
    expect(fnBody(payouts, 'payUnit')).toContain('inTx(');
    expect(fnBody(payouts, 'payUnitTx')).toContain(".for('update')");
    expect(fnBody(payouts, 'payRecurring')).toContain('inTx(');
    expect(fnBody(payouts, 'payRecurringTx')).toContain(".for('update')");
    expect(fnBody(payouts, 'createEntryPayingUnit')).toContain(".for('update')");
    expect(fnBody(salaries, 'paySalary')).toContain('inTx(');
  });

  it('ثبت/ویرایش/حذفِ ردیف تراکنشی‌اند', () => {
    expect(fnBody(service, 'createEntry')).toContain('inTx(');
    expect(fnBody(service, 'updateEntry')).toContain('inTx(');
    expect(fnBody(service, 'deleteEntry')).toContain('inTx(');
  });

  it('حذفِ ردیفِ درخواستِ پرداخت‌شده پیش از پاک‌کردنِ تگ‌ها رد می‌شود', () => {
    const body = fnBody(service, 'deleteEntryTx');
    const guard = body.indexOf("new EntryGuardError('paid_request_linked')");
    const tags = body.indexOf('delete(tagRelations)');
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(tags);
  });

  it('ماژول‌های مالی از q() استفاده می‌کنند، نه db ِ مستقیم (وگرنه بیرونِ تراکنش می‌روند)', () => {
    for (const name of ['service.ts', 'payouts.ts', 'salaries.ts', 'member-accounts.ts', 'member-service.ts']) {
      const src = read(name);
      expect(src, name).not.toMatch(/from '@\/db\/client'/);
    }
  });
});
