import { describe, expect, it } from 'vitest';
import { isSameOrigin, resolvePublicOrigin, type OriginInput } from '../origin';

const base: OriginInput = {
  appUrl: undefined, production: true, forwardedProto: null, forwardedHost: null,
  host: 'app.example.com', urlProtocol: 'https', urlHost: 'internal:3000',
};

describe('نشانیِ عمومی', () => {
  it('APP_URL اگر هست فقط همان — سرآیندها بی‌اثرند', () => {
    expect(resolvePublicOrigin({ ...base, appUrl: 'https://team.example.com/', forwardedHost: 'evil.com' }))
      .toBe('https://team.example.com');
  });

  it('production بی APP_URL: x-forwarded-host نادیده گرفته می‌شود', () => {
    expect(resolvePublicOrigin({ ...base, forwardedHost: 'evil.com' })).toBe('https://app.example.com');
  });

  it('توسعه: x-forwarded-host مثلِ قبل', () => {
    expect(resolvePublicOrigin({ ...base, production: false, forwardedHost: 'tunnel.dev' })).toBe('https://tunnel.dev');
  });
});

describe('هم‌مبدأ', () => {
  it('فقط میزبانِ خودِ سایت', () => {
    expect(isSameOrigin('https://team.example.com', 'https://team.example.com')).toBe(true);
    expect(isSameOrigin('https://evil.com', 'https://team.example.com')).toBe(false);
    expect(isSameOrigin(null, 'https://team.example.com')).toBe(false);
    expect(isSameOrigin('null', 'https://team.example.com')).toBe(false);
  });
});
