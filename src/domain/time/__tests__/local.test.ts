import { describe, expect, it } from 'vitest';
import { addDays, isValidZone, localNow, resolveZone, todayIn } from '../local';
import { isNowWithin, weekdayIndex } from '@/domain/availability/weekly';
import { isAvailableNow } from '@/domain/availability/team';

/**
 * مرزِ نیمه‌شبِ تهران (‎+03:30) — جایی که «امروز» ِ UTC ِ سرور با «امروز» ِ کاربر فرق دارد.
 * ۲۰۲۶-۱۲-۰۲T21:00Z = ساعتِ ۰۰:۳۰ ِ پنج‌شنبه ۲۰۲۶-۱۲-۰۳ در تهران.
 */
const AFTER_TEHRAN_MIDNIGHT = new Date('2026-12-02T21:00:00Z');
const BEFORE_TEHRAN_MIDNIGHT = new Date('2026-12-02T20:29:00Z'); // ۲۳:۵۹ ِ چهارشنبه

describe('امروز در منطقهٔ کاربر', () => {
  it('پس از نیمه‌شبِ تهران «امروز» ِ تهران فرداست، ولی UTC هنوز دیروز', () => {
    expect(AFTER_TEHRAN_MIDNIGHT.toISOString().slice(0, 10)).toBe('2026-12-02');
    expect(todayIn(AFTER_TEHRAN_MIDNIGHT, 'Asia/Tehran')).toBe('2026-12-03');
    expect(todayIn(BEFORE_TEHRAN_MIDNIGHT, 'Asia/Tehran')).toBe('2026-12-02');
  });

  it('ساعت، دقیقه و روزِ هفتهٔ ایرانی محلی‌اند', () => {
    const l = localNow(AFTER_TEHRAN_MIDNIGHT, 'Asia/Tehran');
    expect(l).toEqual({ date: '2026-12-03', hour: 0, minute: 30, time: '00:30', weekday: 5 }); // پنج‌شنبه
    expect(localNow(BEFORE_TEHRAN_MIDNIGHT, 'Asia/Tehran').weekday).toBe(4); // چهارشنبه
    expect(weekdayIndex(AFTER_TEHRAN_MIDNIGHT, 'Asia/Tehran')).toBe(5);
    expect(weekdayIndex(AFTER_TEHRAN_MIDNIGHT, 'UTC')).toBe(4);
  });

  it('منطقه: کاربر ← سامانه ← UTC؛ نامعتبر نادیده گرفته می‌شود', () => {
    expect(resolveZone('Europe/Berlin', 'Asia/Tehran')).toBe('Europe/Berlin');
    expect(resolveZone('', 'Asia/Tehran')).toBe('Asia/Tehran');
    expect(resolveZone('Mars/Base', 'Asia/Tehran')).toBe('Asia/Tehran');
    expect(resolveZone(null, 'nope')).toBe('UTC');
    expect(isValidZone('Asia/Tehran')).toBe(true);
    expect(isValidZone('')).toBe(false);
  });

  it('جابه‌جاییِ تاریخ از مرزِ ماه و سال می‌گذرد', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('«در دسترسِ الان» با ساعتِ محلیِ شخص', () => {
  const slots = [{ from: '00:00', to: '02:00' }];
  it('ساعتِ ۰۰:۳۰ ِ تهران داخلِ بازه است، ساعتِ ۲۱:۰۰ ِ UTC نیست', () => {
    expect(isNowWithin(slots, AFTER_TEHRAN_MIDNIGHT, 'Asia/Tehran')).toBe(true);
    expect(isNowWithin(slots, AFTER_TEHRAN_MIDNIGHT, 'UTC')).toBe(false);
  });
  it('روزِ برنامه هم روزِ محلی است', () => {
    const days = new Map([[5, slots]]); // فقط پنج‌شنبه
    const now = AFTER_TEHRAN_MIDNIGHT;
    expect(isAvailableNow({ days, today: weekdayIndex(now, 'Asia/Tehran'), onLeave: false, now, zone: 'Asia/Tehran' })).toBe(true);
    expect(isAvailableNow({ days, today: weekdayIndex(now, 'UTC'), onLeave: false, now, zone: 'UTC' })).toBe(false);
  });
});
