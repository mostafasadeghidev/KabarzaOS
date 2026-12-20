'use client';

import { TaskDue } from '@/components/task-due';
import { TaskNumber } from '@/components/task-number';
import { projectCodeOf } from '@/domain/projects/task-ref';
import { UserName, avatarFor } from '@/components/user-avatar';
import { useOptimistic, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { X } from 'lucide-react';
import { BOARD_PER_PAGE } from '@/domain/team/boards';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { EmptyState } from '@/components/ui/empty-state';
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from '@/components/ui/native-select';
import { Pager } from '@/components/ui/pager';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { TagChip } from '@/components/ui/tag-chip';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableDateCell, TableNumericCell, TableRow,
} from '@/components/ui/table';
import { assigneeParam, parseAssignee } from '@/domain/team/boards';
import { useT } from '@/i18n/client';
import { cn } from '@/lib/utils';
import { TaskDialog } from '../projects/[id]/task-dialog';

export interface BoardTask {
  id: number;
  title: string;
  projectId: number;
  projectTitle: string | null;
  dueDate: string | null;
  /** شروعِ اختیاری (۳.۲۳.۰). */
  startDate?: string | null;
  /** مسئولِ مستقیم — برای آواتار. */
  assigneeId?: number | null;
  assigneeName: string | null;
  roleNames: string[];
  statusName: string | null;
  statusColor: string | null;
  priorityName?: string | null;
  priorityColor?: string | null;
  /** شماره و کدِ پروژه (۲.۱۶.۰) — «ALZ-325». */
  number?: number | null;
  projectCode?: string | null;
}

export interface TaskBoardData {
  rows: BoardTask[];
  /** فیلترِ «کارهای این عضو» (`m:`) — نامش برای انتخابگر. */
  forMember: { id: number; name: string } | null;
  total: number;
  allCount: number;
  statusCounts: Array<{ id: number; name: string; color: string; n: number }>;
  page: number;
  perPage: number;
  totalPages: number;
}

export interface TaskBoardOptions {
  priorities: Array<{ id: number; name: string }>;
  assignees: Array<{ id: number; name: string }>;
  roles: Array<{ id: number; name: string }>;
}

/** «برای چه کسی» — پورتِ `task_assignee_text`: نفر و/یا نقش‌ها. */
export function assigneeText(task: Pick<BoardTask, 'assigneeName' | 'roleNames'>, sep = '، '): string {
  const parts = [task.assigneeName, ...task.roleNames].filter((p): p is string => Boolean(p));
  return parts.length > 0 ? parts.join(sep) : '—';
}

/** «برای چه کسی» با آواتارِ مسئولِ مستقیم؛ نقش‌ها پس از نام. */
export function Assignee({ task }: { task: Pick<BoardTask, 'assigneeId' | 'assigneeName' | 'roleNames'> }) {
  const tr = useT();
  const sep = tr('، ');
  if (!task.assigneeName) return <>{assigneeText(task, sep)}</>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <UserName userId={task.assigneeId} name={task.assigneeName} />
      {task.roleNames.length > 0 && <span className="text-muted-foreground">{sep}{task.roleNames.join(sep)}</span>}
    </span>
  );
}

/** عنوانِ تسک که مودالِ خودش را باز می‌کند — همان `kteam-task-open`. */
export function TaskTitleButton({
  task, onOpen,
}: { task: Pick<BoardTask, 'id' | 'title' | 'number' | 'projectCode'> & { projectId?: number }; onOpen: (id: number) => void }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {task.number && task.projectId
        ? <TaskNumber number={task.number} code={projectCodeOf({ id: task.projectId, code: task.projectCode })} />
        : null}
      <button
        type="button"
        className="text-start font-medium hover:underline focus-visible:underline focus-visible:outline-none"
        onClick={() => onOpen(task.id)}
        data-tour="team-task-open"
      >
        {task.title}
      </button>
    </span>
  );
}

/**
 * بردِ تسک‌های تیم — پورتِ `render_task_board`:
 * تب‌های وضعیت با شمارش (درونِ فیلترهای دیگر) ← فیلترِ عضو/نقش، اولویت،
 * ددلاین ← جدول با مودالِ تسک ← صفحه‌بندی با انتخابِ تعداد.
 *
 * ⚠️ همه‌چیز در **آدرس** است: مدیرِ دفتر همین لینک را برای کسی می‌فرستد
 * («این‌ها را ببین») و state ِ کلاینت قابلِ اشتراک نیست.
 */
export function TaskBoard({ board, options }: { board: TaskBoardData; options: TaskBoardOptions }) {
  const tr = useT();
  const router = useRouter();
  const params = useSearchParams();
  const [openId, setOpenId] = useState<number | null>(null);

  /*
   * ⚠️ فیلترها از آدرس خوانده می‌شوند و آدرس تا آمدنِ پاسخِ سرور عوض نمی‌شود. پیش از ۳.۳۱.۰ در این فاصله
   * انتخابگر هنوز مقدارِ قبلی را داشت: «همهٔ اعضا» درست پس از انتخابِ یک نفر «بی‌تغییر» شمرده و نادیده گرفته
   * می‌شد، و دو فیلترِ پشتِ هم یکدیگر را پاک می‌کردند. مقدارِ خواسته‌شده همان لحظه نشان داده می‌شود.
   */
  const [loading, startGo] = useTransition();
  const [wanted, setWanted] = useOptimistic(params.toString(), (_prev, next: string) => next);
  const current = new URLSearchParams(wanted);
  const value = (key: string) => current.get(key) ?? '';
  // از پروفایلِ عضوِ رفته آمده‌ایم و نامش در فهرست نیست — گزینهٔ جدا تا انتخابگر خالی نماند.
  const outsider = board.forMember && !options.assignees.some((a) => a.id === board.forMember!.id) ? board.forMember : null;
  const hasFilter = ['tassignee', 'tprio', 'tdue'].some((k) => value(k) !== '');

  const hrefWith = (changes: Record<string, string>) => {
    const next = new URLSearchParams(wanted);
    next.set('tab', 'tasks');
    for (const [k, v] of Object.entries(changes)) {
      if (v === '') next.delete(k);
      else next.set(k, v);
    }
    // هر تغییری جز خودِ صفحه، به صفحهٔ اول برمی‌گردد.
    if (!('tpage' in changes)) next.delete('tpage');
    return `/team?${next.toString()}`;
  };
  const go = (changes: Record<string, string>) => startGo(() => {
    const href = hrefWith(changes);
    setWanted(href.slice(href.indexOf('?') + 1));
    router.push(href);
  });

  return (
    <div aria-busy={loading} className={cn('grid gap-3 transition-opacity', loading && '[&_table]:opacity-60')}>
      {/* تب‌های وضعیت — شمارش درونِ فیلترهای دیگر (همان `$pre` ِ نسخهٔ قبلی). */}
      <div className="overflow-x-auto pb-1.5" data-tour="team-tasks-status">
        <Tabs value={value('tstatus') || 'all'} onValueChange={(v) => go({ tstatus: v === 'all' ? '' : v })}>
          <TabsList className="w-max">
            <TabsTrigger value="all" className="flex-none gap-1.5 px-3">
              {tr('همه')}
              <span className="num text-xs text-muted-foreground">{board.allCount}</span>
            </TabsTrigger>
            {board.statusCounts.map((s) => (
              <TabsTrigger key={s.id} value={String(s.id)} className="flex-none gap-1.5 px-3">
                {s.name}
                <span className="num text-xs text-muted-foreground">{s.n}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      <div className="flex flex-wrap items-center gap-2" data-tour="team-tasks-filters">
        <SearchableSelect
          size="sm"
          containerClassName="w-full sm:w-52"
          // لینکِ قدیمی (`u:7` یا `7`) همان گزینهٔ `m:7` را نشان دهد.
          value={assigneeParam(parseAssignee(value('tassignee')))}
          onValueChange={(v) => go({ tassignee: v })}
          clearOnReselect
          aria-label={tr('عضو / نقش')}
          renderMedia={avatarFor(outsider ? [...options.assignees, outsider] : options.assignees, 'm:')}
        >
          <NativeSelectOption value="">{tr('همهٔ اعضا و نقش‌ها')}</NativeSelectOption>
          {/* ⚠️ صفر معنایش «بدونِ مسئول» است، نه «همه». */}
          <NativeSelectOption value="0">{tr('بدونِ مسئول')}</NativeSelectOption>
          {outsider && (
            <NativeSelectOption value={`m:${outsider.id}`}>
              {tr('کارهای {name}', { name: outsider.name })}
            </NativeSelectOption>
          )}
          {options.assignees.length > 0 && (
            <NativeSelectOptGroup label={tr('اعضا')}>
              {options.assignees.map((a) => <NativeSelectOption key={a.id} value={`m:${a.id}`}>{a.name}</NativeSelectOption>)}
            </NativeSelectOptGroup>
          )}
          {options.roles.length > 0 && (
            <NativeSelectOptGroup label={tr('نقش‌ها')}>
              {options.roles.map((r) => <NativeSelectOption key={r.id} value={`r:${r.id}`}>{r.name}</NativeSelectOption>)}
            </NativeSelectOptGroup>
          )}
        </SearchableSelect>

        <NativeSelect
          size="sm"
          containerClassName="w-full sm:w-40"
          value={value('tprio')}
          onChange={(e) => go({ tprio: e.target.value })}
          aria-label={tr('اولویت')}
        >
          <NativeSelectOption value="">{tr('همهٔ اولویت‌ها')}</NativeSelectOption>
          {options.priorities.map((p) => <NativeSelectOption key={p.id} value={p.id}>{p.name}</NativeSelectOption>)}
        </NativeSelect>

        <NativeSelect
          size="sm"
          containerClassName="w-full sm:w-40"
          value={value('tdue')}
          onChange={(e) => go({ tdue: e.target.value })}
          aria-label={tr('ددلاین')}
        >
          <NativeSelectOption value="">{tr('هر ددلاینی')}</NativeSelectOption>
          <NativeSelectOption value="overdue">{tr('گذشته')}</NativeSelectOption>
          <NativeSelectOption value="today">{tr('امروز')}</NativeSelectOption>
          <NativeSelectOption value="week">{tr('هفتهٔ آینده')}</NativeSelectOption>
          <NativeSelectOption value="none">{tr('بدونِ ددلاین')}</NativeSelectOption>
        </NativeSelect>

        {/*
          ⚠️ بردِ نسخهٔ قبلی فقط تسک‌های باز را داشت (نه بسته، نه ریویو) و پیش‌فرض
          همین است؛ این تیک بسته‌ها و ریویوها را هم می‌آورد، همان چیزی که
          این بخش پیش از این همیشه نشان می‌داد.
        */}
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={value('tall') === '1'}
            onCheckedChange={(v) => go({ tall: v === true ? '1' : '', tstatus: '' })}
          />
          {tr('بسته‌ها و ریویوها هم')}
        </label>

        {hasFilter && (
          <Button
            type="button" size="sm" variant="ghost" className="gap-1.5"
            onClick={() => go({ tassignee: '', tprio: '', tdue: '' })}
          >
            <X className="size-3.5" />
            {tr('حذف فیلترها')}
          </Button>
        )}
      </div>

      {board.rows.length === 0 ? <EmptyState title={tr('موردی یافت نشد.')} /> : (
        // ۳.۱۵.۱ — روی گوشی هر ردیف یک کارت (جدول افقی می‌لغزید و نام‌ها کلمه‌به‌کلمه می‌شکستند).
        <Table stack data-tour="team-tasks-table">
          <TableHeader>
            <TableRow>
              <TableHead>{tr('تسک')}</TableHead>
              <TableHead>{tr('پروژه')}</TableHead>
              <TableHead>{tr('تخصیص')}</TableHead>
              <TableHead>{tr('اولویت')}</TableHead>
              <TableHead>{tr('ددلاین')}</TableHead>
              <TableHead>{tr('وضعیت')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {board.rows.map((task) => (
              <TableRow key={task.id}>
                <TableCell><TaskTitleButton task={task} onOpen={setOpenId} /></TableCell>
                <TableCell data-label={tr('پروژه')}>
                  <Link href={`/projects/${task.projectId}`} className="hover:underline">{task.projectTitle ?? '—'}</Link>
                </TableCell>
                <TableCell data-label={tr('تخصیص')}><Assignee task={task} /></TableCell>
                <TableCell data-label={tr('اولویت')}>
                  {task.priorityName ? <TagChip color={task.priorityColor}>{task.priorityName}</TagChip> : '—'}
                </TableCell>
                <TableDateCell data-label={tr('ددلاین')}>{task.dueDate ? <TaskDue start={task.startDate} due={task.dueDate} /> : '—'}</TableDateCell>
                <TableCell data-label={tr('وضعیت')}>
                  {task.statusName ? <TagChip color={task.statusColor}>{task.statusName}</TagChip> : '—'}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Pager
        page={board.page}
        totalPages={board.totalPages}
        total={board.total}
        perPage={board.perPage}
        hrefOf={(p) => hrefWith({ tpage: String(p) })}
        perPageOptions={board.total > 10 ? BOARD_PER_PAGE : undefined}
        onPerPage={(n) => go({ tper: String(n) })}
      />

      <TaskDialog
        taskId={openId}
        open={openId !== null}
        onOpenChange={(open) => { if (!open) { setOpenId(null); router.refresh(); } }}
      />
    </div>
  );
}
