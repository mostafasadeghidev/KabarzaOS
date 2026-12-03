'use server';

import { db } from '@/db/client';
import { schedulerStamps } from '@/db/schema';
import { requireActor } from '@/server/auth';
import { telegramNudgeKey } from '@/server/telegram/nudge';

/**
 * خواباندنِ یادآورِ اتصالِ تلگرام — ۷ روز.
 * ⚠️ سنجشِ «نشان بده یا نه» در `src/server/telegram/nudge.ts` است (server-only)،
 * نه اینجا: هر صادرشدهٔ این فایل از مرورگر صدا زدنی است.
 */
export async function snoozeTelegramNudgeAction(): Promise<void> {
  const actor = await requireActor();
  await db.insert(schedulerStamps)
    .values({ key: telegramNudgeKey(actor.id), value: new Date().toISOString() })
    .onConflictDoUpdate({
      target: schedulerStamps.key,
      set: { value: new Date().toISOString(), updatedAt: new Date() },
    });
}
