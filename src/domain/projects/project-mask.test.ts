import { describe, expect, it } from 'vitest';
import { maskProject, type ProjectMaskRules } from './project-mask';

const row = {
  id: 7,
  title: 'سایت',
  price: '5000',
  billingAmount: '400',
  billingUnitRate: '30',
  billingHistory: [{ before: '2026-01-01', amount: '350' }],
  tenderRoles: { '3': '1200', '4': null },
  liveUrl: 'https://site.example.com/',
  testUrl: 'https://site.webflow.io/',
  urlsClientVisible: false,
  telegramGroupInvite: 'https://t.me/+abc',
  telegramGroupToken: 'tok',
  telegramGroupId: '-100123',
  lightenSummary: { price: '5000' },
};

const all: ProjectMaskRules = {
  canSeePrice: true, canSeeTenderCaps: true, canSeeSiteLinks: true, canSeeTelegramInvite: true, canSeeAdminFields: true,
};
const none: ProjectMaskRules = {
  canSeePrice: false, canSeeTenderCaps: false, canSeeSiteLinks: false, canSeeTelegramInvite: false, canSeeAdminFields: false,
};

describe('maskProject — یک ماسک برای صفحه و MCP', () => {
  it('مالک/مدیرِ مالی همه را می‌بیند', () => {
    expect(maskProject(row, all)).toEqual(row);
  });

  it('کارفرمای بی‌تیکِ «نمایش به کارفرما»: قیمت آری، لینک/سقف/دعوت نه', () => {
    const client = maskProject(row, { ...none, canSeePrice: true });
    expect(client.price).toBe('5000');
    expect(client.billingAmount).toBe('400');
    expect(client.liveUrl).toBe('');
    expect(client.testUrl).toBe('');
    expect(client.tenderRoles).toEqual({ '3': null, '4': null });
    expect(client.telegramGroupInvite).toBe('');
    expect(client.telegramGroupToken).toBeNull();
  });

  it('عضوِ ساده: نه قیمت، نه دورهٔ پرداخت، نه سقفِ مناقصه — ولی لینک و دعوتِ گروه آری', () => {
    const member = maskProject(row, { ...none, canSeeSiteLinks: true, canSeeTelegramInvite: true });
    expect(member.price).toBe('0');
    expect(member.billingAmount).toBe('0');
    expect(member.billingUnitRate).toBe('0');
    expect(member.billingHistory).toEqual([]);
    // نقش‌های مناقصه می‌مانند (نمای عضو لازمشان دارد)، سقف نه.
    expect(Object.keys(member.tenderRoles!)).toEqual(['3', '4']);
    expect(Object.values(member.tenderRoles!)).toEqual([null, null]);
    expect(member.liveUrl).toBe(row.liveUrl);
    expect(member.telegramGroupInvite).toBe(row.telegramGroupInvite);
    expect(member.lightenSummary).toBeNull();
    expect(JSON.stringify(member)).not.toContain('5000');
    expect(JSON.stringify(member)).not.toContain('1200');
  });

  it('ردیفِ اصلی دست نمی‌خورد', () => {
    maskProject(row, none);
    expect(row.price).toBe('5000');
  });
});
