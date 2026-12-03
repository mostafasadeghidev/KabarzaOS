import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '@/db/client';
import { projectMembers, projects, reviews, tags, tasks, users } from '@/db/schema';
import { tagName } from '@/db/tag-name';
import type { Actor } from '@/domain/access/permissions';
import { groupTargets, GROUP_LOCAL_READS } from '@/domain/ai/group-redact';
import { canViewProject } from '@/server/projects/authority';
import { findTaskByRef } from '@/server/projects/task-numbers';
import { groupNamer, groupTr } from '@/server/telegram/group';

/**
 * ابزارهای دستیار در گروهِ تلگرامِ پروژه.
 *
 * ⚠️ چرا جدا: ابزارهای MCP با دسترسیِ **پرسنده** جواب می‌دهند (مدیر تسکِ خصوصی، «پنهان از
 * کارفرما»، نامِ واقعیِ اعضا و پروژه‌های دیگر را می‌بیند) و جوابِ دستیار در گروه جلوی همه —
 * شاید کارفرما — نوشته می‌شود. پس در گروه:
 *  · هر شناسه‌ای (پروژه، تسک، بازبینی، شمارهٔ تسک) پیش از اجرا سنجیده می‌شود که مالِ همین
 *    پروژه و دیدنی برای کارفرما باشد (`checkGroupCall`)؛
 *  · خواندنی‌ها از اینجا جواب می‌گیرند، با دیدِ کارفرما و نامِ ماسک‌شدهٔ گروه — همان قاعدهٔ
 *    `announceTask` (تسکِ خصوصی/پنهان هرگز، شمارهٔ تسک نه، نامِ عضو = نامِ نقش).
 */

export interface GroupScopeRef {
  projectId: number;
}

/** تسکی که در گروه دیده و دست‌کاری می‌شود: همین پروژه، حذف‌نشده، نه خصوصی و نه «پنهان از کارفرما». */
async function taskInGroup(scope: GroupScopeRef, taskId: number): Promise<boolean> {
  const [t] = await db.select({
    projectId: tasks.projectId, isPrivate: tasks.isPrivate, clientHidden: tasks.clientHidden, deletedAt: tasks.deletedAt,
  }).from(tasks).where(eq(tasks.id, taskId));
  return Boolean(t && t.projectId === scope.projectId && !t.isPrivate && !t.clientHidden && !t.deletedAt);
}

/**
 * بازبینیِ همین پروژه. برای خواندن باید کارفرما هم ببیند (`clientVisible`)؛ برای نوشتن
 * (افزودنِ مورد به بازبینیِ تازه از ویدیو) همین پروژه بس است — نتیجه‌اش متنِ کوتاهِ «ساخته شد» است.
 */
async function reviewInGroup(scope: GroupScopeRef, reviewId: number, forRead: boolean): Promise<boolean> {
  const [r] = await db.select({ projectId: reviews.projectId, clientVisible: reviews.clientVisible })
    .from(reviews).where(eq(reviews.id, reviewId));
  return Boolean(r && r.projectId === scope.projectId && (!forRead || r.clientVisible));
}

/**
 * گاردِ هر ابزار در گروه، پیش از اجرا (و پیش از نشان‌دادنِ «بله»). `null` یعنی مجاز؛
 * وگرنه متنی برای مدل. ⚠️ «یافت نشد» و «مالِ پروژهٔ دیگر» یک جواب دارند.
 */
export async function checkGroupCall(scope: GroupScopeRef, name: string, args: Record<string, unknown>): Promise<string | null> {
  const denied = `Not allowed in this group: only this project (project_id ${scope.projectId}) and its tasks/reviews that the client can see can be used here. Do not mention other projects or hidden items.`;
  const t = groupTargets(args);
  if (t.projectIds.some((id) => id !== scope.projectId)) return denied;
  for (const id of t.taskIds) if (!(await taskInGroup(scope, id))) return denied;
  const forRead = GROUP_LOCAL_READS.has(name);
  for (const id of t.reviewIds) if (!(await reviewInGroup(scope, id, forRead))) return denied;
  return null;
}

/* ---------------- خواندنی‌ها با دیدِ کارفرما ---------------- */

async function context(scope: GroupScopeRef) {
  const { tr, locale } = await groupTr();
  const name = await groupNamer(scope.projectId, tr, locale);
  return { tr, locale, name };
}

type Ctx = Awaited<ReturnType<typeof context>>;

const status = alias(tags, 'group_ai_status');
const priority = alias(tags, 'group_ai_priority');

/** فیلدهای تسک برای گروه — بی شمارهٔ تسک، بی پرچم‌های داخلی. */
function taskFields(ctx: Ctx) {
  return {
    id: tasks.id, title: tasks.title, description: tasks.description,
    status: tagName(ctx.locale, status), statusGroup: status.statusGroup, statusClosed: status.isClosed,
    priority: tagName(ctx.locale, priority), dueDate: tasks.dueDate, startDate: tasks.startDate,
    assignedTo: tasks.assignedTo, assigneeName: users.name, reviewId: tasks.reviewId,
    reviewStart: tasks.reviewStart, reviewEnd: tasks.reviewEnd,
  };
}

/** فقط تسک‌هایی که کارفرما می‌بیند. */
function clientVisibleTasks(projectId: number) {
  return and(eq(tasks.projectId, projectId), eq(tasks.isPrivate, false), eq(tasks.clientHidden, false), isNull(tasks.deletedAt));
}

async function selectTasks(ctx: Ctx, where: ReturnType<typeof and>) {
  return db.select(taskFields(ctx)).from(tasks)
    .leftJoin(status, eq(status.id, tasks.statusTagId))
    .leftJoin(priority, eq(priority.id, tasks.priorityTagId))
    .leftJoin(users, eq(users.id, tasks.assignedTo))
    .where(where)
    .orderBy(asc(tasks.id));
}

type TaskRow = Awaited<ReturnType<typeof selectTasks>>[number];

function shapeTask(ctx: Ctx, t: TaskRow, full: boolean) {
  return {
    id: t.id,
    title: t.title,
    ...(full ? { description: t.description } : {}),
    status: t.status ?? null,
    done: t.statusClosed === true || t.statusGroup === 'complete',
    ...(full ? { priority: t.priority ?? null } : {}),
    dueDate: t.dueDate,
    startDate: t.startDate ?? null,
    assignee: ctx.name(t.assignedTo, t.assigneeName) || null,
  };
}

async function groupProject(scope: GroupScopeRef) {
  const ctx = await context(scope);
  const [p] = await db.select({ id: projects.id, title: projects.title, deadline: projects.deadline, status: tagName(ctx.locale) })
    .from(projects).leftJoin(tags, eq(tags.id, projects.statusTagId)).where(eq(projects.id, scope.projectId));
  if (!p) throw new Error('not found');
  const [members, rows] = await Promise.all([
    db.select({ userId: projectMembers.userId, name: users.name }).from(projectMembers)
      .innerJoin(users, eq(users.id, projectMembers.userId))
      .where(eq(projectMembers.projectId, scope.projectId)).orderBy(asc(projectMembers.id)),
    selectTasks(ctx, clientVisibleTasks(scope.projectId)),
  ]);
  const seen = new Set<number>();
  const team = members.filter((m) => !seen.has(m.userId) && seen.add(m.userId))
    .map((m) => ({ userId: m.userId, name: ctx.name(m.userId, m.name) }));
  return {
    id: p.id, title: p.title, status: p.status ?? null, deadline: p.deadline,
    // نامِ اعضا همان‌طور که کارفرما در برنامه می‌بیند (نامِ نقش).
    team,
    tasks: rows.slice(0, 200).map((t) => shapeTask(ctx, t, false)),
  };
}

async function groupTask(scope: GroupScopeRef, taskId: number) {
  const ctx = await context(scope);
  const [t] = await selectTasks(ctx, and(clientVisibleTasks(scope.projectId), eq(tasks.id, taskId)));
  if (!t) throw new Error('not found');
  return shapeTask(ctx, t, true);
}

async function groupReviews(scope: GroupScopeRef, reviewId: number | null) {
  const ctx = await context(scope);
  const list = await db.select({ id: reviews.id, title: reviews.title, source: reviews.source, videoUrl: reviews.videoUrl, notes: reviews.notes })
    .from(reviews)
    .where(and(
      eq(reviews.projectId, scope.projectId), eq(reviews.clientVisible, true),
      reviewId === null ? undefined : eq(reviews.id, reviewId),
    ))
    .orderBy(asc(reviews.id));
  const ids = list.map((r) => r.id);
  const items = ids.length > 0 ? await selectTasks(ctx, and(clientVisibleTasks(scope.projectId), inArray(tasks.reviewId, ids))) : [];
  return list.map((r) => {
    const mine = items.filter((i) => i.reviewId === r.id);
    return {
      ...r,
      progress: { done: mine.filter((i) => i.statusClosed === true || i.statusGroup === 'complete').length, total: mine.length },
      items: mine.map((i) => ({ ...shapeTask(ctx, i, reviewId !== null), start: i.reviewStart, end: i.reviewEnd })),
    };
  });
}

/**
 * جوابِ خواندنی‌های گروه (`GROUP_LOCAL_READS`). ⚠️ پرسنده باید خودش پروژه را ببیند؛
 * گاردِ شناسه‌ها (`checkGroupCall`) پیش از این صدا زده شده است.
 */
export async function runGroupRead(actor: Actor, scope: GroupScopeRef, name: string, args: Record<string, unknown>): Promise<unknown> {
  if (!(await canViewProject(actor, scope.projectId))) throw new Error('not allowed');
  switch (name) {
    case 'get_project':
      return groupProject(scope);
    case 'get_task':
      return groupTask(scope, Number(args.task_id));
    case 'find_task': {
      // شمارهٔ بی‌کد ← همین پروژه؛ کدِ پروژهٔ دیگر ← رد (مثلِ «یافت نشد»).
      const found = await findTaskByRef(actor, String(args.ref ?? ''), scope.projectId);
      if (!found || found.projectId !== scope.projectId || !(await taskInGroup(scope, found.taskId))) throw new Error('not found');
      return groupTask(scope, found.taskId);
    }
    case 'list_reviews':
      return groupReviews(scope, null);
    case 'get_review': {
      const [one] = await groupReviews(scope, Number(args.review_id));
      if (!one) throw new Error('not found');
      return one;
    }
    default:
      throw new Error('not allowed');
  }
}
