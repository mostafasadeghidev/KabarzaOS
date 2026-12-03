import { eq, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { aiConnections, cloudConnections, corpMailSecrets, schedulerStamps, serviceGrants } from '@/db/schema';
import { currentDataKey, looksSealed, resealed } from '@/server/ai/secret-box';

/**
 * «بازمُهرِ همه» — همهٔ رازهای مُهرشده با کلیدِ قدیم (v1، از SESSION_SECRET) را با
 * `DATA_KEY` (v2) از نو مُهر می‌کند.
 *
 * ⚠️ عمداً خودکار در بوت اجرا نمی‌شود: ایمیجِ قبلی v2 را نمی‌خواند، پس پس از بازمُهر
 * برگشت به نسخهٔ قبل یعنی رمزهای ذخیره‌شده (SMTP، کلیدِ AI، …) باید از نو وارد شوند.
 * مالک وقتی مطمئن شد برنمی‌گردد اجرایش می‌کند:
 *   docker compose exec app node scripts/kbz-backup.mjs reseal
 * تا آن وقت هم چیزی کم نیست: v1 خوانده می‌شود و هر رازی که دوباره ذخیره شود v2 می‌شود.
 *
 * ⚠️ مُهری که باز نمی‌شود (کلیدِ گم‌شده) دست نمی‌خورد — این کار هرگز داده‌ای پاک نمی‌کند.
 * ⚠️ ستونِ مُهرشدهٔ تازه‌ای که اضافه می‌شود باید به `COLUMNS` بیاید؛ تنظیماتِ JSON در
 * `scheduler_stamps` خودکار پوشش داده می‌شوند (هر رشتهٔ مُهرشده در هر عمقی).
 */

export interface ResealReport {
  ok: boolean;
  /** شمارِ رازهایی که از نو مُهر شدند. */
  resealed: number;
  /** شمارِ مُهرهایی که با کلیدهای فعلی باز نشدند و دست‌نخورده ماندند. */
  unreadable: number;
  error?: 'no_data_key';
}

/** بازمُهرِ هر رشتهٔ مُهرشده در یک JSON؛ null یعنی تغییری نبود. */
export function resealJson(raw: string): { value: string; changed: number; unreadable: number } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  let changed = 0;
  let unreadable = 0;
  const walk = (node: unknown): unknown => {
    if (typeof node === 'string') {
      if (!looksSealed(node)) return node;
      const next = resealed(node);
      if (next) { changed++; return next; }
      if (!node.startsWith(`v2:${currentDataKey()?.id}:`)) unreadable++;
      return node;
    }
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === 'object') {
      return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walk(v)]));
    }
    return node;
  };
  const next = walk(parsed);
  return changed ? { value: JSON.stringify(next), changed, unreadable } : { value: raw, changed: 0, unreadable };
}

export async function resealAll(): Promise<ResealReport> {
  const dk = currentDataKey();
  if (!dk) return { ok: false, resealed: 0, unreadable: 0, error: 'no_data_key' };
  let count = 0;
  let unreadable = 0;

  const one = (value: string): string | null => {
    if (!value || !looksSealed(value)) return null;
    const next = resealed(value);
    if (!next && !value.startsWith(`v2:${dk.id}:`)) unreadable++;
    return next;
  };

  await db.transaction(async (tx) => {
    // service_grants: دو ستون.
    const grants = await tx.select({ id: serviceGrants.id, a: serviceGrants.secretEnc, b: serviceGrants.appSecretEnc })
      .from(serviceGrants);
    for (const g of grants) {
      const a = one(g.a);
      const b = one(g.b);
      if (!a && !b) continue;
      await tx.update(serviceGrants)
        .set({ ...(a ? { secretEnc: a } : {}), ...(b ? { appSecretEnc: b } : {}) })
        .where(eq(serviceGrants.id, g.id));
      count += (a ? 1 : 0) + (b ? 1 : 0);
    }

    const mail = await tx.select({ id: corpMailSecrets.accountId, v: corpMailSecrets.secretEnc }).from(corpMailSecrets);
    for (const r of mail) {
      const v = one(r.v);
      if (!v) continue;
      await tx.update(corpMailSecrets).set({ secretEnc: v }).where(eq(corpMailSecrets.accountId, r.id));
      count++;
    }

    const cloud = await tx.select({ id: cloudConnections.id, v: cloudConnections.secretEnc }).from(cloudConnections);
    for (const r of cloud) {
      const v = one(r.v);
      if (!v) continue;
      await tx.update(cloudConnections).set({ secretEnc: v }).where(eq(cloudConnections.id, r.id));
      count++;
    }

    const ai = await tx.select({ id: aiConnections.id, v: aiConnections.apiKeyEnc }).from(aiConnections);
    for (const r of ai) {
      const v = one(r.v);
      if (!v) continue;
      await tx.update(aiConnections).set({ apiKeyEnc: v }).where(eq(aiConnections.id, r.id));
      count++;
    }

    // تنظیماتِ JSON (SMTP، Turnstile، تلگرام، …) — فقط ردیف‌هایی که نشانی از مُهر دارند.
    const stamps = await tx.select({ key: schedulerStamps.key, value: schedulerStamps.value })
      .from(schedulerStamps)
      .where(sql`${schedulerStamps.value} like '%v1.%' or ${schedulerStamps.value} like '%v2:%'`);
    for (const s of stamps) {
      // مقدارِ خامِ یک‌رشته‌ای (نه JSON) هم ممکن است.
      if (looksSealed(s.value)) {
        const v = one(s.value);
        if (v) { await tx.update(schedulerStamps).set({ value: v }).where(eq(schedulerStamps.key, s.key)); count++; }
        continue;
      }
      const r = resealJson(s.value);
      if (!r) continue;
      unreadable += r.unreadable;
      if (!r.changed) continue;
      await tx.update(schedulerStamps).set({ value: r.value }).where(eq(schedulerStamps.key, s.key));
      count += r.changed;
    }
  });

  return { ok: true, resealed: count, unreadable };
}
