import { AsyncLocalStorage } from 'node:async_hooks';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import type { PostgresJsQueryResultHKT } from 'drizzle-orm/postgres-js';
import { db } from '@/db/client';
import type * as schema from '@/db/schema';

/**
 * تراکنشِ «محیطی» برای ماژول‌های مالی.
 *
 * ⚠️ چرا: ثبتِ یک پرداخت چند نوشتن است (ردیفِ دفتر، آینهٔ پرداخت، تگ‌ها، قسطِ
 * کارکرد، وضعیتِ درخواست/حقوق). پیش از این هر کدام جدا روی `db` می‌رفت؛ شکستِ
 * وسطِ راه ردیفِ دفترِ یتیم می‌گذاشت و دو درخواستِ هم‌زمان هر دو از گاردِ
 * «قبلاً پرداخت شده» رد می‌شدند.
 *
 * `inTx` یک تراکنش باز می‌کند (یا اگر از قبل باز است به همان می‌پیوندد) و
 * `q()` در درونش همان تراکنش را برمی‌گرداند، بیرونش `db` را. پس تابع‌های کمکی
 * لازم نیست پارامترِ تراکنش بگیرند و هر جا صدا زده شوند درست رفتار می‌کنند.
 * ⚠️ هر کدِ مالی که داخلِ `inTx` می‌نویسد یا ردیفِ قفل‌شده را می‌خواند باید از
 * `q()` استفاده کند، نه `db` — وگرنه بیرونِ تراکنش می‌رود (و روی ردیفِ قفل‌شدهٔ
 * خودش منتظر می‌ماند).
 */
export type Exec = PgDatabase<PostgresJsQueryResultHKT, typeof schema>;

const store = new AsyncLocalStorage<Exec>();

/** اجراکنندهٔ جاری: تراکنشِ باز، وگرنه اتصالِ عادی. */
export function q(): Exec {
  return store.getStore() ?? db;
}

/** آیا الان داخلِ تراکنشِ مالی هستیم؟ */
export function inTransaction(): boolean {
  return store.getStore() !== undefined;
}

/**
 * اجرای `fn` در تراکنش. تراکنشِ تودرتو به بیرونی می‌پیوندد (savepoint نمی‌سازد):
 * شکستِ هر بخش کلِ کار را برمی‌گرداند — همان چیزی که برای پول می‌خواهیم.
 */
export async function inTx<T>(fn: () => Promise<T>): Promise<T> {
  if (store.getStore()) return fn();
  return db.transaction((tx) => store.run(tx as unknown as Exec, fn));
}
