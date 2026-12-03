'use client';

import { UserName } from '@/components/user-avatar';
import { useActionState, useState, useTransition } from 'react';
import { useFormStatus } from 'react-dom';
import { Check, Reply, RotateCcw, Trash2 } from 'lucide-react';
import {
  addCommentAction, deleteCommentAction, toggleCommentAction, type TabActionState,
} from '../_form/tab-actions';
import { isOpen, statusLabel, type CommentAuthorKind, type CommentType } from '@/domain/projects/comments';
import { cn } from '@/lib/utils';
import { buildThreads, type Thread } from '@/domain/projects/threads';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { IconButton } from '@/components/ui/icon-button';
import { Textarea } from '@/components/ui/textarea';
import { EmptyState } from '@/components/ui/empty-state';
import { useActionToast, useResultToast } from '@/components/ui/toast';
import { useT, useTimeZone } from '@/i18n/client';
import { formatDateTime } from '@/i18n/datetime';
import { useConfirm } from '@/components/ui/confirm';
import { useKeepOnError } from '@/components/use-keep-on-error';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RichText } from '@/components/media/rich-text';
import { MediaGallery, type MediaEntry } from '@/components/media/media-gallery';
import { FormFileDrop } from '@/components/media/form-file-drop';

export interface CommentItem {
  id: number;
  body: string;
  type: string;
  status: string;
  createdAt: Date | string;
  userName: string | null;
  /** نویسنده — برای آواتار؛ عکسش را سرور فقط به کسی می‌دهد که نامش را هم می‌بیند. */
  userId?: number | null;
  closedAt: Date | string | null;
  closedBy?: number | null;
  closedByName: string | null;
  /** پاسخ زیرِ والدش می‌نشیند (پورتِ `parent_id`). */
  parentId?: number | null;
  /** نوعِ نویسنده برای رنگِ قاب — عضو (با رنگِ نقش) / کارفرما / کادر. */
  author?: { kind: CommentAuthorKind; color: string | null };
  /** تصویر و فایلِ پیوستِ همین پیام. */
  media?: MediaEntry[];
}

/**
 * رنگِ قابِ کامنت بر اساسِ نویسنده — پورتِ `kteam-by-*`: عضو با رنگِ نقشش
 * (زمینهٔ ۷٪، مرزِ ۴۵٪)، کارفرما سبزآبیِ ثابت، کادر خنثی. با color-mix روی
 * `--card` تا در حالتِ تیره هم زمینه تیره بماند.
 */
function authorTone(author: CommentItem['author']): { className: string; style?: React.CSSProperties } {
  if (author?.kind === 'member' && author.color) {
    return {
      className: '',
      style: {
        backgroundColor: `color-mix(in oklab, ${author.color} 7%, var(--color-card))`,
        borderColor: `color-mix(in oklab, ${author.color} 45%, var(--color-border))`,
      },
    };
  }
  if (author?.kind === 'client') {
    return { className: 'border-teal-500/40 bg-[color-mix(in_oklab,var(--color-teal-500)_7%,var(--color-card))]' };
  }
  if (author?.kind === 'staff') return { className: 'bg-muted/40' };
  return { className: 'bg-card' };
}

type ThreadItem = CommentItem & { parentId: number | null };

function when(value: Date | string | null | undefined, tz: string): string {
  return formatDateTime(value, tz);
}

function SendButton({ label, pending: busy }: { label: string; pending?: boolean }) {
  const status = useFormStatus();
  // فرمِ «پاک‌نشو» (useKeepOnError) وضعیت را از useActionState می‌دهد، نه useFormStatus.
  const pending = busy ?? status.pending;
  const tr = useT();
  return (
    <Button type="submit" size="sm" disabled={pending}>
      {pending ? <><Spinner />{tr('در حال ارسال…')}</> : label}
    </Button>
  );
}

function CommentDelete({ commentId, hasReplies }: { commentId: number; hasReplies: boolean }) {
  const t = useT();
  const confirm = useConfirm();
  // ⚠️ پیش از ۳.۹.۰ نتیجه دور ریخته می‌شد: نه «حذف شد»، نه حتی خطا.
  const toastResult = useResultToast();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      aria-label={t("حذفِ کامنت")}
      disabled={pending}
      onClick={async () => {
        // پورتِ `Comments::delete`: گره و همهٔ پاسخ‌هایش می‌روند — کاربر باید بداند.
        if (await confirm({
          title: t('این کامنت حذف شود؟'),
          description: hasReplies ? t('پاسخ‌های زیرِ آن هم حذف می‌شوند.') : undefined,
        })) {
          startTransition(async () => { toastResult(await deleteCommentAction(commentId)); });
        }
      }}
      variant="ghost"
      size="icon-xs"
      className="text-muted-foreground"
      data-tour="comment-delete"
    >
      <Trash2 className="size-3.5" />
    </Button>
  );
}

/** نشانِ وضعیت + تیک — فقط روی تازه‌ترین پیامِ رشته (پورتِ افزونه). */
function StatusToggle({ comment, canToggle }: { comment: CommentItem; canToggle: boolean }) {
  const t = useT();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const open = isOpen(comment.status);
  const label = statusLabel(comment.type as CommentType, comment.status);

  const chip = label ? <Badge variant={open ? 'warning' : 'success'}>{t(label)}</Badge> : null;
  if (!canToggle) return chip;

  return (
    <div data-tour="comment-toggle" className="flex items-center gap-1">
      {chip}
      <IconButton
        type="button"
        variant="ghost"
        className="size-7"
        label={open ? t('علامت‌زدن به‌عنوانِ انجام‌شده') : t('بازکردنِ دوباره')}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await toggleCommentAction(comment.id);
            if (result.error) setError(result.error);
          })
        }
      >
        {open ? <Check className="size-3.5" /> : <RotateCcw className="size-3.5" />}
      </IconButton>
      {error && <span className="text-[11px] text-destructive">{t(error)}</span>}
    </div>
  );
}

/** فرمِ نوشتن — کامنتِ تازه (بی‌والد) یا پاسخ (با `parentId`). */
function Composer({
  projectId,
  parentId,
  placeholder,
  buttonLabel,
  rows,
  onDone,
}: {
  projectId: number;
  parentId: number | null;
  placeholder: string;
  buttonLabel: string;
  rows: number;
  onDone?: () => void;
}) {
  const [state, formAction, pending] = useActionState<TabActionState, FormData>(async (prev, data) => {
    const result = await addCommentAction(prev, data);
    if (result.ok) onDone?.();
    return result;
  }, {});
  useActionToast(state, { success: 'ثبت شد.' });
  // ⚠️ با خطا متن و پیوست‌ها می‌مانند؛ فقط ثبتِ موفق فرم را خالی می‌کند (ممیزیِ ۲۰۲۶-۱۲).
  const keep = useKeepOnError(formAction, state, (s) => !!s.ok);
  return (
    <form ref={keep.ref} onSubmit={keep.onSubmit} className="grid gap-2">
      <input type="hidden" name="projectId" value={projectId} />
      {parentId !== null && <input type="hidden" name="parentId" value={parentId} />}
      {/* ⚠️ متن اجباری نیست: کامنتِ فقط‌اسکرین‌شات هم کامنت است (سرور هر دو خالی را رد می‌کند). */}
      {/* data-tour: کادرِ اولِ صفحه (کامنتِ تازه) پیش از کادرهای پاسخ می‌آید، پس راهنما همان را نشان می‌دهد. */}
      <div data-tour="comment-attach">
        <FormFileDrop name="media" compact videoLinks>
          <Textarea name="body" rows={rows} placeholder={placeholder} data-tour="comment-input" />
        </FormFileDrop>
      </div>
      <div data-tour="comment-send" className="flex justify-end"><SendButton label={buttonLabel} pending={pending} /></div>
    </form>
  );
}

/** یک پیامِ رشته — ریشه یا پاسخ؛ نشان و کنترل‌ها فقط روی تازه‌ترین پیام. */
function Node({
  comment,
  thread,
  projectId,
  canManage,
  canInteract,
  isFrozen,
  depth,
}: {
  comment: ThreadItem;
  thread: Thread<ThreadItem>;
  projectId: number;
  canManage: boolean;
  canInteract: boolean;
  isFrozen: boolean;
  depth: number;
}) {
  const t = useT();
  const tz = useTimeZone();
  const [replying, setReplying] = useState(false);
  const isLatest = comment.id === thread.latest.id;
  const closed = !isOpen(thread.status);
  const hasReplies = thread.replies.some((r) => r.node.parentId === comment.id);
  const tone = authorTone(comment.author);

  return (
    /**
     * ⚠️ تودرتوییِ واقعی: پیش از این هر پاسخ — در هر عمقی — همان یک پله
     * تورفتگی می‌گرفت، پس «پاسخ به پاسخ» از «پاسخ به ریشه» قابلِ تشخیص
     * نبود. حالا تورفتگی با عمق زیاد می‌شود (تا چهار پله، وگرنه روی
     * موبایل ستون به صفر می‌رسد) و یک خطِ عمودی رشته را نشان می‌دهد.
     */
    <div
      className={cn(
        depth > 0 ? 'rounded-lg border border-s-2 border-s-primary/40 p-3' : 'rounded-xl border p-3',
        tone.className,
      )}
      style={{ ...tone.style, ...(depth > 0 ? { marginInlineStart: Math.min(depth, 4) * 14 } : {}) }}
      data-author={comment.author?.kind}
      data-tour="comment-thread"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid min-w-0 flex-1 gap-2">
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <UserName userId={comment.userId} name={comment.userName ?? '—'} size="sm" nameClassName="font-medium text-foreground" />
            <span className="num">{when(comment.createdAt, tz)}</span>
          </p>
          <RichText text={comment.body} projectId={projectId} />
          {comment.media && comment.media.length > 0 && (
            <MediaGallery
              items={isFrozen ? comment.media.map((m) => ({ ...m, canDelete: false })) : comment.media}
              projectId={projectId}
              size="sm"
            />
          )}
          {/* «انجام شد توسط X» — فقط روی تازه‌ترین پیام و فقط وقتی واقعاً بسته شده باشد. */}
          {isLatest && closed && comment.closedByName && comment.closedAt && (
            <p className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
              ✓ {t('{label} توسط', { label: statusLabel(comment.type as CommentType, comment.status) })}
              <UserName userId={comment.closedBy} name={comment.closedByName} />
              <span className="num">· {when(comment.closedAt, tz)}</span>
            </p>
          )}
        </div>
        <div className="flex items-center gap-1">
          {isLatest && <StatusToggle comment={comment} canToggle={canInteract && !isFrozen} />}
          {canManage && !isFrozen && <CommentDelete commentId={comment.id} hasReplies={hasReplies} />}
        </div>
      </div>

      {/* پاسخ — روی تازه‌ترین پیام و فقط وقتی پروژه منجمد نیست (پورتِ افزونه). */}
      {isLatest && canInteract && !isFrozen && (
        <div className="mt-2">
          {replying ? (
            <Composer
              projectId={projectId}
              parentId={comment.id}
              placeholder={t('پاسخ شما…')}
              buttonLabel={t('ارسال پاسخ')}
              rows={2}
              onDone={() => setReplying(false)}
            />
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-tour="comment-reply"
              onClick={() => setReplying(true)}
              className="text-muted-foreground"
            >
              <Reply className="size-3.5" />
              {t('پاسخ')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** یک رشته (کامنت یا بازبینی) — زیرتب‌های وضعیت، رشته‌ها با پاسخ‌هایشان، و فرمِ خودش. */
function ThreadList({
  projectId,
  comments,
  canManage,
  canInteract,
  isFrozen,
}: {
  projectId: number;
  comments: CommentItem[];
  canManage: boolean;
  canInteract: boolean;
  isFrozen: boolean;
}) {
  const t = useT();

  /**
   * پورتِ `render_thread`: رشته‌ها با وضعیتِ **تازه‌ترین** پیامشان به دو
   * سطلِ «نیازمند بررسی» / «انجام‌شده» می‌روند؛ تازه‌ترین رشته اول.
   */
  const { open, closed } = buildThreads<ThreadItem>(
    comments.map((c) => ({ ...c, parentId: c.parentId ?? null })),
  );
  const [bucket, setBucket] = useState<'open' | 'closed'>(open.length > 0 || closed.length === 0 ? 'open' : 'closed');
  const list = bucket === 'open' ? open : closed;

  return (
    <div className="grid gap-3">
      {/* پورتِ افزونه: روی پروژهٔ منجمد فرمِ نوشتن اصلاً نیست. */}
      {canInteract && !isFrozen && (
        <Composer
          projectId={projectId}
          parentId={null}
          placeholder={t("دیدگاه خود را بنویسید…")}
          buttonLabel={t('ارسال کامنت')}
          rows={3}
        />
      )}

      <Tabs value={bucket} onValueChange={(v) => setBucket(v as typeof bucket)}>
        <TabsList data-tour="comment-buckets">
          {(['open', 'closed'] as const).map((key) => (
            <TabsTrigger key={key} value={key} className="flex-none px-3">
              {key === 'open' ? t('نیازمند بررسی') : t('انجام‌شده')}
              {/* عدد نشانِ جداست، نه ادامهٔ کلمه — در راست‌به‌چپ می‌چسبید. */}
              <Badge variant="secondary" className="num px-1.5 py-0 text-[10px]">
                {key === 'open' ? open.length : closed.length}
              </Badge>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {list.length === 0 ? (
        <EmptyState title={bucket === 'open' ? t("موردی برای بررسی نیست.") : t("موردی نیست.")} />
      ) : (
        // ⚠️ فاصلهٔ بیشتر بینِ رشته‌ها از فاصلهٔ داخلِ یک رشته: مرزِ دو گفتگو
        // باید از مرزِ دو پیامِ یک گفتگو پررنگ‌تر باشد.
        <ul className="grid gap-5">
          {list.map((thread) => (
            <li key={thread.root.id} className="grid gap-2">
              <Node
                comment={thread.root}
                thread={thread}
                projectId={projectId}
                  canManage={canManage}
                canInteract={canInteract}
                isFrozen={isFrozen}
                depth={0}
              />
              {thread.replies.map((r) => (
                <Node
                  key={r.node.id}
                  comment={r.node}
                  thread={thread}
                  projectId={projectId}
                      canManage={canManage}
                  canInteract={canInteract}
                  isFrozen={isFrozen}
                  depth={r.depth}
                />
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * تبِ کامنت‌ها — **یک** رشته، با پاسخ‌های تودرتو؛ وضعیتِ هر رشته از تازه‌ترین
 * پیامش می‌آید و هر شرکت‌کننده می‌تواند آن را عوض کند.
 *
 * ⚠️ رشتهٔ دومِ «بازبینی» برداشته شد (مهاجرتِ 0026). مکانیزمش با کامنت مو
 * نمی‌زد و تنها تفاوتش نامِ حالتِ بسته بود؛ در عوض هیچ شمارنده‌ای آن را
 * نمی‌دید — داشبورد صریحاً `type='comment'` فیلتر می‌کرد و کارتِ «کامنت باز»
 * ِ پروژه بازبینیِ **حل‌شده** را باز حساب می‌کرد. یک جا برای گفت‌وگو، و
 * تسک برای کار.
 */
export function CommentsTab({
  projectId,
  comments,
  canManage,
  canInteract,
  isFrozen = false,
}: {
  projectId: number;
  comments: CommentItem[];
  canManage: boolean;
  /** هر شرکت‌کننده (عضو/کارفرما) تیکِ «انجام شد» می‌زند — پورتِ `handle_comment_status`. */
  canInteract: boolean;
  isFrozen?: boolean;
}) {
  return (
    <div className="grid gap-4">
      <ThreadList
        projectId={projectId}
        comments={comments}
        canManage={canManage}
        canInteract={canInteract}
        isFrozen={isFrozen}
      />
    </div>
  );
}
