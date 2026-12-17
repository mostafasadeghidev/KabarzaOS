import { and, eq, inArray, ne } from 'drizzle-orm';
import { db } from '@/db/client';
import { auditLog, projectMembers, projects, telegramGroupMembers, users } from '@/db/schema';
import type { Actor } from '@/domain/access/permissions';
import { createTranslator } from '@/i18n/translate';
import { loadMessages } from '@/i18n/server';
import { isLocale } from '@/i18n/config';
import { loadActor } from '@/server/auth';
import { canManageProject, canViewProject, isClientOnly } from '@/server/projects/authority';
import { notify } from '@/server/notifications/service';
import { managerIds, officeManagerIdsForProject } from '@/server/notifications/audience';
import { getSystemConfig } from '@/server/settings/system-service';
import { telegramCredentials } from '@/server/settings/telegram-service';
import { bold, esc, HTML } from './format';

/**
 * اعضای گروهِ تلگرامِ پروژه (۲.۳۶.۰).
 *
 * ربات (که مدیرِ گروه است) یک لینکِ عضویت با «درخواستِ عضویت» می‌سازد و به
 * اعضای تیمِ پروژه پیامِ خصوصی می‌دهد. هر درخواست را خودش می‌سنجد: فقط کسی که
 * تلگرامش را در برنامه وصل کرده و عضوِ تیمِ همین پروژه است پذیرفته می‌شود — لینکِ
 * لورفته غریبه را به گروه نمی‌آورد. کسی که از پروژه برداشته شود یا دسترسی‌اش قطع
 * شود از گروه بیرون می‌رود.
 *
 * ۳.۲۷.۰ (ممیزیِ ربات): هر ورود با شناسهٔ تلگرامِ همان لحظه در `telegram_group_members`
 * ثبت می‌شود و بیرون‌کردن از روی آن است؛ قفل/اخراج/حذفِ حساب هم بیرون می‌برد
 * (`syncUserGroups`)؛ کسی که بی لینکِ ربات وارد شود (ادمینِ انسانی اضافه کرد) با
 * `chat_member` سنجیده می‌شود؛ و هر جا ربات نتوانست کارش را بکند، مدیرِ پروژه خبردار می‌شود.
 *
 * ⚠️ کارفرما دعوت نمی‌شود و درخواستش رد می‌شود: گروهِ تلگرام گفتگوی تیم است.
 * ⚠️ همه چیز جانبی است: شکستِ تلگرام کارِ اصلی (افزودن/حذفِ عضو) را نمی‌شکند.
 */

/** دسترسی‌هایی که لینکِ «افزودنِ ربات» از تلگرام می‌خواهد — بدونِ این‌ها دعوت و بیرون‌کردن نمی‌شود. */
export const BOT_ADMIN_RIGHTS = 'invite_users+restrict_members+delete_messages+pin_messages';

type TgResult = { ok?: boolean; result?: unknown; description?: string } | null;

async function tg(method: string, body: Record<string, unknown>): Promise<TgResult> {
  const { token } = await telegramCredentials();
  if (!token) return null;
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  return res ? (await res.json().catch(() => null)) as TgResult : null;
}

async function groupRow(projectId: number) {
  const [row] = await db.select({
    id: projects.id, title: projects.title, chatId: projects.telegramGroupId, invite: projects.telegramGroupInvite,
  }).from(projects).where(eq(projects.id, projectId));
  return row?.chatId ? row : null;
}

/** پروژهٔ وصل به این گروه؛ گروهِ ناشناس ← null. */
export async function projectOfGroup(chatId: number | string) {
  const [row] = await db.select({ id: projects.id, title: projects.title }).from(projects)
    .where(eq(projects.telegramGroupId, String(chatId)));
  return row ?? null;
}

/**
 * این کاربر می‌تواند عضوِ گروهِ پروژه باشد؟ فعال، پروژه را می‌بیند (دسترسیِ قطع‌شده
 * نه) و فقط-کارفرما نیست. همان گاردِ خودِ برنامه — نه فهرستِ جدا.
 */
export async function mayJoinGroup(userId: number, projectId: number): Promise<boolean> {
  const loaded = await loadActor(userId);
  if (!loaded || loaded.user.memberState !== 'active') return false;
  return (await canViewProject(loaded.actor, projectId)) && !(await isClientOnly(loaded.actor, projectId));
}

/** لینکِ عضویت؛ اگر نیست می‌سازد. `fresh`: همین الان ساخته شد. ربات مدیر نیست ← null. */
async function ensureInvite(projectId: number): Promise<{ link: string; fresh: boolean } | null> {
  const row = await groupRow(projectId);
  if (!row) return null;
  if (row.invite) return { link: row.invite, fresh: false };
  const out = await tg('createChatInviteLink', { chat_id: row.chatId, name: 'Kabarza', creates_join_request: true });
  const link = (out?.result as { invite_link?: string } | undefined)?.invite_link ?? '';
  if (!out?.ok || !link) return null;
  await db.update(projects).set({ telegramGroupInvite: link }).where(eq(projects.id, projectId));
  return { link, fresh: true };
}

/** اعضای تیمِ پروژه (ردیفِ عضویتِ بازِ فعال) — دعوت‌شدگانِ پیش‌فرض. */
async function teamUserIds(projectId: number): Promise<number[]> {
  const rows = await db.select({ userId: projectMembers.userId }).from(projectMembers)
    .where(eq(projectMembers.projectId, projectId));
  return [...new Set(rows.map((r) => r.userId))];
}

async function translator(locale: string | null) {
  const fallback = (await getSystemConfig()).defaultLocale;
  const l = locale && isLocale(locale) ? locale : isLocale(fallback) ? fallback : 'fa';
  return createTranslator(await loadMessages(l), l);
}

/**
 * دعوت به گروه: اعلانِ برنامه (و ایمیل، طبقِ ترجیح) + پیامِ خصوصیِ تلگرام با دکمهٔ
 * «پیوستن». کسی که حق ندارد (کارفرما، قطع‌شده) دعوت نمی‌شود. برمی‌گرداند چند نفر.
 */
export async function inviteToGroup(projectId: number, userIds?: number[]): Promise<number> {
  const row = await groupRow(projectId);
  if (!row) return 0;
  const invite = await ensureInvite(projectId);
  if (!invite) return 0;
  const ids = userIds ?? await teamUserIds(projectId);
  if (ids.length === 0) return 0;
  const people = await db.select({
    id: users.id, chatId: users.telegramChatId, off: users.telegramOff, locale: users.locale,
  }).from(users).where(inArray(users.id, ids));

  let sent = 0;
  for (const p of people) {
    if (!(await mayJoinGroup(p.id, projectId))) continue;
    // ⚠️ نشانیِ اعلانِ برنامه صفحهٔ پروژه است، نه لینکِ تلگرام: دکمهٔ «پیوستن» آنجاست
    // و لینک فقط به کسی نشان داده می‌شود که حقش را دارد.
    await notify([p.id], {
      type: 'project.telegram_group',
      title: 'گروهِ تلگرامِ پروژه: {project}',
      body: 'برای پیوستن، در تبِ «گروهِ گفتگو» دکمهٔ «پیوستن در تلگرام» را بزنید؛ عضویتِ شما خودکار تأیید می‌شود.',
      params: { project: row.title },
      url: `/projects/${projectId}?tab=chat`,
      channels: { telegram: false },
    }).catch(() => 0);
    if (p.chatId && !p.off) {
      const tr = await translator(p.locale);
      await tg('sendMessage', {
        chat_id: p.chatId,
        parse_mode: HTML,
        text: [
          `👥 ${bold(tr('گروهِ تلگرامِ پروژهٔ «{project}»', { project: row.title }))}`,
          esc(tr('برای پیوستن دکمهٔ زیر را بزنید؛ ربات عضویتِ شما را خودکار تأیید می‌کند.')),
        ].join('\n'),
        reply_markup: { inline_keyboard: [[{ text: `➕ ${tr('پیوستن به گروه')}`, url: invite.link }]] },
      });
    }
    sent++;
  }
  return sent;
}

/** شناسهٔ تلگرام از متنِ ذخیره‌شده؛ شناسهٔ گروه (منفی) یا خراب ← null. */
function telegramUserId(chat: string | null | undefined): number | null {
  return chat && /^[1-9][0-9]{0,15}$/.test(chat) ? Number(chat) : null;
}

/** ورود به گروه ثبت می‌شود — همان شناسه‌ای که بعداً بیرون می‌رود. */
export async function recordGroupMember(projectId: number, tgUserId: number, userId: number | null): Promise<void> {
  await db.insert(telegramGroupMembers).values({ projectId, telegramUserId: tgUserId, userId })
    .onConflictDoUpdate({ target: [telegramGroupMembers.projectId, telegramGroupMembers.telegramUserId], set: { userId } });
}

export async function forgetGroupMember(projectId: number, tgUserId: number): Promise<void> {
  await db.delete(telegramGroupMembers)
    .where(and(eq(telegramGroupMembers.projectId, projectId), eq(telegramGroupMembers.telegramUserId, tgUserId)));
}

/** «ban» و بلافاصله «unban»: بیرون می‌رود ولی برای همیشه بسته نمی‌شود. */
async function kick(chatId: string, tgUserId: number): Promise<boolean> {
  const out = await tg('banChatMember', { chat_id: chatId, user_id: tgUserId, until_date: Math.floor(Date.now() / 1000) + 60 });
  await tg('unbanChatMember', { chat_id: chatId, user_id: tgUserId, only_if_banned: true });
  return out?.ok === true;
}

export type GroupAlert = 'kick_failed' | 'bot_not_admin' | 'outsider' | 'connected';

const ALERT_TITLES: Record<GroupAlert, string> = {
  kick_failed: 'ربات نتوانست کسی را از گروهِ تلگرامِ «{project}» بیرون کند',
  bot_not_admin: 'ربات دیگر مدیرِ گروهِ تلگرامِ «{project}» نیست',
  outsider: 'کسی بیرون از تیم واردِ گروهِ تلگرامِ «{project}» شد',
  connected: 'گروهِ تلگرامِ پروژهٔ «{project}» وصل شد',
};
const ALERT_BODIES: Record<GroupAlert, string> = {
  kick_failed: 'شاید ربات اجازهٔ «محدود کردنِ اعضا» ندارد یا آن شخص مدیرِ گروه است. از خودِ تلگرام او را بیرون کنید و اختیاراتِ ربات را بررسی کنید.',
  bot_not_admin: 'تا ربات دوباره مدیر نشود، عضویت‌ها کنترل نمی‌شود و ربات در گروه پستی نمی‌فرستد.',
  outsider: 'ربات او را بیرون کرد. اگر لازم است کسی از بیرونِ تیم در گروه باشد، اول او را به تیمِ پروژه اضافه کنید.',
  connected: 'اگر گروهِ قبلیِ پروژه را خودتان عوض نکرده‌اید، در تبِ «مدیریت» ِ پروژه گروه را جدا کنید. ربات اعضایی را که از قبل در گروه بوده‌اند نمی‌بیند؛ مطمئن شوید فقط اعضای تیم در گروه‌اند.',
};

/**
 * خبر به مدیرانِ همین پروژه (مالک، ادمین، مدیرِ دفتر، مدیرِ پروژه) — هر جا ربات نتوانست
 * کارِ امنیتی‌اش را بکند. ⚠️ پیش از این همهٔ این شکست‌ها بی‌صدا بودند.
 */
export async function alertGroupManagers(projectId: number, kind: GroupAlert): Promise<void> {
  try {
    const [row] = await db.select({ title: projects.title }).from(projects).where(eq(projects.id, projectId));
    if (!row) return;
    const [managers, officeManagers, members] = await Promise.all([
      managerIds(), officeManagerIdsForProject(projectId), teamUserIds(projectId),
    ]);
    const recipients: number[] = [];
    for (const id of new Set([...managers, ...officeManagers, ...members])) {
      const loaded = await loadActor(id);
      if (loaded?.user.memberState === 'active' && await canManageProject(loaded.actor, projectId)) recipients.push(id);
    }
    if (recipients.length === 0) return;
    await notify(recipients, {
      type: 'project.telegram_group_alert',
      title: ALERT_TITLES[kind],
      body: ALERT_BODIES[kind],
      params: { project: row.title },
      url: `/projects/${projectId}`,
    });
  } catch {
    // جانبی.
  }
}

/**
 * بیرون‌کردن از گروه — فقط کسی که دیگر حق ندارد (شاید از راهِ دیگری هنوز عضو است،
 * مثلاً مدیرِ کل). ⚠️ همهٔ شناسه‌های تلگرامی که این کاربر با آن وارد شده، به‌علاوهٔ اتصالِ
 * امروزش — نه فقط اتصالِ امروز، که با قطعِ اتصال یا تغییرِ رمز خالی شده است.
 */
export async function removeFromGroup(projectId: number, userIds: number[]): Promise<number> {
  const row = await groupRow(projectId);
  if (!row || userIds.length === 0) return 0;
  const [people, recorded] = await Promise.all([
    db.select({ id: users.id, chatId: users.telegramChatId }).from(users).where(inArray(users.id, userIds)),
    db.select({ userId: telegramGroupMembers.userId, tgId: telegramGroupMembers.telegramUserId }).from(telegramGroupMembers)
      .where(and(eq(telegramGroupMembers.projectId, projectId), inArray(telegramGroupMembers.userId, userIds))),
  ]);
  let removed = 0;
  let failed = false;
  for (const userId of new Set(userIds)) {
    if (await mayJoinGroup(userId, projectId)) continue;
    const ids = new Set(recorded.filter((r) => r.userId === userId).map((r) => r.tgId));
    const current = telegramUserId(people.find((p) => p.id === userId)?.chatId);
    if (current) ids.add(current);
    for (const tgId of ids) {
      if (await kick(row.chatId, tgId)) {
        removed++;
        await forgetGroupMember(projectId, tgId);
      } else {
        failed = true;
      }
    }
  }
  if (failed) await alertGroupManagers(projectId, 'kick_failed');
  return removed;
}

/**
 * حسابی قفل، اخراج یا حذف شد، یا دفترش عوض شد ← از هر گروهی که دیگر حقش را ندارد بیرون
 * (۳.۲۷.۰). گروه‌هایی که ثبت شده واردشان شده، به‌علاوهٔ گروهِ پروژه‌هایی که عضوِ تیمشان
 * است. ⚠️ پیش از حذفِ ردیفِ کاربر صدا بزنید — حذف پیوندِ ثبت‌شده را خالی می‌کند.
 * بی‌انتظار هم می‌شود صدایش زد؛ شکستش کارِ اصلی را نمی‌شکند.
 */
export async function syncUserGroups(userId: number): Promise<void> {
  try {
    const [joined, teams] = await Promise.all([
      db.selectDistinct({ projectId: telegramGroupMembers.projectId }).from(telegramGroupMembers)
        .where(eq(telegramGroupMembers.userId, userId)),
      db.selectDistinct({ projectId: projectMembers.projectId }).from(projectMembers)
        .innerJoin(projects, eq(projects.id, projectMembers.projectId))
        .where(and(eq(projectMembers.userId, userId), ne(projects.telegramGroupId, ''))),
    ]);
    for (const projectId of new Set([...joined, ...teams].map((r) => r.projectId))) {
      await removeFromGroup(projectId, [userId]);
    }
  } catch {
    // جانبی.
  }
}

/** همگام‌سازیِ پس از تغییرِ اعضای پروژه — بی‌انتظار صدا زده می‌شود. */
export async function syncGroupMembers(projectId: number, change: { invite?: number[]; remove?: number[] }): Promise<void> {
  try {
    if (!(await groupRow(projectId))) return;
    if (change.remove?.length) await removeFromGroup(projectId, change.remove);
    if (change.invite?.length) await inviteToGroup(projectId, change.invite);
  } catch {
    // جانبی.
  }
}

/**
 * پس از وصل شدنِ گروه یا مدیر شدنِ ربات: لینک بساز و همهٔ تیم را دعوت کن. ⚠️ فقط
 * وقتی لینک **تازه** ساخته شد — رویدادِ تکراریِ تلگرام دعوتِ دوباره نمی‌فرستد.
 * ربات هنوز مدیر نیست ← `'need_admin'`.
 */
export async function setupGroup(projectId: number): Promise<{ state: 'invited' | 'ready' | 'need_admin' | 'none'; sent: number }> {
  const row = await groupRow(projectId);
  if (!row) return { state: 'none', sent: 0 };
  const invite = await ensureInvite(projectId);
  if (!invite) return { state: 'need_admin', sent: 0 };
  if (!invite.fresh) return { state: 'ready', sent: 0 };
  const sent = await inviteToGroup(projectId);
  await db.insert(auditLog).values({
    actorType: 'system', actorId: null, action: 'project.telegram_group_invite', objectType: 'project', objectId: projectId, after: { sent },
  });
  return { state: 'invited', sent };
}

/**
 * درخواستِ عضویت در گروه: عضوِ تیمِ همین پروژه ← تأیید؛ بقیه ← رد. `user_chat_id`
 * تا ۵ دقیقه اجازهٔ یک پیامِ خصوصی می‌دهد — ردشده بداند چرا.
 */
export async function answerJoinRequest(chatId: number, telegramUserId: number, userChatId?: number): Promise<boolean> {
  const project = await projectOfGroup(chatId);
  if (!project) return false;
  const [u] = await db.select({ id: users.id, locale: users.locale }).from(users).where(eq(users.telegramChatId, String(telegramUserId)));
  const ok = u ? await mayJoinGroup(u.id, project.id) : false;
  const out = await tg(ok ? 'approveChatJoinRequest' : 'declineChatJoinRequest', { chat_id: chatId, user_id: telegramUserId });
  // ۳.۲۷.۰: ورود ثبت می‌شود — بیرون‌کردنِ بعدی همین شناسه را می‌شناسد.
  if (ok && out?.ok) await recordGroupMember(project.id, telegramUserId, u!.id);
  if (!ok && userChatId) {
    const tr = await translator(u?.locale ?? null);
    // ⚠️ بی نامِ پروژه (۳.۲۷.۰): غریبه‌ای که لینکِ لورفته دارد نامِ مشتری را نگیرد.
    await tg('sendMessage', {
      chat_id: userChatId,
      text: `⚠️ ${tr('عضویت در این گروه تأیید نشد: فقط اعضای تیمِ همان پروژه که تلگرامشان را در برنامه (پروفایل ← «اعلان‌ها و تلگرام») وصل کرده‌اند پذیرفته می‌شوند.')}`,
    });
  }
  return ok;
}

/** وضعیت‌هایی که یعنی «داخلِ گروه است». `restricted` فقط با `is_member`. */
const INSIDE = new Set(['creator', 'administrator', 'member']);
const isInside = (status: string, isMember?: boolean) => INSIDE.has(status) || (status === 'restricted' && isMember === true);

/**
 * کسی واردِ گروه شد یا رفت (`chat_member`، ۳.۲۷.۰) — هر راهی جز لینکِ ربات: ادمینِ
 * انسانی مستقیم اضافه کرد، لینکِ دیگری پخش شد، یا کسی که رفته بود برگشت. عضوِ مجاز
 * ثبت می‌شود و بقیه بیرون می‌روند. ⚠️ سازندهٔ گروه بیرون‌شدنی نیست و رباتِ دیگر را
 * بیرون نمی‌کنیم (شاید تیم عمداً گذاشته) — هر دو به مدیر خبر داده می‌شوند.
 */
export async function checkMemberChange(
  chatId: number, member: { id: number; is_bot?: boolean }, status: string, isMember?: boolean,
): Promise<'kept' | 'removed' | 'ignored'> {
  const project = await projectOfGroup(chatId);
  if (!project) return 'ignored';
  if (!isInside(status, isMember)) {
    await forgetGroupMember(project.id, member.id);
    return 'ignored';
  }
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.telegramChatId, String(member.id)));
  if (u && await mayJoinGroup(u.id, project.id)) {
    await recordGroupMember(project.id, member.id, u.id);
    return 'kept';
  }
  if (member.is_bot || status === 'creator') {
    await alertGroupManagers(project.id, 'outsider');
    return 'ignored';
  }
  const removed = await kick(String(chatId), member.id);
  await alertGroupManagers(project.id, removed ? 'outsider' : 'kick_failed');
  return removed ? 'removed' : 'ignored';
}

/** ربات از گروه بیرون رفت ← گروه از پروژه جدا؛ فهرستِ اعضای ثبت‌شده هم دیگر معنا ندارد. */
export async function forgetGroup(chatId: number): Promise<void> {
  const rows = await db.update(projects).set({ telegramGroupId: '', telegramGroupInvite: '' })
    .where(eq(projects.telegramGroupId, String(chatId))).returning({ id: projects.id });
  if (rows.length) await db.delete(telegramGroupMembers).where(inArray(telegramGroupMembers.projectId, rows.map((r) => r.id)));
}

/**
 * ربات هنوز در گروه است ولی دیگر مدیر نیست (۳.۲۷.۰) — نه دعوت می‌تواند، نه بیرون‌کردن.
 * لینکِ عضویت کنار می‌رود (پست‌های گروه هم تا مدیر شدنِ دوباره می‌ایستند، `postToProjectGroup`)
 * و مدیرانِ پروژه خبردار می‌شوند.
 */
export async function botLostAdmin(projectId: number): Promise<void> {
  const [row] = await db.select({ invite: projects.telegramGroupInvite }).from(projects).where(eq(projects.id, projectId));
  if (!row?.invite) return;
  await db.update(projects).set({ telegramGroupInvite: '' }).where(eq(projects.id, projectId));
  await alertGroupManagers(projectId, 'bot_not_admin');
}

/** گروهِ عادی که سوپرگروه شد شناسهٔ تازه می‌گیرد؛ لینکِ قبلی دیگر کار نمی‌کند. */
export async function migrateGroup(fromChatId: number, toChatId: number): Promise<number | null> {
  const rows = await db.update(projects).set({ telegramGroupId: String(toChatId), telegramGroupInvite: '' })
    .where(eq(projects.telegramGroupId, String(fromChatId))).returning({ id: projects.id });
  return rows[0]?.id ?? null;
}

export interface GroupInvite {
  link: string;
  /** تلگرامش را در برنامه وصل کرده؟ بی آن ربات او را نمی‌شناسد و درخواستش را رد می‌کند. */
  connected: boolean;
  /** همین الان عضوِ گروه است؟ `null` = وصل نیست یا تلگرام جواب نداد — نامعلوم. */
  joined: boolean | null;
}

/**
 * عضویتِ واقعی از خودِ تلگرام (۲.۴۳.۴) — ربات مدیرِ گروه است و `getChatMember` را دارد.
 * ⚠️ مهلتِ کوتاه: این روی بارگذاریِ صفحهٔ پروژه است؛ تلگرامِ کند صفحه را نگه نمی‌دارد،
 * فقط وضعیت «نامعلوم» می‌شود و همان دکمهٔ «پیوستن» ِ قبلی می‌آید.
 */
async function isInGroup(chatId: string, telegramUserId: string): Promise<boolean | null> {
  const { token } = await telegramCredentials();
  if (!token) return null;
  const res = await fetch(`https://api.telegram.org/bot${token}/getChatMember`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, user_id: Number(telegramUserId) }),
    signal: AbortSignal.timeout(3_000),
  }).catch(() => null);
  const out = res ? (await res.json().catch(() => null)) as TgResult : null;
  if (!out?.ok || !out.result) return null;
  const m = out.result as { status?: string; is_member?: boolean };
  return isInside(m.status ?? '', m.is_member);
}

/** لینکِ «پیوستن» و وضعیتِ عضویت برای صفحهٔ پروژه — فقط برای کسی که حقِ عضویت دارد. */
export async function groupInviteFor(actor: Actor, projectId: number): Promise<GroupInvite | null> {
  const row = await groupRow(projectId);
  if (!row?.invite) return null;
  if (!(await mayJoinGroup(actor.id, projectId))) return null;
  const [me] = await db.select({ chatId: users.telegramChatId }).from(users).where(eq(users.id, actor.id));
  // ⚠️ در چتِ خصوصی شناسهٔ چت همان شناسهٔ کاربرِ تلگرام است.
  const tgId = me?.chatId ?? '';
  return { link: row.invite, connected: tgId !== '', joined: tgId ? await isInGroup(String(row.chatId), tgId) : null };
}

/** لینکِ عضویت باطل می‌شود — گروه جدا شد یا به گروهِ دیگری وصل شد. */
export async function revokeInvite(projectId: number): Promise<void> {
  const [row] = await db.select({ chatId: projects.telegramGroupId, invite: projects.telegramGroupInvite }).from(projects).where(eq(projects.id, projectId));
  if (row?.chatId && row.invite) await tg('revokeChatInviteLink', { chat_id: row.chatId, invite_link: row.invite });
  await db.update(projects).set({ telegramGroupInvite: '' }).where(eq(projects.id, projectId));
}
