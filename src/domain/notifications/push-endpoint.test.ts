import { describe, expect, it } from 'vitest';
import { isKnownPushEndpoint } from './push-endpoint';

describe('isKnownPushEndpoint', () => {
  it('سرویس‌های اعلانِ مرورگرها را می‌پذیرد', () => {
    for (const url of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://wns2-by3p.notify.windows.com/w/?token=abc',
      'https://web.push.apple.com/QAbc',
      'https://api.push.apple.com/3/device/abc',
    ]) expect(isKnownPushEndpoint(url)).toBe(true);
  });

  it('میزبانِ دلخواه، داخلی، http و درگاهِ دلخواه را رد می‌کند', () => {
    for (const url of [
      'https://example.com/push',
      'https://127.0.0.1/push',
      'https://[::1]/push',
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://fcm.googleapis.com:8443/x',
      'https://fcm.googleapis.com.evil.com/x',
      'https://evilnotify.windows.com/x',
      'https://notify.windows.com/x',
      'https://user:pw@fcm.googleapis.com/x',
      'not a url',
    ]) expect(isKnownPushEndpoint(url)).toBe(false);
  });
});
