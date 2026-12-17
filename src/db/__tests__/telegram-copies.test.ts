import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, sql } from '../client';
import { messages, notifications, userRoles, users } from '../schema';
import * as service from '@/server/messaging/service';
import type { Actor, Permission } from '@/domain/access/permissions';

/**
 * نسخهٔ تلگرامیِ اعلانِ پیام (۳.۲۷.۰، ممیزیِ ربات): حذف یا ویرایشِ پیام در برنامه آن را در
 * تلگرامِ گیرنده هم پاک یا تازه می‌کند. ⚠️ تلگرام جعلی است.
 */

let OWNER = 0, DEV = 0;
const DEV_CHAT = '7712001';
const as = (id: number, roles: Actor['roles']): Actor =>
  ({ id, roles, permissions: ['messages.send', 'messages.read'] as Permission[], privateAccess: false });

let calls: Array<{ method: string; body: Record<string, unknown> }> = [];
const tgCalls = (m: string) => calls.filter((c) => c.method === m);

beforeAll(async () => {
  await sql`truncate table notifications, messages, thread_users, threads, user_roles, users restart identity cascade`;
  const u = await db.insert(users).values([
    { email: 'own@copies', name: 'مالک' },
    { email: 'dev@copies', name: 'سارا', telegramChatId: DEV_CHAT },
  ]).returning({ id: users.id });
  [OWNER, DEV] = u.map((r) => r.id) as [number, number];
  await db.insert(userRoles).values([{ userId: OWNER, role: 'owner' }, { userId: DEV, role: 'member' }]);
  process.env.TELEGRAM_BOT_TOKEN = '123456789:AACopiesTestTokenForUnitTestsOnly00';
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = url.split('/').at(-1)!;
    calls.push({ method, body: init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {} });
    return Response.json({ ok: true, result: { message_id: 4242 } });
  }));
});
afterEach(() => { calls = []; });
afterAll(async () => {
  vi.unstubAllGlobals();
  delete process.env.TELEGRAM_BOT_TOKEN;
  await sql.end();
});

describe('نسخهٔ تلگرامیِ اعلانِ پیام', () => {
  it('ثبت می‌شود، با ویرایش تازه و با حذفِ گفتگو پاک می‌شود', async () => {
    const [threadId] = await service.compose(as(OWNER, ['owner']), { recipientIds: [DEV], body: 'متنِ اول', allowReply: true });
    const [msg] = await db.select({ id: messages.id }).from(messages).where(eq(messages.threadId, threadId!));
    await vi.waitFor(async () => {
      const [n] = await db.select().from(notifications).where(eq(notifications.userId, DEV));
      expect(n?.telegramMessageId).toBe(4242);
      expect(n?.telegramChatId).toBe(DEV_CHAT);
    }, { timeout: 5000 });

    await service.editMessage(as(OWNER, ['owner']), msg!.id, 'متنِ اصلاح‌شده');
    await vi.waitFor(() => {
      const e = tgCalls('editMessageText')[0];
      expect(e?.body).toMatchObject({ chat_id: DEV_CHAT, message_id: 4242 });
      expect(String(e?.body.text)).toContain('متنِ اصلاح‌شده');
      expect(String(e?.body.text)).not.toContain('متنِ اول');
    }, { timeout: 5000 });

    await service.deleteThread(as(OWNER, ['owner']), threadId!);
    await vi.waitFor(() => expect(tgCalls('deleteMessage').map((c) => c.body.message_id)).toEqual([4242]), { timeout: 5000 });
  });
});
