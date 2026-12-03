import { describe, it, expect } from 'vitest';
import { isPrivateAddress, isSafeBaseUrl, keyHint, pickDefaultModel, PROVIDER_IDS, PROVIDERS, shapeModels } from './providers';

describe('ارائه‌دهنده‌ها', () => {
  it('همه https و سازگار با OpenAI', () => {
    for (const id of PROVIDER_IDS) {
      if (id === 'custom') continue;
      expect(isSafeBaseUrl(PROVIDERS[id].baseUrl)).toBe(true);
    }
  });

  it('گاردِ SSRF: فقط https ِ عمومی', () => {
    expect(isSafeBaseUrl('https://api.example.com/v1')).toBe(true);
    for (const bad of [
      'http://api.example.com/v1', 'https://localhost/v1', 'https://127.0.0.1/v1', 'https://10.0.0.5/v1',
      'https://192.168.1.2/v1', 'https://169.254.169.254/latest', 'https://[::1]/v1', 'https://db/v1',
      'https://user:pass@api.example.com', 'https://printer.local/v1', 'ftp://x.com', 'not a url',
    ]) expect(isSafeBaseUrl(bad), bad).toBe(false);
  });

  it('IP ِ خصوصی', () => {
    expect(isPrivateAddress('172.20.0.1')).toBe(true);
    expect(isPrivateAddress('100.64.0.1')).toBe(true);
    expect(isPrivateAddress('fd00::1')).toBe(true);
    expect(isPrivateAddress('::ffff:10.0.0.1')).toBe(true);
    expect(isPrivateAddress('8.8.8.8')).toBe(false);
    expect(isPrivateAddress('api.openai.com')).toBe(false);
  });

  it('IPv6 ِ نگاشته و شکل‌های هم‌ارزِ loopback/خصوصی', () => {
    for (const bad of [
      '[::ffff:7f00:1]', '::ffff:7f00:1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '::ffff:0:a00:1',
      '::1', '0:0:0:0:0:0:0:1', '::', '::127.0.0.1', '::7f00:1',
      '64:ff9b::7f00:1', '64:ff9b::8.8.8.8', '64:ff9b:1::1',
      'fc00::1', 'fdab:1234::1', 'fe80::1', 'fe80::1%eth0', 'febf::1', 'fec0::1', 'ff02::1',
      '2001:db8::1', '2001:0:4136:e378::1', '2002:7f00:1::1', '2002:a00:1::1', '100::1',
      'zz::1', '1::2::3', '1:2:3:4:5:6:7:8:9',
    ]) expect(isPrivateAddress(bad), bad).toBe(true);
    for (const ok of ['2606:4700:4700::1111', '2a00:1450:4001:80b::200e', '2002:808:808::1', '[2606:4700::1]']) {
      expect(isPrivateAddress(ok), ok).toBe(false);
    }
  });

  it('IPv4 ِ رزرو و مستندسازی', () => {
    for (const bad of ['192.0.0.8', '192.0.2.1', '198.18.0.1', '198.19.255.1', '198.51.100.7', '203.0.113.9', '255.255.255.255', '0.0.0.0']) {
      expect(isPrivateAddress(bad), bad).toBe(true);
    }
    expect(isPrivateAddress('1.1.1.1')).toBe(false);
  });

  it('نشانیِ دلخواه با IPv6 ِ نگاشته رد می‌شود', () => {
    expect(isSafeBaseUrl('https://[::ffff:7f00:1]/v1')).toBe(false);
    expect(isSafeBaseUrl('https://[::ffff:127.0.0.1]/v1')).toBe(false);
    expect(isSafeBaseUrl('https://[64:ff9b::a9fe:a9fe]/v1')).toBe(false);
  });

  it('فقط چهار نویسهٔ آخرِ کلید', () => {
    expect(keyHint('sk-abcdefghijkl')).toBe('…ijkl');
    expect(keyHint('short')).toBe('');
  });

  it('فهرستِ مدل: رایگانِ ابزارپذیر اول؛ پیشوندِ Gemini حذف', () => {
    const models = shapeModels({ data: [
      { id: 'paid', pricing: { prompt: '0.001', completion: '0.002' }, supported_parameters: ['tools'] },
      { id: 'free-chat:free', supported_parameters: [] },
      { id: 'free-tools:free', supported_parameters: ['tools'] },
      { id: 'models/gemini-2.5-flash' },
      { name: 'بی‌شناسه' },
    ] });
    expect(models.map((m) => m.id)).toEqual(['free-tools:free', 'free-chat:free', 'gemini-2.5-flash', 'paid']);
    expect(pickDefaultModel(models)).toBe('free-tools:free');
    expect(pickDefaultModel([])).toBe('');
  });
});
