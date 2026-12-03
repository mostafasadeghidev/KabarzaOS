import { wholeSecondNow } from '@/domain/auth/session';
import { and, eq, gt } from 'drizzle-orm';
import { db } from '@/db/client';
import { auditLog, users } from '@/db/schema';
import { canSignIn, type MemberState } from '@/domain/people/offboarding';
import {
  checkResetToken, emailChangedMailLines, hashResetToken, inviteMailLines, newResetToken, resetExpiry, resetMailLines,
  roleLabelFor,
} from '@/domain/auth/reset';
import { checkPasswordPolicy, hashPassword } from '@/domain/auth/password';
import { mailEnabled, sendMail } from '@/server/mail/transport';
import { findUserByIdentifier } from '@/server/auth/identify';
import { revokeAllAccess } from '@/server/auth/revoke';
import { getCompany } from '@/server/people/profile-service';
import { getT } from '@/i18n/server';
import type { Actor, Role } from '@/domain/access/permissions';

/**
 * دعوت‌نامه و بازنشانیِ رمز — پورتِ `People::send_invite()` و مسیرِ
 * `wp_lostpassword_url` ِ وردپرس.
 *
 * ⚠️ پیش از این هیچ راهِ خودخدمتی نبود: کاربرِ تازه ایمیلی نمی‌گرفت و کسی که
 * رمزش را فراموش می‌کرد فقط با دخالتِ مدیر برمی‌گشت.
 */

function appBase(): string {
  return (process.env.APP_URL ?? '').replace(/\/$/, '');
}

export function resetLink(token: string): string {
  return `${appBase()}/reset?token=${encodeURIComponent(token)}`;
}

async function siteName(): Promise<string> {
  const c = await getCompany().catch(() => null);
  return (c?.name ?? '').trim() || 'KabarzaOS';
}

/** فاصلهٔ کمینهٔ دو ایمیلِ بازنشانی برای یک حساب. */
const RESET_COOLDOWN_MS = 2 * 60_000;

/** توکنِ تازه — قبلی (اگر بود) باطل می‌شود. فقط هش ذخیره می‌شود. */
export async function issueResetToken(userId: number, invite: boolean, now = new Date()): Promise<string> {
  const token = newResetToken();
  await db.update(users).set({
    resetTokenHash: hashResetToken(token),
    resetExpiresAt: resetExpiry(now, invite),
    invitePending: invite,
    updatedAt: now,
  }).where(eq(users.id, userId));
  return token;
}

/**
 * «رمزم را فراموش کرده‌ام».
 *
 * ⚠️ هرگز نمی‌گوید حسابی هست یا نه — پاسخ همیشه یکی است. حسابِ قطع‌شده یا
 * حذف‌شده توکن نمی‌گیرد (نمی‌تواند وارد شود که بخواهد رمز داشته باشد).
 */
export async function requestPasswordReset(identifier: string, now = new Date()): Promise<void> {
  const id = identifier.trim().toLowerCase();
  if (id === '') return;
  /*
   * ایمیلِ شخصی، نامِ کاربری یا نشانیِ صندوقِ شرکتی (۳.۱.۰). ⚠️ اگر با نشانیِ شرکتی
   * پیدا شد، لینک به **همان صندوقِ شرکتی** می‌رود که کاربر نوشته — صندوقی که خودش
   * دارد؛ نه به ایمیلِ شخصی که شاید در دسترسش نباشد.
   */
  const found = await findUserByIdentifier(id);
  const user = found?.user;
  const sendTo = found?.viaCompanyEmail ? id : null;
  if (!user || !canSignIn(user.memberState as MemberState, user.deletedAt !== null)) return;
  if (!(await mailEnabled())) return;
  /**
   * ⚠️ یک ایمیل در هر دو دقیقه برای هر حساب (۲.۵۷.۰): پیش از این هر کس می‌توانست
   * صندوقِ دیگری را با ایمیلِ بازنشانی پر کند (و هر بار پیوندِ قبلی باطل می‌شد).
   */
  const [recent] = await db.select({ id: auditLog.id }).from(auditLog).where(and(
    eq(auditLog.action, 'auth.reset_requested'),
    eq(auditLog.objectId, user.id),
    gt(auditLog.createdAt, new Date(now.getTime() - RESET_COOLDOWN_MS)),
  )).limit(1);
  if (recent) return;

  const token = await issueResetToken(user.id, false, now);
  const t = await getT();
  const mail = resetMailLines({ site: await siteName(), link: resetLink(token) }, t);
  await sendMail(sendTo ?? user.email, mail.subject, mail.body);
  await db.insert(auditLog).values({
    actorType: 'user', actorId: user.id, action: 'auth.reset_requested', objectType: 'user', objectId: user.id,
  });
}

export type CompleteResult = 'ok' | 'invalid' | 'expired' | 'policy';

/** تعیینِ رمز از راهِ لینک — دعوت را هم «مصرف» می‌کند (پورتِ `after_password_reset`). */
export async function completePasswordReset(token: string, password: string, now = new Date()): Promise<CompleteResult> {
  if (!token) return 'invalid';
  const rows = await db.select().from(users).where(eq(users.resetTokenHash, hashResetToken(token)));
  const user = rows[0];
  if (!user) return 'invalid';
  const check = checkResetToken({ resetTokenHash: user.resetTokenHash, resetExpiresAt: user.resetExpiresAt }, token, now);
  if (check !== 'ok') return check;
  if (!checkPasswordPolicy(password).ok) return 'policy';

  await db.update(users).set({
    passwordHash: await hashPassword(password),
    resetTokenHash: null,
    resetExpiresAt: null,
    invitePending: false,
    // ⚠️ بازنشانی یعنی «حسابم دستِ کسِ دیگری است» — همهٔ نشست‌ها بسته می‌شوند (۲.۵۷.۰).
    sessionsValidAfter: wholeSecondNow(now),
    updatedAt: now,
  }).where(eq(users.id, user.id));
  // …و توکن‌های MCP، اتصال‌های وب و پیوندِ تلگرام هم (`revokeAllAccess`).
  await revokeAllAccess(user.id, now);
  await db.insert(auditLog).values({
    actorType: 'user', actorId: user.id, action: 'auth.password_reset', objectType: 'user', objectId: user.id,
  });
  return 'ok';
}

export type InviteResult = 'sent' | 'no_mail' | 'no_user';

/**
 * دعوت‌نامه — پورتِ `send_invite()`: کاربرِ تازه لینکِ تعیینِ رمزِ ۳روزه، کاربرِ
 * موجود آدرسِ داشبورد. متن به زبانِ پنلِ **مدیر** ساخته می‌شود (همان رفتارِ افزونه).
 */
export async function sendInvite(actor: Actor, userId: number, role: Role, isNew: boolean): Promise<InviteResult> {
  const rows = await db.select({ email: users.email }).from(users).where(eq(users.id, userId));
  const email = rows[0]?.email ?? '';
  if (!email.includes('@')) return 'no_user';
  if (!(await mailEnabled())) return 'no_mail';

  const t = await getT();
  const link = isNew ? resetLink(await issueResetToken(userId, true)) : null;
  const mail = inviteMailLines({
    isNew, roleLabel: t(roleLabelFor(role)), site: await siteName(), link, dashboard: `${appBase()}/`,
  }, t);
  const sent = await sendMail(email, mail.subject, mail.body);
  await db.insert(auditLog).values({
    actorType: 'user', actorId: actor.id, action: 'person.invite', objectType: 'user', objectId: userId,
    after: { role, isNew, sent },
  });
  return sent ? 'sent' : 'no_mail';
}

/**
 * خبرِ تغییرِ ایمیلِ ورود به نشانیِ قبلی — از همان ترابریِ ایمیلِ بازنشانی.
 * ⚠️ بی SMTP بی‌صدا هیچ؛ هرگز throw نمی‌کند که ذخیرهٔ پروفایل را بشکند.
 */
export async function notifyEmailChanged(previous: string, next: string): Promise<boolean> {
  if (!previous.includes('@') || !(await mailEnabled())) return false;
  const t = await getT();
  const mail = emailChangedMailLines({ site: await siteName(), newEmail: next }, t);
  return sendMail(previous, mail.subject, mail.body).catch(() => false);
}
