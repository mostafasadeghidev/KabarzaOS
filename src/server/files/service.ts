import { randomUUID } from 'node:crypto';
import { assertNotFrozen, canManageProject, isClientOnly, projectRelation } from '@/server/projects/authority';
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import {
  accounts, attachments, company, files, ledger, onboardingTasks, projectClients, projectMembers, projectPayments, projects, userAvatars, userRoles, users,
} from '@/db/schema';
import { canSeeAvatar, type AccountRole } from '@/domain/people/avatar';
import { canSeeAccount } from '@/domain/finance/accounts';
import { can, canManageSection, type Actor } from '@/domain/access/permissions';
import { filterVisibleFor, ForbiddenError, visibleScopes } from '@/domain/access/guard';
import {
  assertAcceptable, disposition, FileRejected, kindOf, MAX_MEDIA, MAX_MEDIA_TOTAL, normalizeExternalUrl,
  safeDownloadName, storageKey, type Purpose,
} from '@/domain/files/upload';
import { deleteObject, ensureBucket, getObject, putObject } from './storage';
import { canPreview, makePreview, PREVIEW_MIME, stripMetadata } from './preview';
import * as projectRepo from '@/server/projects/repository';

/**
 * سرویسِ فایل.
 * ⚠️ همهٔ گاردها اینجا هستند، نه در مسیر یا صفحه (R-ARCH-01).
 */

export class FileNotFoundError extends Error {
  constructor() {
    super('file_not_found');
    this.name = 'FileNotFoundError';
  }
}

/* ------------------------------------------------------------------ *
 * ذخیره
 * ------------------------------------------------------------------ */

/**
 * ⚠️ R-FILE-02 — ترتیب حیاتی است: **اول** شیء در S3، **بعد** ردیفِ دیتابیس.
 * اگر نوشتنِ ردیف شکست بخورد، شیء پاک می‌شود. هیچ‌وقت نه ردیفِ بدونِ فایل
 * می‌ماند، نه فایلِ بی‌صاحب.
 */
async function storeFile(
  actor: Actor,
  blob: { name: string; mime: string; bytes: Uint8Array },
  purpose: Purpose,
): Promise<number> {
  // نوعِ اعلام‌شده و بایت‌های واقعی هر دو بررسی می‌شوند (R-FILE-05). نوعِ برگشتی ممکن است
  // نوعِ واقعیِ تصویر باشد، نه ادعا (JPEG با نامِ ‎.webp) ← ذخیره، پسوند و پیش‌نمایش با همین.
  const mime = assertAcceptable(
    { name: blob.name, mime: blob.mime, size: blob.bytes.byteLength, head: blob.bytes.subarray(0, 32) },
    purpose,
  );

  // ⚠️ بعد از سنجشِ نوع، پیش از ذخیره: GPS و بقیهٔ EXIF هرگز به مخزن نمی‌رسد (۲.۵۷.۰).
  const bytes = await stripMetadata(blob.bytes, mime);

  /**
   * ۳.۵.۰ — اگر مالک فضای ابری را انتخاب کرده، فایل آنجا می‌رود (`nc:<id>/…`)؛ نوشتنِ ناموفق
   * (قطعی، سهمیهٔ پر) بارگذاری را نمی‌شکند و فایل روی سرور می‌ماند تا «انتقال» بعداً ببردش.
   */
  const plainKey = storageKey(purpose, mime, randomUUID().replace(/-/g, ''));
  const { writePrefix, noteWriteFailure } = await import('./cloud-store');
  let key = `${await writePrefix()}${plainKey}`;
  try {
    if (key === plainKey) await ensureBucket();
    await putObject(key, bytes, mime);
  } catch (error) {
    if (key === plainKey) throw error;
    await noteWriteFailure(error);
    key = plainKey;
    await ensureBucket();
    await putObject(key, bytes, mime);
  }

  /**
   * نسخهٔ کوچکِ ۴۰۰ پیکسلی برای فهرست‌ها و آواتارها (R-FILE-16).
   * ⚠️ نساختنش خطا نیست — فایل بدونِ پیش‌نمایش هم کاملاً سالم است و
   * نمایش‌دهنده به اصلِ فایل برمی‌گردد.
   */
  let previewKey: string | null = null;
  if (canPreview(mime)) {
    const preview = await makePreview(bytes, mime);
    if (preview) {
      previewKey = `${key}.thumb.webp`;
      try {
        await putObject(previewKey, preview, PREVIEW_MIME);
      } catch {
        previewKey = null;
      }
    }
  }

  try {
    const rows = await db.insert(files).values({
      storageKey: key,
      previewKey,
      mime,
      size: bytes.byteLength,
      originalName: blob.name.slice(0, 200),
      purpose,
      uploadedBy: actor.id,
    }).returning({ id: files.id });
    return rows[0]!.id;
  } catch (error) {
    // ردیف ثبت نشد ← هیچ شیئی نباید بماند، نه اصل و نه پیش‌نمایش.
    await deleteObject(key).catch(() => {});
    if (previewKey) await deleteObject(previewKey).catch(() => {});
    throw error;
  }
}

/* ------------------------------------------------------------------ *
 * خواندنِ گیت‌شده
 * ------------------------------------------------------------------ */

export interface ServedFile {
  /**
   * کلیدِ شیئی که باید فرستاده شود (اصل یا نسخهٔ کوچک). ⚠️ بایت‌ها این‌جا
   * خوانده نمی‌شوند؛ مسیرِ فایل با `openObject` جریانش را مستقیم می‌فرستد.
   */
  key: string;
  mime: string;
  downloadName: string;
  disposition: 'inline' | 'attachment';
}

/**
 * ⚠️ R-FILE-03 — «کاربرِ واردشده» گارد نیست. این تابع می‌گوید *کدام* کاربر
 * *کدام* فایل را می‌بیند — پورتِ مستقیمِ `can_view_attachment()`.
 */
export async function canViewFile(actor: Actor, fileId: number): Promise<boolean> {
  /**
   * فقط مالک همه‌چیز را می‌بیند.
   * ⚠️ پیش‌تر `finance.view` هم این میان‌بر را داشت؛ یعنی حسابدارِ محدود (تگِ
   * «فقط حساب‌های اساین‌شده») هر فایلی — حتی پیوستِ تسکِ خصوصی و رسیدِ حساب‌های
   * دیگر — را با حدسِ شناسه می‌گرفت. حالا کاربرِ مالی فقط رسیدِ حساب‌های دامنهٔ
   * خودش را می‌بیند (`receiptVisible`)؛ مدیرِ مالی دامنه‌اش همهٔ حساب‌هاست.
   */
  if (actor.roles.includes('owner')) return true;

  /**
   * لوگوی شرکت — برای **هر کاربرِ واردشده**.
   *
   * ⚠️ این شاخه نبود و دو جا را می‌شکست: فاکتورِ پروژه (که کارفرما حق
   * دیدنش را دارد) لوگو را با ۴۰۳ خالی نشان می‌داد، و سایدبار هم نمی‌توانست
   * لوگو را برای عضو و کارفرما بیاورد. لوگو نشانِ عمومیِ شرکت است؛ همان
   * کسی که وارد شده، روی سربرگِ فاکتورش هم می‌بیندش.
   */
  const logo = await db.select({ fileId: company.logoFileId })
    .from(company).where(eq(company.id, 1));
  if (logo[0]?.fileId === fileId) return true;

  // بارگذارندهٔ خودِ فایل.
  const own = await db.select({ id: files.id }).from(files)
    .where(and(eq(files.id, fileId), eq(files.uploadedBy, actor.id)));
  if (own.length > 0) return true;

  // پیوستِ پروژه ← هر کس به آن پروژه دسترسی دارد.
  const attached = await db.select({
    projectId: attachments.projectId, taskId: attachments.taskId, commentId: attachments.commentId,
    reviewId: attachments.reviewId, onboardingItemId: attachments.onboardingItemId,
    libraryEntryId: attachments.libraryEntryId,
  }).from(attachments).where(eq(attachments.fileId, fileId));
  for (const row of attached) {
    /**
     * تصویرِ موردِ کتابخانهٔ کد و راهنما (۲.۳۷.۰): همهٔ تیم، و کارفرما فقط
     * تصویرِ راهنمایی که برای پروژهٔ خودش «کارفرما ببیند» خورده — همان گاردِ
     * تبِ پروژه (`server/library/service`).
     */
    if (row.libraryEntryId) {
      const { canSeeLibraryMedia } = await import('@/server/library/service');
      if (await canSeeLibraryMedia(actor, row.libraryEntryId)) return true;
      continue;
    }
    /**
     * فایلِ راهنمای آنبوردینگ (۲.۶.۰): پرونده‌خوانِ اعضا و ویرایشگرِ کتابخانه،
     * و از بقیه فقط کسی که کاری از همان آیتم در چک‌لیست دارد — خودِ عضوِ تازه
     * یا انجام‌دهندهٔ آن کار. ⚠️ عضوِ دیگرِ تیم با حدسِ شناسه چیزی نمی‌گیرد.
     */
    if (row.onboardingItemId) {
      if (can(actor, 'members.view') || can(actor, 'settings.manage')) return true;
      const mine = await db.select({ id: onboardingTasks.id }).from(onboardingTasks)
        .where(and(
          eq(onboardingTasks.itemId, row.onboardingItemId),
          or(eq(onboardingTasks.userId, actor.id), eq(onboardingTasks.assigneeUserId, actor.id)),
        ))
        .limit(1);
      if (mine.length > 0) return true;
      continue;
    }
    /**
     * ⚠️ رسانهٔ تسک (و یادداشتِ تسک) قاعدهٔ **خودِ تسک** را دارد، نه پروژه:
     * عکسِ تسکِ خصوصی را فقط کسی می‌بیند که آن تسک را می‌بیند. اگر این شاخه
     * نبود، هر عضو و کارفرمای پروژه با حدسِ شناسه عکسِ تسکِ خصوصی را می‌گرفت.
     * مناقصه‌گر هم رسانهٔ تسک را نمی‌بیند — نمای او فقط فایل‌های پروژه را دارد.
     */
    if (row.taskId) {
      if (await canSeeTask(actor, row.taskId)) return true;
      continue;
    }
    // پیوستِ بازبینی ← گاردِ خودِ بازبینی (مخاطبِ نقشی و «برای کارفرما»).
    if (row.reviewId) {
      const { canSeeReviewById } = await import('@/server/projects/reviews');
      if (await canSeeReviewById(actor, row.reviewId)) return true;
      continue;
    }
    if (row.projectId && await canAccessProject(actor, row.projectId)) return true;
    // کامنتِ پروژه برای مناقصه‌گر نیست؛ فقط فایلِ خودِ پروژه.
    if (row.commentId) continue;
    /**
     * ⚠️ مناقصه‌گر (غیرعضوی که نقشِ بازِ مناقصه دارد) فایل‌های پروژه را می‌بیند —
     * نمای مناقصه‌گر همین فهرست را نشانش می‌دهد تا پیش از قیمت‌دادن کار را
     * ببیند. پیش از این پیوندها ۴۰۳ می‌گرفتند (در نسخهٔ قبلی فایلِ پروژه
     * رسانهٔ عمومیِ وردپرس بود و باز می‌شد). رسیدها و بقیه همان گارد را دارند.
     */
    if (row.projectId) {
      const { isTenderBidder } = await import('@/server/projects/service');
      if (await isTenderBidder(actor, row.projectId)) return true;
    }
  }

  // تصویرِ شاخصِ پروژه ← همان قاعده.
  const cover = await db.select({ id: projects.id }).from(projects)
    .where(eq(projects.thumbnailFileId, fileId));
  for (const row of cover) {
    if (await canAccessProject(actor, row.id)) return true;
  }

  // آواتار ← همان قاعدهٔ `canSeeAvatar` (آینهٔ پنهان‌کردنِ نام).
  const avatar = await db.select({ userId: userAvatars.userId })
    .from(userAvatars).where(eq(userAvatars.fileId, fileId));
  for (const a of avatar) {
    if (await avatarVisible(actor, a.userId)) return true;
  }

  // رسیدِ حسابداری ← نام‌بردهٔ روی تراکنش، یا عضوی که پرداخت به او بوده،
  // یا کارفرمای پروژه‌ای که رسید به آن مربوط است.
  return receiptVisible(actor, fileId);
}

/** گاردِ آواتار — نقش‌های صاحبِ عکس از دیتابیس، تصمیم از دامنه. */
async function avatarVisible(actor: Actor, userId: number): Promise<boolean> {
  const roles = await db.select({ role: userRoles.role }).from(userRoles).where(eq(userRoles.userId, userId));
  return canSeeAvatar(
    { id: actor.id, roles: actor.roles as AccountRole[], canViewMembers: can(actor, 'members.view') },
    { id: userId, roles: roles.map((r) => r.role as AccountRole) },
  );
}

/**
 * آواتارِ یک شخص با **شناسهٔ خودِ او** — مسیرِ `/api/users/[id]/avatar`.
 *
 * ⚠️ چرا مسیرِ جدا: هر جا نامِ عضوی نمایش داده می‌شود شناسه‌اش هم هست، ولی
 * شناسهٔ فایلِ آواتارش نه. با این مسیر فهرست‌ها لازم نیست برای هر نام یک
 * کوئریِ آواتار بزنند. نبودنِ عکس و «اجازه نداری» هر دو «یافت نشد» است تا
 * از پاسخ معلوم نشود کسی عکس دارد یا نه؛ UI حرفِ اول را جایش می‌گذارد.
 */
export async function serveUserAvatar(actor: Actor, userId: number): Promise<ServedFile> {
  if (!await avatarVisible(actor, userId)) throw new FileNotFoundError();
  const [row] = await db.select({ storageKey: files.storageKey, previewKey: files.previewKey, mime: files.mime, name: files.originalName })
    .from(userAvatars).innerJoin(files, eq(files.id, userAvatars.fileId)).where(eq(userAvatars.userId, userId));
  if (!row) throw new FileNotFoundError();
  const usePreview = row.previewKey !== null;
  const mime = usePreview ? PREVIEW_MIME : row.mime;
  // ⚠️ فقط تصویرِ رستری inline — همان R-FILE-04.
  if (!mime.startsWith('image/') || mime === 'image/svg+xml') throw new FileNotFoundError();
  return {
    key: usePreview ? row.previewKey! : row.storageKey,
    mime,
    downloadName: safeDownloadName(row.name, row.mime),
    disposition: 'inline',
  };
}

async function receiptVisible(actor: Actor, fileId: number): Promise<boolean> {
  const rows = await db
    .select({
      id: ledger.id,
      accountId: ledger.accountId,
      accountScope: accounts.scope,
      payerUserId: ledger.payerUserId,
      receiverUserId: ledger.receiverUserId,
    })
    .from(ledger)
    .innerJoin(accounts, eq(accounts.id, ledger.accountId))
    .where(sql`${fileId} = any(${ledger.receiptIds})`);

  if (rows.length === 0) return false;

  /**
   * کاربرِ مالی ← رسیدِ تراکنشی که حسابش در دامنهٔ اوست (همان گاردِ دفترکل:
   * scope ِ خصوصی + `accountScope`/`canSeeAccount`).
   */
  if (can(actor, 'finance.view')) {
    const { accountScope } = await import('@/server/finance/service');
    const scope = await accountScope(actor);
    const scopes = visibleScopes(actor);
    for (const row of rows) {
      if (scopes.includes(row.accountScope as 'company' | 'private') && canSeeAccount(row.accountId, scope)) return true;
    }
  }

  for (const row of rows) {
    if (row.payerUserId === actor.id || row.receiverUserId === actor.id) return true;
  }

  const payments = await db
    .select({
      direction: projectPayments.direction,
      userId: projectPayments.userId,
      projectId: projectPayments.projectId,
    })
    .from(projectPayments)
    .where(inArray(projectPayments.ledgerId, rows.map((r) => r.id)));

  for (const pay of payments) {
    if (pay.direction === 'member_payout' && pay.userId === actor.id) return true;
    if ((pay.direction === 'incoming' || pay.direction === 'project_expense') && pay.projectId) {
      const isClient = await db.select({ id: projectClients.id }).from(projectClients)
        // ⚠️ کارفرمای قطع‌دسترسی (access_blocked) رسید را هم نمی‌بیند — همان قاعدهٔ صفحهٔ پروژه.
        .where(and(eq(projectClients.projectId, pay.projectId), eq(projectClients.userId, actor.id), eq(projectClients.accessBlocked, false)));
      if (isClient.length > 0) return true;
    }
  }
  return false;
}

/**
 * آیا این کاربر به این پروژه دسترسی دارد؟
 *
 * ⚠️ همان تصمیمِ `canViewProject` — نه یک نسخهٔ دوباره‌نویسی‌شده. نسخهٔ
 * قبلیِ این تابع عضویت را مستقیم می‌خواند و دو چیز را نمی‌دید: قطعِ دسترسی
 * (`access_blocked`) و دامنهٔ مدیرِ دفتر/مدیرِ پروژهٔ تگ‌دار. نتیجه: عضوی که
 * دسترسی‌اش قطع شده بود هنوز هر فایلِ پروژه را دانلود می‌کرد، و مدیرِ دفتر
 * روی فایل‌های دفترِ خودش ۴۰۳ می‌گرفت.
 *
 * ⚠️ برای غیرعضو، معیار **مدیریت** است نه دیدن: مجوزِ سراسریِ `projects.view`
 * کارتِ پروژه را باز می‌کند، فایل‌هایش را نه (R-FILE-03 — «گیت یعنی این
 * فایل، این کاربر»). `canManageProject` مدیرِ سراسری، مدیرِ دفترِ مالک و
 * مدیرِ پروژهٔ تگ‌دار را پوشش می‌دهد.
 *
 * ⚠️ scope ِ خصوصی فقط برای بینندهٔ **مجوزی** سنجیده می‌شود — عضو و کارفرمای
 * امضاشده پروژهٔ خصوصی‌شان را می‌بینند.
 */
async function canAccessProject(actor: Actor, projectId: number): Promise<boolean> {
  const rows = await db.select({ id: projects.id, scope: projects.scope })
    .from(projects)
    .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)));
  const project = rows[0];
  if (!project) return false;

  const relation = await projectRelation(actor.id, projectId);
  if (relation.isMember || relation.isClient) return !relation.accessBlocked;

  if (!visibleScopes(actor).includes(project.scope)) return false;
  return canManageProject(actor, projectId);
}

/**
 * آیا این بیننده این تسک را می‌بیند؟ همان دو گاردِ مودالِ تسک
 * (`getTaskDetail`): دسترسی به پروژه + قاعدهٔ تسکِ خصوصی (R-PROJ-14).
 */
async function canSeeTask(actor: Actor, taskId: number): Promise<boolean> {
  const task = await projectRepo.getTask(taskId);
  if (!task) return false;
  if (!await canAccessProject(actor, task.projectId)) return false;
  return filterVisibleFor(
    actor, [task], await canManageProject(actor, task.projectId), await isClientOnly(actor, task.projectId),
  ).length > 0;
}

/** فایل را برای سرو کردن آماده می‌کند — یا ۴۰۳ می‌دهد. */
export async function serveFile(
  actor: Actor,
  fileId: number,
  forceDownload = false,
  /**
   * نسخهٔ کوچک خواسته شده؟ اگر پیش‌نمایشی نباشد، بی‌سروصدا اصلِ فایل
   * برگردانده می‌شود — نه خطا؛ نبودنِ پیش‌نمایش نقص نیست.
   */
  wantPreview = false,
  /**
   * عضوِ سابقِ «فقط مالی» (۲.۵۷.۰): فقط رسید و آواتار — نه پیوست‌های پروژه.
   * ⚠️ پیش از این این مسیر وضعیتِ عضو را نمی‌دید و عضوِ اخراجی هنوز فایل‌های
   * پروژه‌هایش را دانلود می‌کرد.
   */
  offboarded = false,
): Promise<ServedFile> {
  const rows = await db.select().from(files).where(eq(files.id, fileId));
  const file = rows[0];
  if (!file) throw new FileNotFoundError();
  if (offboarded && file.purpose === 'attachment') throw new ForbiddenError('offboarded');

  if (!await canViewFile(actor, fileId)) throw new ForbiddenError('file.forbidden');

  /**
   * ⚠️ دانلودِ اجباری همیشه **اصلِ** فایل را می‌دهد: کاربری که «دانلود» را
   * می‌زند نسخهٔ فشرده‌شده نمی‌خواهد.
   */
  const usePreview = wantPreview && !forceDownload && file.previewKey !== null;

  return {
    key: usePreview ? file.previewKey! : file.storageKey,
    mime: usePreview ? PREVIEW_MIME : file.mime,
    downloadName: safeDownloadName(file.originalName, file.mime),
    // ⚠️ R-FILE-04 — SVG/HTML هرگز inline باز نمی‌شوند.
    disposition: disposition(file.mime, forceDownload),
  };
}

/* ------------------------------------------------------------------ *
 * پیوستِ پروژه
 * ------------------------------------------------------------------ */

async function assertProjectAccess(actor: Actor, projectId: number) {
  if (!await canAccessProject(actor, projectId)) throw new ForbiddenError('project.forbidden');
}

/** گاردِ افزودنِ فایل به پروژه — همان `addAttachment` (دسترسی + پروژهٔ منجمد) برای آپلودِ تکه‌ای. */
export async function assertCanAttach(actor: Actor, projectId: number): Promise<void> {
  await assertProjectAccess(actor, projectId);
  await assertNotFrozen(projectId, actor);
}

export async function listAttachments(actor: Actor, projectId: number) {
  await assertProjectAccess(actor, projectId);
  // ⚠️ همان شکل‌دهنده و همان ماسکِ نامِ صفحهٔ پروژه — دو مسیرِ موازی نمی‌سازیم.
  const { maskedProjectAttachments } = await import('@/server/projects/service');
  return maskedProjectAttachments(actor, projectId);
}

/**
 * «دانلودِ همه» ِ تبِ فایل‌های پروژه (۳.۹.۰) — همان فایل‌هایی که تبِ فایل‌ها نشان می‌دهد (فقط
 * پیوستِ خودِ پروژه، نه رسانهٔ تسک/کامنت)، و از آن‌ها **فقط** آنچه همین کاربر حقِ دیدنش را دارد
 * (`canViewFile` برای تک‌تک؛ همان گاردِ مسیرِ تک‌فایل). لینک‌های بیرونی در «لینک‌ها.txt».
 * ⚠️ عضوِ سابق (offboarded) پیوستِ پروژه نمی‌گیرد — مثلِ مسیرِ تک‌فایل.
 */
export async function projectFilesZip(actor: Actor, projectId: number, offboarded = false) {
  if (offboarded) throw new ForbiddenError('offboarded');
  await assertProjectAccess(actor, projectId);
  const [project] = await db.select({ title: projects.title }).from(projects).where(eq(projects.id, projectId));
  if (!project) throw new FileNotFoundError();
  const rows = await db
    .select({
      kind: attachments.kind, label: attachments.label, externalUrl: attachments.externalUrl,
      fileId: files.id, storageKey: files.storageKey, originalName: files.originalName, mime: files.mime,
      size: files.size, createdAt: attachments.createdAt,
    })
    .from(attachments)
    .leftJoin(files, eq(files.id, attachments.fileId))
    .where(and(
      eq(attachments.projectId, projectId),
      isNull(attachments.taskId), isNull(attachments.commentId), isNull(attachments.reviewId),
    ))
    .orderBy(attachments.id);

  const fileRows = [];
  for (const r of rows) {
    if (r.kind === 'link' || r.fileId === null || r.storageKey === null) continue;
    if (await canViewFile(actor, r.fileId)) fileRows.push(r);
  }
  const links = rows.filter((r) => r.kind === 'link' && r.externalUrl);
  return {
    title: project.title,
    files: fileRows.map((r) => ({
      name: safeDownloadName(r.originalName ?? '', r.mime ?? ''),
      key: r.storageKey!,
      size: r.size ?? 0,
      date: r.createdAt,
    })),
    links: links.map((r) => ({ label: r.label ?? '', url: r.externalUrl! })),
  };
}

export async function addAttachment(
  actor: Actor,
  projectId: number,
  blob: { name: string; mime: string; bytes: Uint8Array },
  label: string,
) {
  await assertProjectAccess(actor, projectId);
  // ⚠️ پروژهٔ منجمد فایلِ تازه نمی‌گیرد (`handle_add_attachment`).
  await assertNotFrozen(projectId, actor);

  const fileId = await storeFile(actor, blob, 'attachment');
  await db.insert(attachments).values({
    projectId,
    fileId,
    userId: actor.id,
    kind: kindOf(blob.mime),
    label: label.trim().slice(0, 200),
  });
  return fileId;
}

/* ------------------------------------------------------------------ *
 * رسانهٔ تسک و کامنت
 * ------------------------------------------------------------------ */

export type UploadBlob = { name: string; mime: string; bytes: Uint8Array };
export interface StoredUpload { fileId: number; kind: 'image' | 'video' | 'file' }

/**
 * ذخیرهٔ رسانهٔ یک ارسال — **همه یا هیچ**.
 *
 * ⚠️ گاردی اینجا نیست: فراخوان (سرویسِ پروژه) پیش از این گاردِ تسک یا
 * کامنتِ خودش را گذرانده و پس از این، ردیفِ `attachments` را در همان
 * تراکنشی می‌نویسد که خودِ یادداشت یا کامنت را. اگر آن تراکنش شکست خورد،
 * `discardUploads` فایل‌ها را پس می‌گیرد تا هیچ فایلِ بی‌صاحبی نماند.
 *
 * ⚠️ همهٔ فایل‌ها **پیش از** ذخیرهٔ اولی سنجیده می‌شوند؛ وگرنه عکسِ سوم که
 * رد می‌شد، دو عکسِ اول را یتیم در باکت جا می‌گذاشت.
 */
export async function storeUploads(actor: Actor, blobs: readonly UploadBlob[]): Promise<StoredUpload[]> {
  if (blobs.length === 0) return [];
  if (blobs.length > MAX_MEDIA) throw new FileRejected('file.too_many');
  const total = blobs.reduce((sum, b) => sum + b.bytes.byteLength, 0);
  if (total > MAX_MEDIA_TOTAL) throw new FileRejected('file.too_large');
  for (const blob of blobs) {
    assertAcceptable(
      { name: blob.name, mime: blob.mime, size: blob.bytes.byteLength, head: blob.bytes.subarray(0, 32) },
      'attachment',
    );
  }

  const stored: StoredUpload[] = [];
  try {
    for (const blob of blobs) {
      stored.push({ fileId: await storeFile(actor, blob, 'attachment'), kind: kindOf(blob.mime.toLowerCase()) });
    }
  } catch (error) {
    await discardUploads(stored);
    throw error;
  }
  return stored;
}

/** پس‌گرفتنِ فایل‌هایی که ردیفشان نوشته نشد. */
export async function discardUploads(uploads: readonly StoredUpload[]): Promise<void> {
  for (const u of uploads) await removeFile(u.fileId).catch(() => {});
}

/** ⚠️ R-FILE-08 — هیچ فایلی گرفته نمی‌شود؛ فقط نشانی. پس SSRF ندارد. */
export async function addLink(actor: Actor, projectId: number, rawUrl: string, label: string) {
  // ⚠️ پروژهٔ منجمد پیوستِ تازه نمی‌گیرد (`handle_add_link`).
  await assertNotFrozen(projectId, actor);
  await assertProjectAccess(actor, projectId);

  const url = normalizeExternalUrl(rawUrl);
  if (!url) throw new ForbiddenError('link.invalid');

  await db.insert(attachments).values({
    projectId,
    externalUrl: url,
    userId: actor.id,
    kind: 'link',
    label: label.trim().slice(0, 200),
  });
}

/**
 * ⚠️ R-FILE-09 — بارگذارنده یا مدیر. و R-FILE-10 — ردیف که رفت، فایل هم برود؛
 * ولی لینکِ بیرونی فایلی ندارد.
 */
export async function deleteAttachment(actor: Actor, attachmentId: number) {
  const rows = await db.select().from(attachments).where(eq(attachments.id, attachmentId));
  const row = rows[0];
  // ⚠️ فایلِ راهنمای آنبوردینگ مسیرِ حذفِ خودش را دارد (`deleteLibraryMedia`، با
  // `settings.manage`)؛ اینجا گاردِ پروژه است و «مدیرِ پروژه‌ها» نباید از این راه پاکش کند.
  // ⚠️ تصویرِ کتابخانهٔ کد و راهنما هم مسیرِ خودش را دارد (`deleteLibraryMedia`).
  if (!row || row.onboardingItemId || row.libraryEntryId) throw new FileNotFoundError();

  if (row.projectId) await assertProjectAccess(actor, row.projectId);
  // ⚠️ پروژهٔ منجمد پیوستش هم حذف نمی‌شود — همان قفلی که افزودن دارد (`block_if_frozen`).
  if (row.projectId) await assertNotFrozen(row.projectId, actor);
  if (row.userId !== actor.id && !canManageSection(actor, 'projects')) {
    throw new ForbiddenError('attachment.not_yours');
  }

  await db.delete(attachments).where(eq(attachments.id, attachmentId));
  if (row.fileId) await removeFile(row.fileId);
}

/**
 * سنجاق/برداشتنِ سنجاقِ پیوست یا لینکِ پروژه (۲.۳.۰).
 * ⚠️ همان قاعدهٔ حذف: بارگذارنده یا مدیرِ **همین پروژه** (مدیرِ پروژه/تیم هم)؛
 * و پروژهٔ منجمد دست نمی‌خورد.
 */
export async function setAttachmentPinned(actor: Actor, attachmentId: number, pinned: boolean) {
  const rows = await db.select().from(attachments).where(eq(attachments.id, attachmentId));
  const row = rows[0];
  if (!row || !row.projectId || row.taskId || row.commentId || row.reviewId) throw new FileNotFoundError();

  await assertProjectAccess(actor, row.projectId);
  await assertNotFrozen(row.projectId, actor);
  if (row.userId !== actor.id && !(await canManageProject(actor, row.projectId))) {
    throw new ForbiddenError('attachment.not_yours');
  }
  await db.update(attachments).set({ pinned, updatedAt: new Date() }).where(eq(attachments.id, attachmentId));
}

/* ------------------------------------------------------------------ *
 * تصویرِ شاخص و آواتار
 * ------------------------------------------------------------------ */

export async function setProjectThumbnail(
  actor: Actor,
  projectId: number,
  blob: { name: string; mime: string; bytes: Uint8Array },
) {
  /**
   * ⚠️ مدیرِ **همین پروژه** (سراسری، مدیرِ پروژه، مدیرِ دفتر) — همان کسی که فرمِ
   * ویرایش و ساخت را دارد. پیش از این مجوزِ سراسری لازم بود: فرم برای مدیرِ
   * دفتر انتخابگرِ تصویر نشان می‌داد و ذخیره بی‌صدا شکست می‌خورد.
   */
  if (!(await canManageProject(actor, projectId))) throw new ForbiddenError('projects.manage');
  await assertProjectAccess(actor, projectId);

  const previous = await db.select({ fileId: projects.thumbnailFileId })
    .from(projects).where(eq(projects.id, projectId));

  const fileId = await storeFile(actor, blob, 'avatar');
  await db.update(projects).set({ thumbnailFileId: fileId, updatedAt: new Date() })
    .where(eq(projects.id, projectId));

  // تصویرِ قبلی دیگر به کسی وصل نیست.
  const old = previous[0]?.fileId;
  if (old) await removeFile(old);
  return fileId;
}

/**
 * برداشتنِ تصویرِ شاخص — پروژه به تک‌نگارِ رنگی برمی‌گردد (admin #99؛ پیش از
 * این تصویر فقط جایگزین می‌شد). فایل هم پاک می‌شود؛ به چیزِ دیگری وصل نیست.
 */
export async function removeProjectThumbnail(actor: Actor, projectId: number) {
  if (!(await canManageProject(actor, projectId))) throw new ForbiddenError('projects.manage');
  await assertProjectAccess(actor, projectId);
  const [row] = await db.select({ fileId: projects.thumbnailFileId }).from(projects).where(eq(projects.id, projectId));
  if (!row?.fileId) return;
  await db.update(projects).set({ thumbnailFileId: null, updatedAt: new Date() }).where(eq(projects.id, projectId));
  await removeFile(row.fileId);
}

export async function setAvatar(
  actor: Actor,
  userId: number,
  blob: { name: string; mime: string; bytes: Uint8Array },
) {
  // آدم می‌تواند آواتارِ خودش را عوض کند؛ آواتارِ دیگری فقط با مدیریتِ اعضا.
  if (userId !== actor.id && !canManageSection(actor, 'members')
    // مدیرِ دفتر برای کارفرمای دفترِ خودش (۲.۴۴.۰).
    && !(await (await import('@/server/people/service')).isOfficeClientOf(actor, userId))) {
    throw new ForbiddenError('members.manage');
  }

  const previous = await db.select({ fileId: userAvatars.fileId })
    .from(userAvatars).where(eq(userAvatars.userId, userId));

  const fileId = await storeFile(actor, blob, 'avatar');
  await db.insert(userAvatars).values({ userId, fileId })
    .onConflictDoUpdate({
      target: userAvatars.userId,
      set: { fileId, updatedAt: new Date() },
    });

  const old = previous[0]?.fileId;
  if (old) await removeFile(old);
  return fileId;
}

/**
 * حذفِ تصویرِ پروفایل و برگشت به تک‌نگار — پورتِ `kteam_avatar_remove` →
 * `set_avatar_id(0)`. پیش از این کاربر فقط می‌توانست عکس را **عوض** کند.
 */
export async function removeAvatar(actor: Actor, userId: number): Promise<void> {
  if (userId !== actor.id && !canManageSection(actor, 'members')
    // مدیرِ دفتر برای کارفرمای دفترِ خودش (۲.۴۴.۰).
    && !(await (await import('@/server/people/service')).isOfficeClientOf(actor, userId))) {
    throw new ForbiddenError('members.manage');
  }
  const previous = await db.select({ fileId: userAvatars.fileId })
    .from(userAvatars).where(eq(userAvatars.userId, userId));
  await db.delete(userAvatars).where(eq(userAvatars.userId, userId));
  const old = previous[0]?.fileId;
  if (old) await removeFile(old);
}

/** شناسهٔ آواتارِ چند کاربر — یک کوئری، نه یکی به‌ازای هر نفر (R-PERF-01). */
export async function avatarsFor(userIds: number[]): Promise<Map<number, number>> {
  if (userIds.length === 0) return new Map();
  const rows = await db.select({ userId: userAvatars.userId, fileId: userAvatars.fileId })
    .from(userAvatars).where(inArray(userAvatars.userId, userIds));
  return new Map(rows.map((r) => [r.userId, r.fileId]));
}

/* ------------------------------------------------------------------ *
 * حذفِ فایل
 * ------------------------------------------------------------------ */

/**
 * حذفِ ردیف و شیء.
 * ⚠️ اول شیء پاک می‌شود بعد ردیف؛ اگر برعکس بود و ردیف می‌رفت ولی شیء نه،
 * دیگر هیچ‌وقت نمی‌فهمیدیم آن شیء مالِ چه بوده و برای همیشه می‌ماند.
 */
async function removeFile(fileId: number) {
  const rows = await db.select({ storageKey: files.storageKey, previewKey: files.previewKey })
    .from(files).where(eq(files.id, fileId));
  const row = rows[0];
  if (!row?.storageKey) return;

  await deleteObject(row.storageKey).catch(() => {});
  // ⚠️ پیش‌نمایش هم باید برود، وگرنه در باکت یتیم می‌ماند (R-FILE-10).
  if (row.previewKey) await deleteObject(row.previewKey).catch(() => {});
  await db.delete(files).where(eq(files.id, fileId));
}

export { FileRejected };

/* ------------------------------------------------------------------ *
 * رسیدهای ردیفِ دفتر
 * ------------------------------------------------------------------ */

/**
 * ذخیرهٔ فایلِ رسید.
 * ⚠️ گاردش مالی است، نه پروژه — رسید سندِ مالی است و فهرستِ نوعِ
 * محدودتری دارد (فقط تصویر و PDF).
 */
export async function storeReceipt(
  actor: Actor,
  blob: { name: string; mime: string; bytes: Uint8Array },
): Promise<number> {
  if (!canManageSection(actor, 'finance')) throw new ForbiddenError('finance.manage');
  return storeFile(actor, blob, 'receipt');
}

/** حذفِ فایل‌هایی که دیگر به هیچ ردیفی وصل نیستند (R-FILE-10). */
export async function removeFiles(fileIds: readonly number[]): Promise<void> {
  for (const id of fileIds) await removeFile(id);
}

/** اطلاعاتِ نمایشیِ چند فایل — یک کوئری (R-PERF-01). */
export async function fileSummaries(fileIds: readonly number[]) {
  if (fileIds.length === 0) return [];
  const rows = await db
    .select({
      id: files.id,
      mime: files.mime,
      size: files.size,
      originalName: files.originalName,
    })
    .from(files)
    .where(inArray(files.id, [...fileIds]));

  // ترتیبِ ذخیره‌شده حفظ می‌شود، نه ترتیبِ دلخواهِ دیتابیس.
  const byId = new Map(rows.map((r) => [r.id, r]));
  return fileIds
    .map((id) => byId.get(id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .map((r) => ({ ...r, href: `/api/files/${r.id}`, kind: kindOf(r.mime) }));
}

/**
 * لوگوی شرکت.
 *
 * ⚠️ فقط مالک: لوگو روی هر فاکتوری که بیرون می‌رود می‌نشیند، یعنی هویتِ
 * حقوقیِ شرکت. همان گاردِ `saveCompany`.
 *
 * ⚠️ فایلِ قبلی پاک می‌شود، مثلِ آواتار: لوگوی جایگزین‌شده به هیچ ردیفی وصل
 * نیست و فقط فضا می‌گیرد.
 */
/** حذفِ لوگوی شرکت — پورتِ «حذفِ لوگو» ِ تبِ اطلاعاتِ شرکت: فقط مالک؛ فایل هم آزاد می‌شود. */
export async function removeCompanyLogo(actor: Actor): Promise<void> {
  if (!actor.roles.includes('owner')) throw new ForbiddenError('company.owner_only');
  const previous = await db.select({ fileId: company.logoFileId })
    .from(company).where(eq(company.id, 1));
  await db.insert(company).values({ id: 1, logoFileId: null })
    .onConflictDoUpdate({ target: company.id, set: { logoFileId: null, updatedAt: new Date() } });
  const old = previous[0]?.fileId;
  if (old) await removeFile(old);
}

export async function setCompanyLogo(
  actor: Actor,
  blob: { name: string; mime: string; bytes: Uint8Array },
) {
  if (!actor.roles.includes('owner')) throw new ForbiddenError('company.owner_only');

  const previous = await db.select({ fileId: company.logoFileId })
    .from(company).where(eq(company.id, 1));

  const fileId = await storeFile(actor, blob, 'avatar');
  await db.insert(company).values({ id: 1, logoFileId: fileId })
    .onConflictDoUpdate({
      target: company.id,
      set: { logoFileId: fileId, updatedAt: new Date() },
    });

  const old = previous[0]?.fileId;
  if (old) await removeFile(old);
  return fileId;
}

/* ------------------------------------------------------------------ *
 * لوگوی عمومیِ شرکت
 * ------------------------------------------------------------------ */

/**
 * لوگوی شرکت برای صفحه‌های **بیرونِ** ورود (ورود، بازنشانیِ رمز، نصب).
 *
 * ⚠️ نه یک مسیرِ بی‌گارد: R-FILE-01 می‌گوید هیچ آدرسی بدونِ احراز هویت بایت
 * بیرون نمی‌دهد، و همین‌طور می‌ماند. به‌جایش خودِ صفحه نسخهٔ کوچک را می‌خواند
 * و به‌شکلِ `data:` داخلِ HTML می‌گذارد — فقط همان یک فایلی که در تنظیماتِ
 * شرکت به‌عنوانِ لوگو ثبت شده (اطلاعاتِ عمومی، مثلِ نام روی سربرگِ فاکتور).
 * فقط تصویرِ غیرِ SVG (R-FILE-04)؛ چیزِ دیگری اگر ثبت شده باشد، بی‌لوگو می‌ماند.
 */
export async function companyLogoDataUrl(): Promise<string | null> {
  const [row] = await db.select({ logoFileId: company.logoFileId }).from(company).where(eq(company.id, 1));
  if (!row?.logoFileId) return null;
  const [file] = await db.select().from(files).where(eq(files.id, row.logoFileId));
  if (!file || !file.mime.startsWith('image/')) return null;
  const usePreview = file.previewKey !== null;
  const mime = usePreview ? PREVIEW_MIME : file.mime;
  if (mime === 'image/svg+xml') return null;
  const bytes = await getObject(usePreview ? file.previewKey! : file.storageKey);
  return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
}

/**
 * بایت‌های لوگوی شرکت برای **ساختنِ** آیکونِ برنامه (فاوآیکون) — نه برای
 * فرستادنِ مستقیم.
 *
 * ⚠️ مسیرِ آیکون (`/brand-icon`) هم مثلِ صفحهٔ ورود فقط همین یک لوگو را
 * می‌شناسد، شناسه‌ای نمی‌گیرد و فایل را **دوباره می‌سازد** (PNG ِ کوچکِ تازه
 * با sharp)؛ پس هیچ فایلِ ذخیره‌شده‌ای عیناً بی‌ورود بیرون نمی‌رود و اطلاعاتِ
 * پنهانِ عکس (EXIF، موقعیت) هم با آن نمی‌رود. همان قیدهای `companyLogoDataUrl`:
 * فقط تصویر و هرگز SVG.
 * نسخهٔ اصلی بر پیش‌نمایش مقدم است: آیکونِ ۵۱۲ پیکسلی از پیش‌نمایشِ کوچک تار می‌شد.
 */
export async function companyLogoImage(): Promise<Buffer | null> {
  const ref = await companyLogoRef();
  return ref ? ref.load() : null;
}

/**
 * شناسهٔ فایلِ لوگو + خوانندهٔ تنبلِ بایت‌هایش — برای کشِ `/brand-icon`.
 * ⚠️ فایلِ ذخیره‌شده هرگز درجا عوض نمی‌شود (لوگوی تازه = ردیفِ تازه)، پس شناسه
 * کلیدِ کشِ کافی است و بایت‌ها فقط بارِ اول خوانده می‌شوند.
 */
export async function companyLogoRef(): Promise<{ fileId: number; load: () => Promise<Buffer> } | null> {
  const [row] = await db.select({ logoFileId: company.logoFileId }).from(company).where(eq(company.id, 1));
  if (!row?.logoFileId) return null;
  const [file] = await db.select().from(files).where(eq(files.id, row.logoFileId));
  if (!file || !file.mime.startsWith('image/')) return null;
  const original = file.mime !== 'image/svg+xml';
  if (!original && !file.previewKey) return null;
  return {
    fileId: file.id,
    load: async () => Buffer.from(await getObject(original ? file.storageKey : file.previewKey!)),
  };
}
