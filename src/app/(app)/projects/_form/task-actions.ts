'use server';

import { isTooLong, TEXT_TOO_LONG, textLimitMessage } from '@/domain/access/text-limit';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireActor } from '@/server/auth';
import { eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { projects } from '@/db/schema';
import {
  addTaskNote, createTask, deleteTask, getTaskDetail, getTaskFormOptions, referTask, restoreTask,
  taskStatusOptionsFor, updateTask,
} from '@/server/projects/service';
import { ForbiddenError } from '@/domain/access/guard';
import { FrozenProjectError } from '@/server/projects/authority';
import { mediaError, mediaFrom } from './media-form';
import { parseTimestamp } from '@/domain/files/video';

/**
 * اقدام‌های تسک (op = load/save/add/delete/note).
 * گاردها همه در سرویس‌اند (R-ARCH-01).
 */

const optionalId = z.string().trim().transform((v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
});

const day = z
  .string()
  .trim()
  .refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'تاریخ معتبر نیست')
  .transform((v) => (v === '' ? null : v));

const taskSchema = z.object({
  title: z.string().trim().min(1, 'عنوانِ تسک الزامی است').max(200, 'عنوان بیش از حد بلند است'),
  description: z.string().trim().max(5000).default(''),
  statusTagId: optionalId,
  priorityTagId: optionalId,
  assignedTo: optionalId,
  dueDate: day,
  dependsOn: optionalId,
  isPrivate: z.boolean().default(false),
  /**
   * ⚠️ نقش‌ها تا امروز اصلاً خوانده نمی‌شدند — Zod دورشان می‌ریخت و
   * `createTask` هیچ ردیفِ `task_roles` نمی‌ساخت. برای کارفرما که فقط
   * می‌تواند به نقش بدهد، یعنی تسکی بی‌مسئول و بی‌نقش.
   */
  roleTagIds: z.array(z.number().int().positive()).default([]),
  // شروعِ اختیاری (۳.۲۳.۰) — `undefined` وقتی فرم فیلدِ شروع ندارد (مقدارِ قبلی می‌ماند).
  startDate: day.optional(),
}).refine((v) => !v.startDate || (v.dueDate !== null && v.startDate <= v.dueDate), {
  message: 'شروع باید پیش از ددلاین باشد.',
  path: ['dueDate'],
});

export interface TaskFormState {
  error?: string;
  fieldErrors?: Partial<Record<keyof z.infer<typeof taskSchema>, string>>;
  values?: Record<string, string>;
  ok?: boolean;
}

const RAW_FIELDS = ['title', 'description', 'statusTagId', 'priorityTagId', 'assignedTo', 'dueDate', 'startDate', 'dependsOn', 'area'] as const;

function parse(formData: FormData) {
  const checked = (name: string) => formData.get(name) !== null;
  const values: Record<string, string> = {};
  for (const name of RAW_FIELDS) values[name] = String(formData.get(name) ?? '');
  values.isPrivate = checked('isPrivate') ? '1' : '';

  const parsed = taskSchema.safeParse({
    title: formData.get('title') ?? '',
    description: formData.get('description') ?? '',
    statusTagId: formData.get('statusTagId') ?? '',
    priorityTagId: formData.get('priorityTagId') ?? '',
    assignedTo: formData.get('assignedTo') ?? '',
    dueDate: formData.get('dueDate') ?? '',
    startDate: formData.has('startDate') ? String(formData.get('startDate') ?? '') : undefined,
    dependsOn: formData.get('dependsOn') ?? '',
    isPrivate: checked('isPrivate'),
    roleTagIds: formData.getAll('roleTagIds')
      .map((v) => Number(v))
      .filter((n) => Number.isInteger(n) && n > 0),
  });

  return { parsed, values };
}

/**
 * فیلدهای اختیاریِ ۱.۱۱۶.۰ — فقط وقتی در فرم هستند خوانده می‌شوند، تا فرمی
 * که آن‌ها را ندارد (افزودنِ سریعِ صندوق) مقدارِ ذخیره‌شده را پاک نکند.
 * ⚠️ تیکِ «پنهان از کارفرما» با نشانگرِ `clientHiddenField` می‌آید: تیکِ
 * خاموش در فرم اصلاً فرستاده نمی‌شود و بی‌نشانگر از «فیلد نبود» جدا نمی‌شد.
 */
function extras(formData: FormData) {
  const out: {
    clientHidden?: boolean; area?: string; reviewStart?: number | null; reviewEnd?: number | null; unitEntryId?: number | null;
  } = {};
  if (formData.has('clientHiddenField')) out.clientHidden = formData.get('clientHidden') !== null;
  // ردیفِ کارکرد (۲.۲۲.۰) — فقط وقتی فیلد در فرم است؛ خالی = بی‌ردیف.
  if (formData.has('unitEntryId')) out.unitEntryId = Number(formData.get('unitEntryId')) || null;
  if (formData.has('area')) out.area = String(formData.get('area') ?? '');
  if (formData.has('reviewStart')) {
    const time = (name: string) => {
      const raw = String(formData.get(name) ?? '').trim();
      return raw === '' ? null : parseTimestamp(raw);
    };
    out.reviewStart = time('reviewStart');
    out.reviewEnd = time('reviewEnd');
  }
  return out;
}

function fieldErrorsOf(issues: z.ZodIssue[]): TaskFormState['fieldErrors'] {
  const out: TaskFormState['fieldErrors'] = {};
  for (const issue of issues) {
    const key = issue.path[0] as keyof NonNullable<TaskFormState['fieldErrors']>;
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
}

export async function createTaskAction(_prev: TaskFormState, formData: FormData): Promise<TaskFormState> {
  const projectId = Number(formData.get('projectId'));
  if (!Number.isInteger(projectId) || projectId <= 0) return { error: 'پروژه معتبر نیست.' };

  const { parsed, values } = parse(formData);
  if (!parsed.success) {
    return { error: 'لطفاً خطاهای فرم را برطرف کنید.', fieldErrors: fieldErrorsOf(parsed.error.issues), values };
  }

  try {
    const actor = await requireActor();
    await createTask(actor, projectId, { ...parsed.data, ...extras(formData) }, { media: await mediaFrom(formData) });
  } catch (error) {
    const rejected = mediaError(error);
    if (rejected) return { error: rejected, values };
    // ⚠️ انجماد پیامِ خودش را دارد؛ پیش از این زیرِ «ثبت نشد» گم می‌شد.
    if (error instanceof FrozenProjectError) {
      return { error: 'این پروژه بایگانی/بسته است و تغییر نمی‌پذیرد.', values };
    }
    if (error instanceof ForbiddenError) return { error: 'اجازهٔ افزودنِ تسک ندارید.', values };
    return { error: 'تسک ثبت نشد.', values };
  }
  revalidatePath(`/projects/${projectId}`);
  revalidatePath('/projects');
  return { ok: true };
}

export async function updateTaskAction(_prev: TaskFormState, formData: FormData): Promise<TaskFormState> {
  const taskId = Number(formData.get('taskId'));
  if (!Number.isInteger(taskId) || taskId <= 0) return { error: 'تسک معتبر نیست.' };

  const { parsed, values } = parse(formData);
  if (!parsed.success) {
    return { error: 'لطفاً خطاهای فرم را برطرف کنید.', fieldErrors: fieldErrorsOf(parsed.error.issues), values };
  }

  try {
    const actor = await requireActor();
    const projectId = await updateTask(actor, taskId, { ...parsed.data, ...extras(formData) }, await mediaFrom(formData));
    revalidatePath(`/projects/${projectId}`);
    revalidatePath('/projects');
  } catch (error) {
    const rejected = mediaError(error);
    if (rejected) return { error: rejected, values };
    if (error instanceof FrozenProjectError) {
      return { error: 'این پروژه بایگانی/بسته است و تغییر نمی‌پذیرد.', values };
    }
    // ⚠️ وابستگیِ چرخه‌ای پیامِ خودش را دارد، نه «اجازه ندارید» (ممیزیِ ۲۰۲۶-۱۲).
    if (error instanceof ForbiddenError && error.required === 'task.dependency_cycle') {
      return { error: 'این وابستگی چرخه می‌سازد: آن تسک خودش منتظرِ همین تسک است.', values };
    }
    if (error instanceof ForbiddenError) return { error: 'اجازهٔ ویرایشِ تسک ندارید.', values };
    return { error: 'تغییرات ذخیره نشد.', values };
  }
  return { ok: true };
}

/**
 * ارجاعِ تسک به شخصِ دیگر — فقط مدیر (گارد در سرویس).
 * ⚠️ همان اکشنِ ویرایش نیست: ارجاع یادداشت و اعلانِ خودش را دارد.
 */
export async function referTaskAction(_prev: TaskFormState, formData: FormData): Promise<TaskFormState> {
  const taskId = Number(formData.get('taskId'));
  const toUserId = Number(formData.get('toUserId'));
  const note = String(formData.get('referNote') ?? '');
  if (!Number.isInteger(taskId) || taskId <= 0) return { error: 'تسک معتبر نیست.' };
  if (!Number.isInteger(toUserId) || toUserId <= 0) return { error: 'گیرندهٔ ارجاع را انتخاب کنید.' };

  try {
    const actor = await requireActor();
    const projectId = await referTask(actor, taskId, toUserId, note);
    revalidatePath(`/projects/${projectId}`);
    revalidatePath('/tasks');
  } catch (error) {
    if (error instanceof FrozenProjectError) {
      return { error: 'این پروژه بایگانی/بسته است و تغییر نمی‌پذیرد.' };
    }
    if (error instanceof ForbiddenError) {
      return {
        error: error.required === 'task.refer.stranger'
          ? 'گیرنده عضو یا کارفرمای این پروژه نیست.'
          : 'اجازهٔ ارجاعِ تسک ندارید.',
      };
    }
    return { error: 'ارجاع ثبت نشد.' };
  }
  return { ok: true };
}

export async function deleteTaskAction(taskId: number): Promise<TaskFormState> {
  try {
    const actor = await requireActor();
    const projectId = await deleteTask(actor, taskId);
    revalidatePath(`/projects/${projectId}`);
    revalidatePath('/projects');
  } catch (error) {
    if (error instanceof ForbiddenError) return { error: 'اجازهٔ حذفِ تسک ندارید.' };
    return { error: 'تسک حذف نشد.' };
  }
  return { ok: true };
}

/** «برگردان» ِ توستِ حذفِ تسک (۳.۲۵.۰). */
export async function restoreTaskAction(taskId: number): Promise<TaskFormState> {
  try {
    const actor = await requireActor();
    const projectId = await restoreTask(actor, taskId);
    revalidatePath(`/projects/${projectId}`);
    revalidatePath('/projects');
  } catch (error) {
    if (error instanceof FrozenProjectError) return { error: 'این پروژه بایگانی/بسته است و تغییر نمی‌پذیرد.' };
    if (error instanceof ForbiddenError) return { error: 'اجازهٔ برگرداندنِ این تسک را ندارید.' };
    return { error: 'تسک برنگشت.' };
  }
  return { ok: true };
}

export async function addTaskNoteAction(_prev: TaskFormState, formData: FormData): Promise<TaskFormState> {
  const taskId = Number(formData.get('taskId'));
  const body = String(formData.get('body') ?? '');
  if (!Number.isInteger(taskId) || taskId <= 0) return { error: 'تسک معتبر نیست.' };
  const media = await mediaFrom(formData);
  // یادداشتِ فقط‌عکس هم یادداشت است.
  if (body.trim() === '' && media.length === 0) return { error: 'متنِ یادداشت خالی است.' };
  if (isTooLong(body)) return { error: TEXT_TOO_LONG };

  try {
    const actor = await requireActor();
    const projectId = await addTaskNote(actor, taskId, body, media);
    revalidatePath(`/projects/${projectId}`);
  } catch (error) {
    const rejected = mediaError(error);
    if (rejected) return { error: rejected };
    const limited = textLimitMessage(error);
    if (limited) return { error: limited };
    if (error instanceof ForbiddenError) return { error: 'اجازهٔ ثبتِ یادداشت ندارید.' };
    return { error: 'یادداشت ثبت نشد.' };
  }
  return { ok: true };
}

/**
 * بارگذاریِ جزئیاتِ تسک برای مودال — معادلِ `op=load`.
 * ⚠️ `load` خواندنی است، پس کاربرِ فقط-خواندنی هم بازش می‌کند؛ گزینه‌های
 * ویرایش فقط وقتی خوانده می‌شوند که واقعاً بتواند ویرایش کند.
 */
export async function loadTaskAction(taskId: number) {
  // فقط خواندن — در «دیدن به‌جای کاربر» هم مودالِ تسک باز شود (داشبورد).
  const actor = await requireActor({ allowViewOnly: true });
  const detail = await getTaskDetail(actor, taskId);
  /**
   * ⚠️ وضعیت‌ها برای **هر شرکت‌کننده** خوانده می‌شوند، نه فقط مدیر: عضو هم
   * تسکش را به «آماده برای بررسی» می‌فرستد. بدونِ این، مودالِ صندوقِ تسک‌ها
   * فقط یک چیپِ خواندنی داشت و کاربر باید به صفحهٔ پروژه می‌رفت.
   */
  const [options, statuses, project] = await Promise.all([
    detail.canEdit
      ? getTaskFormOptions(actor, detail.task.projectId, detail.task.assignedTo)
      : Promise.resolve(null),
    detail.canInteract
      ? taskStatusOptionsFor(actor, detail.task.projectId)
      : Promise.resolve([]),
    /**
     * نامِ پروژه (۲.۶۴.۰) — مودال از صندوقِ تسک‌ها هم باز می‌شود و بی‌این معلوم نبود
     * تسک مالِ کدام پروژه است. ⚠️ پس از `getTaskDetail` که گاردِ دیدنِ تسک را دارد.
     */
    db.select({ title: projects.title }).from(projects).where(eq(projects.id, detail.task.projectId)).then((r) => r[0] ?? null),
  ]);
  return {
    detail,
    projectName: project?.title ?? '',
    options,
    statuses: statuses.map((s) => ({ id: s.id, name: s.name, group: s.group, color: s.color })),
  };
}
