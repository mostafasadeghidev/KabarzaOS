import { describe, expect, it } from 'vitest';
import { checkUploadQuota, uploadQuotaFor } from '../upload-quota';

const GB = 1024 ** 3;

describe('سهمیهٔ آپلودِ تکه‌ای', () => {
  it('عضو ۵ جلسه و ۵ گیگ، کارفرما ۲ و ۱ گیگ، مالک بی‌سقفِ حجم', () => {
    expect(uploadQuotaFor(['member'])).toEqual({ maxOpen: 5, dailyBytes: 5 * GB });
    expect(uploadQuotaFor(['client'])).toEqual({ maxOpen: 2, dailyBytes: 1 * GB });
    expect(uploadQuotaFor(['client', 'member'])).toEqual({ maxOpen: 5, dailyBytes: 5 * GB });
    expect(uploadQuotaFor(['owner']).dailyBytes).toBeNull();
  });

  it('جلسهٔ باز و حجمِ روزانه را می‌سنجد', () => {
    const q = uploadQuotaFor(['member']);
    expect(checkUploadQuota(q, { open: 4, usedBytes: 0, size: GB })).toBeNull();
    expect(checkUploadQuota(q, { open: 5, usedBytes: 0, size: 1 })).toBe('too_many');
    expect(checkUploadQuota(q, { open: 0, usedBytes: 4.5 * GB, size: GB })).toBe('daily_quota');
    expect(checkUploadQuota(q, { open: 0, usedBytes: 4 * GB, size: GB })).toBeNull();
    expect(checkUploadQuota(uploadQuotaFor(['owner']), { open: 0, usedBytes: 100 * GB, size: GB })).toBeNull();
  });
});
