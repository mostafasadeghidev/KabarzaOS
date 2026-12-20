import { bigint, boolean, check, integer, numeric, pgTable, text } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { stamps } from './_shared';
import { files } from './files';

/**
 * مشخصاتِ شرکت — صادرکنندهٔ فاکتور.
 *
 * ⚠️ جدولِ **جدا** از تنظیماتِ عمومی، به همان دلیلی که نسخهٔ قبلی آپشنِ جدا
 * داشت: ذخیرهٔ تنظیماتِ عمومی کلِ رکورد را بازنویسی می‌کند و این فیلدها را
 * پاک می‌کرد. تک‌ردیفی است.
 */
export const company = pgTable('company', {
  id: integer('id').primaryKey().default(1),
  name: text('name').notNull().default(''),
  address: text('address').notNull().default(''),
  taxId: text('tax_id').notNull().default(''),
  email: text('email').notNull().default(''),
  phone: text('phone').notNull().default(''),
  /**
   * متنِ ساده، نه URL ِ اجباری.
   * ⚠️ اجبارِ `https://` روی «example.com» آدرس را روی فاکتور شلوغ می‌کند —
   * همان تصمیمِ نسخهٔ قبلی.
   */
  website: text('website').notNull().default(''),
  bank: text('bank').notNull().default(''),
  invoiceFooter: text('invoice_footer').notNull().default(''),
  /**
   * مالیات و شماره‌گذاریِ فاکتورِ رسمی (۳.۳۱.۰) — فقط **پیش‌فرض**: هنگامِ صدور برای
   * هر فاکتور عوض می‌شود. `vatMode` ِ خالی یعنی «هنوز مشخص نشده».
   */
  vatId: text('vat_id').notNull().default(''),
  vatMode: text('vat_mode').notNull().default('').$type<'' | 'standard' | 'small_business' | 'reverse_charge' | 'other'>(),
  vatRate: numeric('vat_rate', { precision: 5, scale: 2, mode: 'string' }).notNull().default('0'),
  vatNote: text('vat_note').notNull().default(''),
  pricesIncludeVat: boolean('prices_include_vat').notNull().default(false),
  invoicePrefix: text('invoice_prefix').notNull().default('RE-'),
  /** شمارهٔ نخستین فاکتور — فقط وقتی هنوز هیچ فاکتوری صادر نشده اثر دارد. */
  invoiceStart: integer('invoice_start').notNull().default(1),
  invoiceDueDays: integer('invoice_due_days').notNull().default(14),
  logoFileId: bigint('logo_file_id', { mode: 'number' }).references(() => files.id),
  ...stamps,
}, (t) => [
  check('company_singleton_ck', sql`${t.id} = 1`),
  check('company_vat_mode_ck', sql`${t.vatMode} in ('','standard','small_business','reverse_charge','other')`),
]);
