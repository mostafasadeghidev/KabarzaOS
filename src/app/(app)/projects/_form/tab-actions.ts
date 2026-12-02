'use server';

import { isTooLong, TEXT_TOO_LONG, textLimitMessage } from '@/domain/access/text-limit';
import { revalidatePath } from 'next/cache';
import { requireActor } from '@/server/auth';
import { redirect } from 'next/navigation';
import {
  addComment, BidError, claimTask, deleteComment, deleteProject, deleteQaItem,
  lightenProject, patchTask, removeQaRole, setArchived, setTaskStatus, submitBid,
  toggleCommentStatus, removeProjectMember,
} from '@/server/projects/service';
import { ForbiddenError } from '@/domain/access/guard';
import { FrozenProjectError } from '@/server/projects/authority';
import { mediaError, mediaFrom } from './media-form';

/** پیامِ ردِ کار روی پروژهٔ منجمد (بایگانی، کنسل، نگه‌داشته). */
const FROZEN_MESSAGE = 'این پروژه بایگانی/بسته است و تغییر نمی‌پذیرد.';
import { LightenError, ProjectDeleteError } from '@/domain/projects/lifecycle';
import { BID_MESSAGES } from '@/domain/projects/tender';
import { getT } from '@/i18n/server';
import { format } from '@/domain/money/money';

/**
 * اقدام‌های تب‌های صفحهٔ پروژه — معادلِ AJAXهای مودالِ نسخهٔ قبلی:
 *
 * ·.
 */

export interface TabActionState {
  error?: string;
  ok?: boolean;
}

/**
 * ویرایشِ جزئی/گروهیِ تسک از فهرست و برد (۳.۱۶.۰) — هر تسک جدا از همان `updateTask` می‌گذرد، پس
 * تسکی که اجازه‌اش نیست رد می‌شود و بقیه انجام می‌شوند؛ شمارِ ناموفق‌ها برمی‌گردد.
 */
export async function patchTasksAction(
  taskIds: number[],
  patch: { priorityTagId?: number | null; assignedTo?: number | null; dueDate?: string | null; startDate?: string | null },
): Promise<TabActionState & { failed?: number }> {
  const ids = [...new Set(taskIds.filter((id) => Number.isInteger(id) && id > 0))].slice(0, 200);
  if (ids.length === 0) return { ok: true };
  if (patch.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(patch.dueDate)) return { error: 'تاریخ نامعتبر است.' };
  if (patch.startDate && !/^\d{4}-\d{2}-\d{2}$/.test(patch.startDate)) return { error: 'تاریخ نامعتبر است.' };
  // شروعِ بعد از ددلاین در فرم خطاست؛ اینجا هم — انتخابگر همیشه مرتب می‌فرستد، پس فقط درخواستِ دستی.
  if (patch.startDate && patch.dueDate && patch.startDate > patch.dueDate) return { error: 'شروع باید پیش از ددلاین باشد.' };
  let actor;
  try { actor = await requireActor(); } catch { return { error: 'اجازهٔ ویرایشِ تسک ندارید.' }; }
  const projects = new Set<number>();
  let failed = 0;
  let lastError: unknown = null;
  for (const id of ids) {
    try { projects.add(await patchTask(actor, id, patch)); } catch (error) { failed++; lastError = error; }
  }
  for (const p of projects) revalidatePath(`/projects/${p}`);
  if (projects.size > 0) revalidatePath('/projects');
  if (failed === ids.length) {
    if (lastError instanceof FrozenProjectError) return { error: FROZEN_MESSAGE };
    if (lastError instanceof ForbiddenError) return { error: 'اجازهٔ ویرایشِ این تسک‌ها را ندارید.' };
    return { error: 'تغییر ثبت نشد.' };
  }
  return { ok: true, failed };
}

export async function setTaskStatusAction(taskId: number, statusTagId: number | null): Promise<TabActionState> {
  try {
    const actor = await requireActor();
    const projectId = await setTaskStatus(actor, taskId, statusTagId);
    revalidatePath(`/projects/${projectId}`);
    revalidatePath('/projects');
  } catch (error) {
    // ⚠️ پروژهٔ منجمد پیامِ خودش را دارد، نه «انجام نشد» (F#9).
    if (error instanceof FrozenProjectError) return { error: FROZEN_MESSAGE };
    // ۲.۳۹.۰ — وضعیت مالِ صاحبِ کار است؛ پیام بگوید چرا، نه فقط «اجازه ندارید».
    if (error instanceof ForbiddenError && error.required === 'task.status_not_yours') {
      return { error: 'وضعیتِ این تسک را فقط مسئولِ آن یا مدیرِ پروژه عوض می‌کند.' };
    }
    if (error instanceof ForbiddenError) return { error: 'اجازهٔ تغییرِ وضعیتِ تسک ندارید.' };
    return { error: 'وضعیتِ تسک ثبت نشد.' };
  }
  return { ok: true };
}

export async function toggleCommentAction(commentId: number): Promise<TabActionState> {
  try {
    const actor = await requireActor();
    const projectId = await toggleCommentStatus(actor, commentId);
    revalidatePath(`/projects/${projectId}`);
    revalidatePath('/projects');
  } catch (error) {
    // ⚠️ پروژهٔ منجمد پیامِ خودش را دارد، نه «انجام نشد» (F#9).
    if (error instanceof FrozenProjectError) return { error: FROZEN_MESSAGE };
    if (error instanceof ForbiddenError) return { error: 'اجازهٔ تغییرِ وضعیتِ کامنت ندارید.' };
    return { error: 'وضعیتِ کامنت ثبت نشد.' };
  }
  return { ok: true };
}

export async function addCommentAction(_prev: TabActionState, formData: FormData): Promise<TabActionState> {
  const projectId = Number(formData.get('projectId'));
  const body = String(formData.get('body') ?? '');
  const parentId = Number(formData.get('parentId') ?? 0) || null;

  if (!Number.isInteger(projectId) || projectId <= 0) return { error: 'پروژه معتبر نیست.' };
  const media = await mediaFrom(formData);
  // کامنتِ فقط‌عکس هم کامنت است — «این قسمت را ببینید» با یک اسکرین‌شات.
  if (body.trim() === '' && media.length === 0) return { error: 'متنِ کامنت خالی است.' };
  if (isTooLong(body)) return { error: TEXT_TOO_LONG };

  try {
    const actor = await requireActor();
    await addComment(actor, projectId, body, parentId, media);
  } catch (error) {
    const rejected = mediaError(error);
    if (rejected) return { error: rejected };
    // ⚠️ پروژهٔ منجمد پیامِ خودش را دارد، نه «انجام نشد» (F#9).
    if (error instanceof FrozenProjectError) return { error: FROZEN_MESSAGE };
    const limited = textLimitMessage(error);
    if (limited) return { error: limited };
    if (error instanceof ForbiddenError) return { error: 'اجازهٔ ثبتِ کامنت ندارید.' };
    return { error: 'کامنت ثبت نشد.' };
  }
  revalidatePath(`/projects/${projectId}`);
  revalidatePath('/projects');
  return { ok: true };
}

export async function setArchivedAction(projectId: number, archived: boolean): Promise<TabActionState> {
  try {
    const actor = await requireActor();
    await setArchived(actor, projectId, archived);
  } catch (error) {
    // ⚠️ پروژهٔ منجمد پیامِ خودش را دارد، نه «انجام نشد» (F#9).
    if (error instanceof FrozenProjectError) return { error: FROZEN_MESSAGE };
    if (error instanceof ForbiddenError) return { error: 'اجازهٔ بایگانی ندارید.' };
    return { error: 'بایگانی ثبت نشد.' };
  }
  revalidatePath(`/projects/${projectId}`);
  revalidatePath('/projects');
  return { ok: true };
}

/** سبک‌سازی — برگشت‌ناپذیر، فقط روی پروژهٔ بایگانی‌شده (R-PROJ-06). */
export async function lightenAction(projectId: number): Promise<TabActionState> {
  try {
    const actor = await requireActor();
    await lightenProject(actor, projectId);
  } catch (error) {
    // ⚠️ پروژهٔ منجمد پیامِ خودش را دارد، نه «انجام نشد» (F#9).
    if (error instanceof FrozenProjectError) return { error: FROZEN_MESSAGE };
    if (error instanceof LightenError) {
      return {
        error: error.code === 'not_archived'
          ? 'برای سبک‌سازی، ابتدا پروژه را بایگانی کنید.'
          : 'این پروژه از قبل سبک شده است.',
      };
    }
    if (error instanceof ForbiddenError) return { error: 'اجازهٔ سبک‌سازی ندارید.' };
    return { error: 'سبک‌سازی انجام نشد.' };
  }
  revalidatePath(`/projects/${projectId}`);
  revalidatePath('/projects');
  return { ok: true };
}

export interface DeleteActionState extends TabActionState {
  /** برای نمایشِ پیامِ دقیقِ هر حالت. */
  code?: 'locked' | 'needs_confirmation' | 'title_mismatch';
}

/** حذفِ پروژه — سه‌حالته (R-PROJ-01/03/04). */
export async function deleteProjectAction(
  _prev: DeleteActionState,
  formData: FormData,
): Promise<DeleteActionState> {
  const projectId = Number(formData.get('projectId'));
  if (!Number.isInteger(projectId) || projectId <= 0) return { error: 'پروژه معتبر نیست.' };

  const rawMode = String(formData.get('mode') ?? '');
  const mode = rawMode === 'full' || rawMode === 'detach' ? rawMode : undefined;
  const confirmTitle = String(formData.get('confirmTitle') ?? '');

  try {
    const actor = await requireActor();
    await deleteProject(actor, projectId, { mode, confirmTitle });
  } catch (error) {
    // ⚠️ پروژهٔ منجمد پیامِ خودش را دارد، نه «انجام نشد» (F#9).
    if (error instanceof FrozenProjectError) return { error: FROZEN_MESSAGE };
    if (error instanceof ProjectDeleteError) {
      const messages = {
        locked: 'به‌دلیل ماندهٔ بازِ کارفرما/عضو، حذف ممکن نیست. ابتدا تسویه یا برگردانید.',
        needs_confirmation: 'این پروژه داده‌ی مالی/کاری دارد؛ روشِ حذف را انتخاب کنید.',
        title_mismatch: 'نامِ پروژه را عیناً تایپ کنید.',
      };
      return { error: messages[error.code], code: error.code };
    }
    if (error instanceof ForbiddenError) return { error: 'اجازهٔ حذفِ پروژه ندارید.' };
    return { error: 'پروژه حذف نشد.' };
  }

  revalidatePath('/projects');
  redirect('/projects');
}

/**
 * برداشتنِ تسک.
 * ⚠️ قاعده‌اش در دامنه است (`canClaimTask`) — اینجا فقط پیام فارسی می‌شود.
 */
export async function claimTaskAction(taskId: number, projectId: number) {
  try {
    await claimTask(await requireActor(), taskId);
  } catch (error) {
    // ⚠️ پروژهٔ منجمد پیامِ خودش را دارد، نه «انجام نشد» (F#9).
    if (error instanceof FrozenProjectError) return { error: FROZEN_MESSAGE };
    if (error instanceof ForbiddenError) {
      return {
        error: error.required === 'task.not_claimable'
          ? 'این تسک قابلِ برداشتن نیست.'
          : 'دسترسی ندارید.',
      };
    }
    return { error: 'انجام نشد.' };
  }

  revalidatePath(`/projects/${projectId}`);
  return { message: 'تسک را برداشتید.' };
}

export interface BidState {
  error?: string;
  message?: string;
}

/**
 * ثبت/به‌روزرسانیِ پیشنهادِ مناقصه.
 * ⚠️ سقف و بازبودنِ مناقصه در سرویس دوباره بررسی می‌شوند؛ `max` ِ فرم فقط
 * راهنماست.
 */
export async function submitBidAction(_prev: BidState, formData: FormData): Promise<BidState> {
  const projectId = Number(formData.get('projectId'));
  try {
    await submitBid(await requireActor(), {
      projectId,
      roleTagId: Number(formData.get('roleTagId')),
      amount: String(formData.get('amount') ?? ''),
      note: String(formData.get('note') ?? ''),
    });
  } catch (error) {
    // ⚠️ پروژهٔ منجمد پیامِ خودش را دارد، نه «انجام نشد» (F#9).
    if (error instanceof FrozenProjectError) return { error: FROZEN_MESSAGE };
    if (error instanceof BidError) {
      // پورتِ افزونه: خطای سقف، خودِ سقف را می‌گوید.
      if (error.detail) {
        return { error: (await getT())('حداکثر قیمت مجاز {cap} است.', { cap: `${format(error.detail.cap)} ${error.detail.currencyCode}`.trim() }) };
      }
      return { error: BID_MESSAGES[error.reason] };
    }
    if (error instanceof ForbiddenError) return { error: 'دسترسی ندارید.' };
    return { error: 'پیشنهاد ثبت نشد.' };
  }

  revalidatePath(`/projects/${projectId}`);
  return { message: 'پیشنهادِ شما ثبت شد.' };
}

/** حذفِ کامنت یا ریویو — فقط مدیرِ پروژه‌ها. */
export async function deleteCommentAction(commentId: number) {
  try {
    const projectId = await deleteComment(await requireActor(), commentId);
    revalidatePath(`/projects/${projectId}`);
  } catch (error) {
    // ⚠️ پروژهٔ منجمد پیامِ خودش را دارد، نه «انجام نشد» (F#9).
    if (error instanceof FrozenProjectError) return { error: FROZEN_MESSAGE };
    if (error instanceof ForbiddenError) return { error: 'دسترسی ندارید.' };
    return { error: 'حذف نشد.' };
  }
  return { message: 'حذف شد.' };
}

/** حذفِ یک آیتمِ چک‌لیستِ QA. */
export async function deleteQaItemAction(itemId: number) {
  try {
    const projectId = await deleteQaItem(await requireActor(), itemId);
    revalidatePath(`/projects/${projectId}`);
  } catch (error) {
    // ⚠️ پروژهٔ منجمد پیامِ خودش را دارد، نه «انجام نشد» (F#9).
    if (error instanceof FrozenProjectError) return { error: FROZEN_MESSAGE };
    if (error instanceof ForbiddenError) return { error: 'دسترسی ندارید.' };
    return { error: 'حذف نشد.' };
  }
  return { message: 'حذف شد.' };
}

/** برداشتنِ همهٔ آیتم‌های QA ِ یک نقش (`null` = کارفرما). */
export async function removeQaRoleAction(projectId: number, roleTagId: number | null) {
  try {
    await removeQaRole(await requireActor(), projectId, roleTagId);
    revalidatePath(`/projects/${projectId}`);
  } catch (error) {
    // ⚠️ پروژهٔ منجمد پیامِ خودش را دارد، نه «انجام نشد» (F#9).
    if (error instanceof FrozenProjectError) return { error: FROZEN_MESSAGE };
    if (error instanceof ForbiddenError) return { error: 'دسترسی ندارید.' };
    return { error: 'حذف نشد.' };
  }
  return { message: 'آیتم‌های این نقش برداشته شد.' };
}

/** حذفِ صریحِ یک ردیفِ عضویت — پورتِ `remove_member` (مدیرِ پروژه). */
export async function removeMemberAction(projectId: number, memberRowId: number): Promise<TabActionState> {
  try {
    const actor = await requireActor();
    await removeProjectMember(actor, projectId, memberRowId);
    revalidatePath(`/projects/${projectId}`);
    revalidatePath('/projects');
  } catch (error) {
    // ⚠️ پروژهٔ منجمد پیامِ خودش را دارد، نه «انجام نشد» (F#9).
    if (error instanceof FrozenProjectError) return { error: FROZEN_MESSAGE };
    if (error instanceof ForbiddenError) return { error: 'اجازهٔ حذفِ عضو ندارید.' };
    return { error: 'حذف نشد.' };
  }
  return { ok: true };
}
