import { describe, expect, it } from 'vitest';
import { guardedLookup, safeFetch, UnsafeAddressError } from './safe-fetch';

describe('safeFetch — گاردِ SSRF هنگامِ هر درخواست', () => {
  it('IP ِ خام ِ خصوصی (و IPv6 ِ نگاشته) پیش از اتصال رد می‌شود', async () => {
    for (const url of [
      'https://127.0.0.1/v1/models',
      'https://[::1]/v1/models',
      'https://[::ffff:7f00:1]/v1/models',
      'https://[64:ff9b::a9fe:a9fe]/latest',
      'https://169.254.169.254/latest',
    ]) await expect(safeFetch(url), url).rejects.toBeInstanceOf(UnsafeAddressError);
  });

  it('غیرِ https رد می‌شود', async () => {
    await expect(safeFetch('http://example.com/')).rejects.toBeInstanceOf(UnsafeAddressError);
  });

  it('نامی که به loopback تفکیک می‌شود در lookup ِ سوکت رد می‌شود (DNS rebinding)', async () => {
    const err = await new Promise<unknown>((resolve) => {
      guardedLookup('localhost', {}, (e) => resolve(e));
    });
    expect(err).toBeInstanceOf(UnsafeAddressError);
  });
});
