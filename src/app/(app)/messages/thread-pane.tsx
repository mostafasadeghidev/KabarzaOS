'use client';

import { shortName } from '@/lib/short-name';
import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowRight, Archive, Bell, BellOff, Check, CheckCheck, CornerUpLeft, FolderKanban, Hash, Lock, LockOpen, Megaphone, Pencil, Trash2 } from 'lucide-react';
import {
  deleteGroupMessageAction, deleteThreadAction, editMessageAction, leaveThreadAction,
  openThreadAction, replyAction, setGroupLockAction, setMutedAction, type MessageState,
} from './_form/actions';
import { useLiveEvents } from '@/components/live';
import { GroupComposer, MessageBody, ReplyBar, ReplyQuote, SendButton, type ReplyTarget } from './group-parts';
import { monogram } from '@/domain/files/monogram';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { PresenceBadge } from '@/components/presence';
import { DefaultAvatar } from '@/components/default-avatar';
import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Marker, MarkerContent } from '@/components/ui/marker';
import {
  Message, MessageAvatar, MessageContent, MessageFooter, MessageGroup, MessageHeader,
} from '@/components/ui/message';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { submitOnModEnter, useModEnterLabel } from '@/lib/submit-shortcut';
import { useConfirm } from '@/components/ui/confirm';
import { useToast } from '@/components/ui/toast';
import { useT, useTimeZone } from '@/i18n/client';
import { formatDateTime } from '@/i18n/datetime';
import { cn } from '@/lib/utils';
import { Hint } from '@/components/ui/tooltip';

/**
 * قابِ یک گفتگو — سربرگ، پیام‌ها، پولِ زنده و کادرِ پاسخ (۲.۳۳.۰).
 *
 * ⚠️ چرا جدا: صفحهٔ «پیام‌ها» و تبِ «گروهِ گفتگو» ِ پروژه هر دو همین را
 * می‌کشند. پیش از این تبِ پروژه فقط به صفحهٔ پیام‌ها لینک می‌داد، چون یک گفتگو
 * با دو پیاده‌سازی یعنی هر بهبودی دو بار و یکی همیشه عقب؛ حالا یک پیاده‌سازی،
 * دو جا.
 */

export type Thread = Awaited<ReturnType<typeof openThreadAction>>;
type ThreadMessage = Thread['messages'][number];

/**
 * آواتارِ گفتگو — تک‌نگارِ رنگی روی `Avatar` ِ shadcn.
 *
 * ⚠️ رنگ فقط از **برچسب** ساخته می‌شود، نه از شناسهٔ کاربر: برچسب سمتِ سرور
 * ماسک می‌شود (R-MSG-03) و همهٔ مدیران «مدیریت»اند. اگر رنگ از شناسهٔ واقعی
 * می‌آمد، دو «مدیریت» با دو رنگ از هم تشخیص داده می‌شدند و ماسک بی‌اثر می‌شد.
 */
export function ChatAvatar({ label, userId, size = 'default' }: {
  label: string;
  /**
   * شناسه‌ای که عکسش آمدنی است — سرور فقط وقتی می‌دهد که برچسب ماسک نشده
   * (`personAvatarId`). عکس نبود، همان تک‌نگارِ برچسب می‌ماند.
   */
  userId?: number | null;
  size?: 'sm' | 'default' | 'lg';
}) {
  const { letter, background } = monogram(0, label || '—');
  return (
    <Avatar size={size}>
      {userId ? <AvatarImage src={`/api/users/${userId}/avatar`} alt="" className="object-cover" /> : null}
      {/*
        شخص بی‌عکس ← آواتارِ پیش‌فرض (۲.۵.۰)؛ کانال و «مدیریت» (بی‌شناسه) همان حرفِ رنگی.
        اگر تصویرِ پیش‌فرض بار نشد، باز همان حرف.
      */}
      {userId ? (
        <AvatarFallback className="bg-muted" delayMs={150}>
          <DefaultAvatar
            fallback={(
              <span className="flex size-full items-center justify-center rounded-full font-semibold text-white" style={{ background }}>
                {letter}
              </span>
            )}
          />
        </AvatarFallback>
      ) : (
        <AvatarFallback className="font-semibold text-white" style={{ background }}>
          {letter}
        </AvatarFallback>
      )}
      {userId ? <PresenceBadge userId={userId} /> : null}
    </Avatar>
  );
}

/** نشانِ گروه به‌جای آواتار — # برای کانالِ تیم، پوشه برای گروهِ پروژه. */
export function GroupIcon({ kind, size = 'lg' }: { kind: 'channel' | 'project'; size?: 'default' | 'lg' }) {
  const Icon = kind === 'channel' ? Hash : FolderKanban;
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary',
        size === 'lg' ? 'size-10' : 'size-8',
      )}
    >
      <Icon className={size === 'lg' ? 'size-5' : 'size-4'} />
    </span>
  );
}

/**
 * تکه‌های گفتگو: جداکنندهٔ روز + دسته‌های پیاپیِ یک فرستنده.
 *
 * ⚠️ دسته‌بندی فقط نمایشی است: نامِ فرستنده سرِ دسته و آواتار تهِ دسته می‌آید
 * (الگوی `MessageGroup` ِ shadcn)، ولی هر پیام ساعت و تیکِ خودش را نگه می‌دارد
 * — رسیدِ خواندن به‌ازای هر پیام است (R-MSG-07) و نباید در دسته گم شود.
 */
type Block =
  | { kind: 'day'; key: string; day: string }
  | { kind: 'group'; key: string; fromUserId: number; fromName: string; fromAvatarId: number | null; items: ThreadMessage[] };

function toBlocks(messages: ThreadMessage[], tz: string): Block[] {
  const blocks: Block[] = [];
  let day = '';
  for (const m of messages) {
    const d = formatDateTime(m.createdAt, tz).slice(0, 10);
    if (d !== day) {
      day = d;
      blocks.push({ kind: 'day', key: `d${d}`, day: d });
    }
    const last = blocks[blocks.length - 1];
    if (last?.kind === 'group' && last.fromUserId === m.fromUserId) last.items.push(m);
    else blocks.push({ kind: 'group', key: `g${m.id}`, fromUserId: m.fromUserId, fromName: m.fromName ?? '—', fromAvatarId: m.fromAvatarId ?? null, items: [m] });
  }
  return blocks;
}

export function ThreadPane({
  threadId,
  viewerId,
  poll,
  onClose,
  onRead,
  backButtonClass = '@3xl/main:hidden',
  showProjectLink = true,
}: {
  threadId: number;
  /** خودِ بیننده — پیام‌های او سمتِ دیگر می‌نشینند و تیکِ خواندن می‌گیرند. */
  viewerId: number;
  /** پولِ گفت‌وگوی زنده — از تنظیماتِ سامانه. */
  poll: { enabled: boolean; seconds: number };
  /** بستنِ گفتگو (دکمهٔ برگشت، پس از حذف، یا گفتگوی باز‌نشدنی). */
  onClose?: () => void;
  /** گفتگو (یا پیامِ تازه‌اش) همین حالا خوانده شد — فهرستِ کنارش بجش را بردارد. */
  onRead?: () => void;
  /** کلاسِ دکمهٔ برگشت؛ `null` = بی‌دکمه (مثلاً در تبِ پروژه). */
  backButtonClass?: string | null;
  /** لینکِ «صفحهٔ پروژه» در سربرگِ گروهِ پروژه — در خودِ صفحهٔ پروژه بی‌معناست. */
  showProjectLink?: boolean;
}) {
  const tr = useT();
  const sendKeys = useModEnterLabel();
  const tz = useTimeZone();
  const { show } = useToast();
  const confirm = useConfirm();
  const [thread, setThread] = useState<Thread | null>(null);
  const [pending, startTransition] = useTransition();
  const [replyState, replyFormAction] = useActionState<MessageState, FormData>(replyAction, {});
  /** پاسخ به یک پیامِ مشخص و ویرایشِ پیامِ خودم (۲.۶۵.۰). */
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null);
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null);

  // پس از ارسالِ موفق، نوارِ «در پاسخ به» بسته می‌شود؛ با عوض شدنِ گفتگو هر دو.
  useEffect(() => { if (replyState.ok) setReplyTo(null); }, [replyState]);
  useEffect(() => { setReplyTo(null); setEditing(null); }, [threadId]);

  useEffect(() => {
    let alive = true;
    openThreadAction(threadId)
      .then((t) => { if (alive) { setThread(t); onRead?.(); } })
      .catch(() => {
        show(tr('این گفتگو در دسترس نیست.'), 'error');
        // ⚠️ گفتگوی باز‌نشدنی بسته می‌شود؛ وگرنه قابِ گفتگو در حالتِ بارگذاری می‌ماند.
        if (alive) onClose?.();
      });
    return () => { alive = false; };
  }, [threadId, replyState]);

  /**
   * گفت‌وگوی زنده — پورتِ پولِ `admin-messages.js`.
   *
   * ⚠️ سه شرطِ خاموشی، و هر سه لازم‌اند:
   *  · تنظیمِ سامانه خاموش باشد (سرور هم همین را چک می‌کند)،
   *  · گفت‌وگویی باز نباشد،
   *  · تب پنهان باشد — پولِ تبِ پنهان فقط سرور را گرم می‌کند.
   *
   * ⚠️ اثرانگشت در `ref` نگه داشته می‌شود، نه در state: گذاشتنش در state
   * افکت را دوباره راه می‌انداخت و تایمر هر بار از نو ساخته می‌شد.
   */
  const fpRef = useRef('');
  const tickRef = useRef<() => void>(() => {});
  /*
   * ۳.۱۴.۰ — خبرِ لحظه‌ای: پیامِ تازهٔ همین گفتگو همان لحظه می‌رسد. تا خط برقرار است، پرسیدنِ دوره‌ای
   * فقط پشتیبان است (هر ۶۰ ثانیه)؛ قطع که شد، همان فاصلهٔ قبلی.
   */
  const live = useLiveEvents((kind, data) => {
    if (kind === 'ready' || (kind === 'm' && Number(data) === threadId)) tickRef.current();
  });
  const pollSeconds = live ? 60 : Math.max(3, poll.seconds);
  useEffect(() => {
    if (!poll.enabled) return;
    fpRef.current = '';
    let alive = true;

    const tick = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch(
          `/api/messages/poll?thread=${threadId}&fp=${encodeURIComponent(fpRef.current)}`,
        );
        if (!res.ok) return;
        const data = await res.json() as {
          changed: boolean; fingerprint?: string; messages?: Thread['messages']; readUpTo?: number;
          mentionNames?: Record<number, string>;
        };
        if (!alive) return;
        if (data.fingerprint) fpRef.current = data.fingerprint;
        if (data.changed && data.messages) {
          onRead?.();
          setThread((cur) => (cur
            ? {
              ...cur,
              messages: data.messages!,
              readUpTo: data.readUpTo ?? cur.readUpTo,
              mentionNames: { ...cur.mentionNames, ...data.mentionNames },
            }
            : cur));
        }
      } catch { /* شبکهٔ قطع نباید چیزی را بشکند؛ تیکِ بعدی دوباره تلاش می‌کند. */ }
    };

    tickRef.current = () => { void tick(); };
    void tick();
    const timer = setInterval(() => { void tick(); }, pollSeconds * 1000);
    const onVisible = () => { if (!document.hidden) void tick(); };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [threadId, poll.enabled, pollSeconds]);

  // ---- گفتگو: پیمایش تا آخرین پیام ----
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrolledFor = useRef<number | null>(null);
  const [atEnd, setAtEnd] = useState(true);
  const lastMessageId = thread ? thread.messages[thread.messages.length - 1]?.id ?? null : null;
  const lastIsMine = thread ? thread.messages[thread.messages.length - 1]?.fromUserId === viewerId : false;

  /**
   * ⚠️ با بازشدنِ گفتگو همیشه ته، ولی با پیامِ تازه فقط اگر کاربر همان
   * پایین است — کسی که بالا رفته تا پیامِ قدیمی را بخواند نباید پرت شود.
   * پیامِ تازهٔ خودم (مثلاً پاسخ به پیامی در بالا) همیشه به ته می‌برد (۲.۶۵.۰).
   */
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !thread) return;
    const switched = scrolledFor.current !== thread.thread.id;
    const nearEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (switched || nearEnd || lastIsMine) el.scrollTop = el.scrollHeight;
    scrolledFor.current = thread.thread.id;
    setAtEnd(true);
  }, [thread?.thread.id, lastMessageId]);

  const scrollToEnd = () => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  const blocks = useMemo(() => (thread ? toBlocks(thread.messages, tz) : []), [thread, tz]);
  const today = formatDateTime(new Date(), tz).slice(0, 10);
  const yesterday = formatDateTime(new Date(Date.now() - 86_400_000), tz).slice(0, 10);
  const dayLabel = (day: string) =>
    day === today ? tr('امروز') : day === yesterday ? tr('دیروز') : day;

  /**
   * ⚠️ دو معنا، دو دکمه (R-MSG-11): سازنده/مدیر گفتگو را برای **همه** حذف
   * می‌کند؛ گیرندهٔ عادی فقط از صندوقِ **خودش** کنار می‌گذارد و رشته برای
   * بقیه می‌ماند. هر دو پیش از اجرا تأیید می‌خواهند — مثلِ هر حذفِ دیگرِ اپ.
   */
  const removeThread = async () => {
    if (!thread) return;
    const everyone = thread.thread.canDelete;
    const ok = await confirm({
      title: thread.group
        ? tr('این گروه با همهٔ پیام‌هایش حذف شود؟')
        : everyone ? tr('این گفتگو برای همه حذف شود؟') : tr('این گفتگو از صندوقِ شما برداشته شود؟'),
      description: thread.group
        ? tr('گروه برای همهٔ اعضا پاک می‌شود و برنمی‌گردد.')
        : everyone
          ? tr('پیام‌های آن برای طرفِ مقابل هم پاک می‌شوند.')
          : tr('گفتگو برای طرفِ مقابل می‌ماند.'),
      confirmLabel: tr('حذف'),
    });
    if (!ok) return;
    startTransition(async () => {
      const result = everyone
        ? await deleteThreadAction(thread.thread.id)
        : await leaveThreadAction(thread.thread.id);
      if (result.error) show(tr(result.error), 'error');
      else {
        onClose?.();
        show(thread.thread.label ? tr('گفتگو با «{name}» حذف شد.', { name: shortName(thread.thread.label) }) : tr('گفتگو حذف شد.'), 'success');
      }
    });
  };

  /** بی‌صدا کردنِ گروه — فقط برای خودِ بیننده. */
  const toggleMute = () => {
    if (!thread?.group) return;
    const next = !thread.group.muted;
    startTransition(async () => {
      const result = await setMutedAction(thread.thread.id, next);
      if (result.error) { show(tr(result.error), 'error'); return; }
      setThread((cur) => (cur?.group ? { ...cur, group: { ...cur.group, muted: next } } : cur));
      show(next ? tr('گروه بی‌صدا شد؛ منشن‌ها همچنان می‌رسند.') : tr('اعلان‌های گروه دوباره روشن شد.'), 'success');
    });
  };

  /**
   * قفل/بازکردنِ دستیِ گروهِ پروژه (۳.۱۰.۰) — پس از آن گفتگو از نو خوانده می‌شود تا کادرِ نوشتن
   * و جملهٔ «فقط‌خواندنی» از سرور بیایند، نه حدسِ کلاینت.
   */
  const toggleLock = () => {
    if (!thread?.group) return;
    const next = thread.group.readOnly !== 'locked';
    startTransition(async () => {
      const result = await setGroupLockAction(thread.thread.id, next);
      if (result.error) { show(tr(result.error), 'error'); return; }
      setThread(await openThreadAction(thread.thread.id));
      show(next ? tr('گروه قفل شد؛ فقط تاریخچه دیده می‌شود.') : tr('قفلِ گروه باز شد.'), 'success');
    });
  };

  /** رفتن به پیامی که نقل شده — و برجسته کردنِ کوتاهش. */
  const jumpTo = (id: number) => {
    const el = document.getElementById(`msg-${id}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('ring-2', 'ring-primary/40', 'rounded-lg');
    setTimeout(() => el.classList.remove('ring-2', 'ring-primary/40', 'rounded-lg'), 1500);
  };

  /** ذخیرهٔ ویرایش — فقط پیامِ خودم و تا ۲۴ ساعت (سرور می‌سنجد). */
  const saveEdit = () => {
    if (!editing) return;
    const { id, text } = editing;
    startTransition(async () => {
      const result = await editMessageAction(id, restoreMentions(text, thread?.mentionNames ?? {}));
      if (result.error) { show(tr(result.error), 'error'); return; }
      setThread((cur) => (cur
        ? { ...cur, messages: cur.messages.map((m) => (m.id === id ? { ...m, body: result.body ?? text, editedAt: new Date(result.editedAt ?? Date.now()) } : m)) }
        : cur));
      setEditing(null);
    });
  };

  /** حذفِ یک پیام در گروه — نویسنده یا مدیر (سرور هم می‌سنجد). */
  const removeMessage = async (messageId: number) => {
    if (!thread) return;
    const ok = await confirm({ title: tr('این پیام حذف شود؟'), confirmLabel: tr('حذف') });
    if (!ok) return;
    startTransition(async () => {
      const result = await deleteGroupMessageAction(messageId);
      if (result.error) { show(tr(result.error), 'error'); return; }
      setThread((cur) => (cur ? { ...cur, messages: cur.messages.filter((m) => m.id !== messageId) } : cur));
    });
  };

  if (thread === null || thread.thread.id !== threadId) {
    return (
      <div className="flex flex-1 items-center justify-center text-muted-foreground">
        <Spinner />
      </div>
    );
  }

  return (
    <>
      {/* سربرگ: طرفِ مقابل (ماسک‌شده) + نشانِ اعلانِ یک‌طرفه — پورتِ `chat.php`. */}
      <header data-tour="messages-thread-header" className="flex items-center gap-3 border-b px-3 py-2.5">
        {onClose && backButtonClass !== null && (
          <IconButton
            variant="ghost"
            label={tr('صندوق پیام')}
            className={backButtonClass}
            onClick={onClose}
          >
            <ArrowRight className="ltr:rotate-180" />
          </IconButton>
        )}
        {thread.group
          ? <GroupIcon kind={thread.group.kind} size="default" />
          : <ChatAvatar label={thread.thread.label} userId={thread.thread.avatarUserId} />}
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h2 className="truncate text-sm font-semibold">{thread.thread.label || tr('گفتگو')}</h2>
          {thread.group ? (
            <p className="truncate text-xs text-muted-foreground">
              {tr('{n} عضو', { n: thread.group.memberCount })}
              {thread.group.retentionDays > 0 && (
                <> · {tr('پیام‌ها {days} روز می‌مانند', { days: thread.group.retentionDays })}</>
              )}
              {thread.group.projectId && showProjectLink && (
                <> · <Link href={`/projects/${thread.group.projectId}`} className="underline-offset-4 hover:underline">{tr('صفحهٔ پروژه')}</Link></>
              )}
            </p>
          ) : thread.thread.peer ? (
            /* ۲.۶۵.۰ — روشن بگوید چه کسی این گفتگو را می‌بیند. */
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <Lock className="size-3" />
              {tr('خصوصی — فقط شما دو نفر می‌بینید')}
            </p>
          ) : !thread.thread.allowReply && (
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <Megaphone className="size-3" />
              {tr('اعلان یک‌طرفه')}
            </p>
          )}
        </div>
        {/* بی‌صدا فقط برای خودِ بیننده؛ منشن همیشه می‌رسد. */}
        {thread.group && (
          <IconButton
            variant="ghost"
            data-tour="messages-thread-mute"
            label={thread.group.muted ? tr('روشن کردنِ اعلان‌های گروه') : tr('بی‌صدا کردنِ گروه')}
            className="text-muted-foreground"
            disabled={pending}
            onClick={toggleMute}
          >
            {thread.group.muted ? <BellOff /> : <Bell />}
          </IconButton>
        )}
        {/* قفلِ دستی — مدیر یا مدیرِ پروژه، حتی وقتی پروژه در حالِ اجراست (۳.۱۰.۰). */}
        {thread.group?.canLock && (
          <IconButton
            variant="ghost"
            data-tour="messages-thread-lock"
            label={thread.group.readOnly === 'locked' ? tr('باز کردنِ قفلِ گروه') : tr('قفل کردنِ گروه')}
            className={thread.group.readOnly === 'locked' ? 'text-amber-700 dark:text-amber-500' : 'text-muted-foreground'}
            aria-pressed={thread.group.readOnly === 'locked'}
            disabled={pending}
            onClick={toggleLock}
          >
            {thread.group.readOnly === 'locked' ? <Lock /> : <LockOpen />}
          </IconButton>
        )}
        {/* ⚠️ از گروه نمی‌شود «بیرون رفت»؛ حذف فقط برای کسی که حقِ حذفِ کلِ گروه را دارد. */}
        {(!thread.group || thread.thread.canDelete) && (
          <IconButton
            variant="ghost"
            data-tour="messages-thread-delete"
            label={thread.group ? tr('حذفِ گروه') : thread.thread.canDelete ? tr('حذف گفتگو') : tr('حذف از صندوق')}
            className="text-muted-foreground hover:text-destructive"
            disabled={pending}
            onClick={() => { void removeThread(); }}
          >
            {pending ? <Spinner /> : <Trash2 />}
          </IconButton>
        )}
      </header>

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          data-tour="messages-thread-list"
          onScroll={(e) => {
            const el = e.currentTarget;
            setAtEnd(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
          }}
          className="h-full overflow-y-auto overscroll-contain"
        >
          <div className="flex min-h-full flex-col justify-end gap-4 p-4">
            {/*
              پیام‌های خودم سمتِ دیگر و رنگی؛ نامِ فرستنده فقط سرِ دستهٔ پیام‌های دیگران.
              تیکِ ✓/✓✓ (R-MSG-07): ✓✓ وقتی **همهٔ** طرف‌های دیگر به آن رسیده‌اند —
              و مثلِ نسخهٔ قبلی فقط برای مدیران نمایش داده می‌شود.
            */}
            {blocks.map((block) => {
              if (block.kind === 'day') {
                return (
                  <Marker key={block.key} variant="separator" className="text-xs">
                    <MarkerContent className={cn(block.day !== today && block.day !== yesterday && 'num')}>
                      {dayLabel(block.day)}
                    </MarkerContent>
                  </Marker>
                );
              }
              const mine = block.fromUserId === viewerId;
              return (
                <MessageGroup key={block.key}>
                  {block.items.map((m, i) => {
                    const lastInGroup = i === block.items.length - 1;
                    const read = m.id <= thread.readUpTo;
                    const isEditing = editing?.id === m.id;
                    return (
                      <Message key={m.id} id={`msg-${m.id}`} align={mine ? 'end' : 'start'} className="transition-shadow">
                        {!mine && (
                          <MessageAvatar className={cn(!lastInGroup && 'invisible')}>
                            <ChatAvatar label={block.fromName} userId={block.fromAvatarId} />
                          </MessageAvatar>
                        )}
                        <MessageContent className="gap-1">
                          {!mine && i === 0 && <MessageHeader>{block.fromName}</MessageHeader>}
                          {isEditing ? (
                            /* ویرایشِ درجا (۲.۶۵.۰) — Ctrl/⌘+Enter ذخیره، Esc لغو. */
                            <div className="grid w-full min-w-64 gap-1.5">
                              <Textarea
                                autoFocus
                                value={editing.text}
                                onChange={(e) => setEditing({ id: m.id, text: e.target.value })}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') { e.preventDefault(); setEditing(null); }
                                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveEdit(); }
                                }}
                                rows={2}
                                className="max-h-40 min-h-10 resize-none"
                                aria-label={tr('ویرایشِ پیام')}
                              />
                              <div className="flex justify-end gap-1.5">
                                <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>{tr('انصراف')}</Button>
                                <Button type="button" size="sm" disabled={pending || editing.text.trim() === ''} onClick={saveEdit}>{tr('ذخیره')}</Button>
                              </div>
                            </div>
                          ) : (
                            <Bubble variant={mine ? 'default' : 'muted'} align={mine ? 'end' : 'start'}>
                              <BubbleContent className="whitespace-pre-wrap">
                                {m.replyTo && <ReplyQuote reply={m.replyTo} onPrimary={mine} onJump={jumpTo} />}
                                <MessageBody body={m.body} names={thread.mentionNames} viewerId={viewerId} onPrimary={mine} />
                              </BubbleContent>
                            </Bubble>
                          )}
                          <MessageFooter className="gap-1 font-normal">
                            <Hint label={formatDateTime(m.createdAt, tz)}>
                              <span className="num">{formatDateTime(m.createdAt, tz).slice(11)}</span>
                            </Hint>
                            {m.editedAt && (
                              <Hint label={tr('ویرایش: {at}', { at: formatDateTime(m.editedAt, tz) })}>
                                <span className="text-muted-foreground/80">{tr('ویرایش‌شده')}</span>
                              </Hint>
                            )}
                            {/* پاسخ به همین پیام (۲.۶۵.۰) — هر جا که می‌شود نوشت. */}
                            {thread.canReply && !isEditing && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyTo({ id: m.id, fromName: mine ? tr('خودتان') : (m.fromName ?? '—'), snippet: snippetFor(m.body) });
                                  // کادرِ نوشتن آمادهٔ تایپ شود (ساده یا گروهی).
                                  requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('textarea[data-composer]')?.focus());
                                }}
                                data-tour="messages-reply-btn"
                                className="text-muted-foreground/70 hover:text-foreground"
                                aria-label={tr('پاسخ به این پیام')}
                              >
                                <CornerUpLeft className="size-3" />
                              </button>
                            )}
                            {/* ویرایش: فقط پیامِ خودم، تا ۲۴ ساعت. */}
                            {mine && m.canEdit && thread.canReply && !isEditing && (
                              <button
                                type="button"
                                onClick={() => setEditing({ id: m.id, text: plainForEdit(m.body, thread.mentionNames) })}
                                data-tour="messages-edit-btn"
                                className="text-muted-foreground/70 hover:text-foreground"
                                aria-label={tr('ویرایشِ این پیام')}
                              >
                                <Pencil className="size-3" />
                              </button>
                            )}
                            {/* حذفِ تک‌پیام فقط در گروه: پیامِ خودم، یا هر پیام برای مدیر. */}
                            {thread.group && (mine || thread.thread.canDelete) && (
                              <button
                                type="button"
                                onClick={() => { void removeMessage(m.id); }}
                                className="text-muted-foreground/70 hover:text-destructive"
                                aria-label={tr('حذفِ این پیام')}
                              >
                                <Trash2 className="size-3" />
                              </button>
                            )}
                            {mine && thread.thread.showReceipts && (
                              <Hint label={read ? tr('خوانده شد') : tr('تحویل شد')}>
                                <span
                                  className={cn('inline-flex', read && 'text-primary')}
                                  aria-label={read ? tr('خوانده شد') : tr('تحویل شد')}
                                >
                                  {read ? <CheckCheck className="size-3.5" /> : <Check className="size-3.5" />}
                                </span>
                              </Hint>
                            )}
                          </MessageFooter>
                        </MessageContent>
                      </Message>
                    );
                  })}
                </MessageGroup>
              );
            })}
          </div>
        </div>

        {/* رفتن به آخرین پیام — فقط وقتی کاربر از ته فاصله گرفته. */}
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          onClick={scrollToEnd}
          aria-label={tr('رفتن به آخرین پیام')}
          className={cn(
            'absolute inset-x-0 bottom-3 mx-auto rounded-full border shadow-sm transition-opacity',
            atEnd && 'pointer-events-none opacity-0',
          )}
        >
          <ArrowDown />
        </Button>
      </div>

      {thread.canReply && thread.group ? (
        <GroupComposer
          key={thread.thread.id}
          threadId={thread.thread.id}
          formAction={replyFormAction}
          state={replyState}
          mentionables={thread.group.mentionables}
          canMentionAll={thread.group.canMentionAll}
          placeholder={sendKeys ? tr('پیام… (@ برای منشن، {keys} برای ارسال)', { keys: sendKeys }) : tr('پیام… (@ برای منشن)')}
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(null)}
        />
      ) : thread.group?.readOnly === 'archived' ? (
        <p className="flex items-center gap-2 border-t bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
          <Archive className="size-3.5 shrink-0" />
          {tr('این پروژه بایگانی شده است؛ گروهش فقط‌خواندنی است.')}
        </p>
      ) : thread.group?.readOnly === 'closed' ? (
        <p className="flex items-center gap-2 border-t bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
          <Archive className="size-3.5 shrink-0" />
          {tr('این پروژه تکمیل، لغو یا متوقف شده است؛ گروهش فقط‌خواندنی است.')}
        </p>
      ) : thread.group?.readOnly === 'locked' ? (
        <p className="flex items-center gap-2 border-t bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
          <Lock className="size-3.5 shrink-0" />
          {thread.group.lockedByName
            ? tr('{name} این گروه را قفل کرده است؛ فقط تاریخچه دیده می‌شود.', { name: thread.group.lockedByName })
            : tr('این گروه قفل شده است؛ فقط تاریخچه دیده می‌شود.')}
        </p>
      ) : thread.group?.readOnly === 'announce' ? (
        <p className="flex items-center gap-2 border-t bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
          <Megaphone className="size-3.5 shrink-0" />
          {tr('در این کانال فقط مدیران می‌نویسند.')}
        </p>
      ) : thread.canReply ? (
        <form data-composer-bar data-tour="messages-composer" action={replyFormAction} className="border-t p-3">
          <input type="hidden" name="threadId" value={thread.thread.id} />
          {replyTo && <ReplyBar target={replyTo} onCancel={() => setReplyTo(null)} />}
          <div className="flex items-end gap-2">
            <Textarea
              name="body"
              data-composer
              rows={1}
              placeholder={sendKeys ? tr('پاسخ شما… ({keys} برای ارسال)', { keys: sendKeys }) : tr('پاسخ شما…')}
              aria-label={tr('پاسخ شما…')}
              onKeyDown={submitOnModEnter}
              required
              className="max-h-40 min-h-10 resize-none"
            />
            <SendButton label={tr('ارسال')} />
          </div>
          {replyState.error && <p className="mt-2 text-xs text-destructive">{tr(replyState.error)}</p>}
        </form>
      ) : (
        <p className="flex items-center gap-2 border-t bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
          {thread.thread.peer ? <Lock className="size-3.5 shrink-0" /> : <Megaphone className="size-3.5 shrink-0" />}
          {thread.thread.peer
            ? tr('این گفتگو بسته است: پیامِ بینِ اعضا خاموش شده یا طرفِ مقابل دیگر عضوِ فعال نیست.')
            : tr('این یک اعلانِ یک‌طرفه است و امکان پاسخ ندارد.')}
        </p>
      )}
    </>
  );
}

/** پیش‌نمایشِ یک‌خطیِ پیام برای نوارِ «در پاسخ به» — منشن به @ ِ ساده. */
function snippetFor(body: string): string {
  const plain = body.replace(/<@(\d+|all)>/g, '@').replace(/\s+/g, ' ').trim();
  return plain.length > 140 ? `${plain.slice(0, 140)}…` : plain;
}

/**
 * متنِ قابلِ ویرایش: توکنِ منشن (`<@12>`) به `@نام` برمی‌گردد تا کاربر عددِ خام نبیند.
 * هنگامِ ذخیره `restoreMentions` همان نام‌ها را به توکن برمی‌گرداند؛ سرور دوباره
 * با اعضای گفتگو می‌سنجد و اعلانِ تازه نمی‌فرستد.
 */
function plainForEdit(body: string, names: Record<number, string>): string {
  return body.replace(/<@(\d+)>/g, (_, id: string) => `@${names[Number(id)] ?? ''}`).replace(/<@all>/g, '@همه');
}

/** `@نام` ِ شناخته‌شده ← `<@id>` (بلندترین نام اول، تا «علی» داخلِ «علی‌رضا» را نگیرد). */
function restoreMentions(text: string, names: Record<number, string>): string {
  let out = text.replace(/@همه/g, '<@all>');
  const pairs = Object.entries(names).filter(([, n]) => n).sort((a, b) => b[1].length - a[1].length);
  for (const [id, n] of pairs) out = out.split(`@${n}`).join(`<@${id}>`);
  return out;
}
