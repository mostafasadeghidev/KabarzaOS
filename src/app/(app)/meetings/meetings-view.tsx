'use client';

import { shortName } from '@/lib/short-name';
import { UserAvatarStack, UserName } from '@/components/user-avatar';
import Link from 'next/link';
import { useActionState, useEffect, useState, useTransition } from 'react';
import { useFormStatus } from 'react-dom';
import { CalendarDays, MapPin, Plus, Trash2, Users } from 'lucide-react';
import {
  deleteMeetingAction, deleteReminderAction, saveReminderAction, type SimpleState,
} from './_form/actions';
import { MeetingForm, type MeetingFormOptions, type MeetingView } from './meeting-form';
import { LEAD_OPTIONS, leadLabel } from '@/domain/meetings/reminders';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { HeaderAction } from '@/components/header-actions';
import { Spinner } from '@/components/ui/spinner';
import { IconButton } from '@/components/ui/icon-button';
import { Card, CardContent } from '@/components/ui/card';
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from '@/components/ui/item';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Field, FieldLabel } from '@/components/ui/field';
import { EmptyState } from '@/components/ui/empty-state';
import { useToast } from '@/components/ui/toast';
import { useT, useTimeZone } from '@/i18n/client';
import { formatDateTime } from '@/i18n/datetime';
import { useConfirm } from '@/components/ui/confirm';
import { CalendarMenu } from './calendar-menu';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Checkbox } from '@/components/ui/checkbox';
import { DateTimePicker } from '@/components/ui/date-picker';

export interface MeetingRow extends MeetingView {
  projectTitle: string | null;
  /** زمانِ ثبتِ جلسه — در جزئیات (dash-2 #65). */
  createdAt?: Date | string;
  officeName: string | null;
  meetingScope: 'project' | 'general';
  /** سازنده، مدیرِ پروژه‌اش، یا مدیرِ سراسری — از سرور. */
  canEdit: boolean;
}

export interface ReminderRow {
  id: number;
  remindAt: Date | string;
  body: string;
  leadMinutes: number[] | null;
  isSent: boolean;
}

/** تاریخ و ساعتِ خوانا — همیشه چپ‌به‌راست تا در متنِ فارسی نشکند. */
/** تاریخ/ساعت به وقتِ بیننده — نه UTC ِ خام (`useDateTime`). */
function when(value: Date | string | null | undefined, tz: string): string {
  return formatDateTime(value, tz);
}

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <Button type="submit" size="sm" disabled={pending}>{pending ? <Spinner /> : label}</Button>;
}

/**
 * صفحهٔ جلسات — دو تبِ نسخهٔ قبلی: «جلسات» و «یادآورهای من».
 * ⚠️ یادآور شخصی است: مجوزِ بخش نمی‌خواهد و هر کس فقط مالِ خودش را می‌بیند.
 */
export function MeetingsView({
  meetings,
  reminders,
  options,
  canManage,
  canCreateGeneral,
  initialTab = 'meetings',
  openMeetingId = null,
}: {
  meetings: MeetingRow[];
  reminders: ReminderRow[];
  options: MeetingFormOptions;
  /** می‌تواند جلسه‌ای بسازد (سراسری، مدیرِ پروژه یا مدیرِ دفتر). */
  canManage: boolean;
  /** جلسهٔ عمومی (بدونِ پروژه) — فقط مالک/مدیرِ بخش و مدیرِ دفتر. */
  canCreateGeneral: boolean;
  initialTab?: 'meetings' | 'reminders';
  /** جلسه‌ای که باید با بازشدنِ صفحه باز شود (از اعلان). */
  openMeetingId?: number | null;
}) {
  const tr = useT();
  const tz = useTimeZone();
  const { show } = useToast();
  const t = useT();
  const confirm = useConfirm();
  const [tab, setTab] = useState<'meetings' | 'reminders'>(initialTab);
  /**
   * «اکنون» فقط پس از سوارشدن — برای نشانِ «در حال ارسال…» (یادآورِ سررسیده‌ای
   * که زمان‌بند هنوز نفرستاده). ⚠️ روی سرور ساخته نمی‌شود تا هیدریشن نپرد.
   */
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); }, []);
  const [editing, setEditing] = useState<MeetingView | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  /** جلسه‌ای که جزئیاتش باز است. */
  const [detail, setDetail] = useState<MeetingRow | null>(null);

  /**
   * ⚠️ اعلانِ جلسه مستقیم به **همان** جلسه می‌رسد (`?meeting=`): با بازشدنِ
   * صفحه مودالِ جزئیاتش باز می‌شود. اگر جلسه گذشته یا حذف شده باشد، فهرست
   * عادی می‌ماند — نه خطا.
   */
  useEffect(() => {
    if (openMeetingId === null) return;
    const target = meetings.find((m) => m.id === openMeetingId);
    if (target) setDetail(target);
  }, [openMeetingId, meetings]);
  const [pending, startTransition] = useTransition();
  const [reminderState, reminderAction] = useActionState<SimpleState, FormData>(saveReminderAction, {});
  // ⚠️ ثبتِ یادآور پیش از این فقط خطا را نشان می‌داد (۲.۲۵.۰).
  useEffect(() => {
    if (reminderState.ok) show(tr('یادآور ثبت شد.'), 'success');
  }, [reminderState, show, tr]);

  /** `done` ِ **ترجمه‌شده** با نامِ مورد (۳.۲۵.۰) — نه «حذف شد» ِ کلی. */
  const run = (fn: () => Promise<SimpleState>, done: string) =>
    startTransition(async () => {
      const result = await fn();
      if (result.error) show(tr(result.error), 'error');
      else show(done, 'success');
    });

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* ⚠️ تبِ سطحِ صفحه (جلسات / یادآورها)، پس خطی — مثلِ صفحه‌های دیگر. */}
        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
          <div className="overflow-x-auto pb-1.5">
            <TabsList variant="line" className="w-max" data-tour="meetings-tabs">
              {(['meetings', 'reminders'] as const).map((key) => (
                <TabsTrigger key={key} value={key} className="flex-none" data-tour={`meetings-tab-${key}`}>
                  {key === 'meetings' ? tr('جلسات') : tr('یادآورهای من')}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>

        {/* دکمهٔ اصلیِ صفحه در نوارِ بالا (۲.۳۸.۰). */}
        {tab === 'meetings' && canManage && (
          <HeaderAction>
            <Button size="sm" data-tour="meetings-new" onClick={() => { setEditing(null); setFormOpen(true); }}>
              <Plus className="size-4" />
              {tr("جلسهٔ جدید")}
            </Button>
          </HeaderAction>
        )}
      </div>


      {tab === 'meetings' ? (
        meetings.length === 0 ? (
          <EmptyState title={t("جلسه‌ای پیشِ‌رو ندارید.")} />
        ) : (
          <div className="grid gap-3 @3xl/main:grid-cols-2" data-tour="meetings-list">
            {meetings.map((m) => (
              /**
               * ⚠️ کلِ کارت جزئیات را باز می‌کند: توضیحاتِ جلسه روی کارت جا
               * نمی‌شد (و اصلاً چاپ نمی‌شد)، و فهرستِ دعوت‌شدگان در یک خطِ
               * درهم می‌رفت. کارت خلاصه است، مودال کاملِ ماجرا. کلیک روی
               * دکمه‌های داخلِ کارت بالا نمی‌آید (`data-stop`).
               */
              <Card
                key={m.id}
                data-tour="meetings-card"
                onClick={() => setDetail(m)}
                className="cursor-pointer gap-2 py-4 transition-colors hover:border-primary/40 hover:bg-muted/30"
              >
                <CardContent className="grid gap-2 px-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{m.title}</p>
                      <p className="num mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                        <CalendarDays className="size-3" />
                        {when(m.meetAt, tz)}
                      </p>
                    </div>
                    <Badge variant={m.meetingScope === 'project' ? 'secondary' : 'outline'}>
                      {m.meetingScope === 'project' ? (m.projectTitle ?? tr('پروژه')) : (m.officeName ?? tr('عمومی'))}
                    </Badge>
                  </div>

                  {m.location && (
                    <p className="flex items-center gap-1 text-xs text-muted-foreground">
                      <MapPin className="size-3" />
                      {m.location}
                    </p>
                  )}

                  {m.attendees.length > 0 && (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <UserAvatarStack people={m.attendees.map((a) => ({ userId: a.userId, name: a.name }))} max={5} size="sm" />
                      <span className="truncate">{m.attendees.map((a) => a.name).join(tr('، '))}</span>
                    </div>
                  )}

                  <div className="flex justify-end gap-1" data-stop onClick={(e) => e.stopPropagation()}>
                    {/*
                      ⚠️ «افزودن به تقویم» برای **همه** است، نه فقط مدیر —
                      دعوت‌شده باید بتواند جلسه را در تقویمِ خودش بگذارد.
                      گاردِ واقعی در مسیرِ سرور است (R-ARCH-01).
                    */}
                    <CalendarMenu
                      meetingId={m.id}
                      title={m.title}
                      description={m.description ?? ''}
                      location={m.location ?? ''}
                      meetAt={m.meetAt}
                    />
                  </div>

                  {m.canEdit && (
                    <div className="flex justify-end gap-1" data-stop onClick={(e) => e.stopPropagation()}>
                      <Button
                        size="sm"
                        variant="outline"
                        data-tour="meetings-edit"
                        onClick={() => { setEditing(m); setFormOpen(true); }}
                      >
                        {tr("ویرایش")}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        disabled={pending}
                        onClick={async () => {
                          if (await confirm({ title: tr('این جلسه حذف شود؟') })) run(() => deleteMeetingAction(m.id), tr('جلسهٔ «{name}» حذف شد.', { name: shortName(m.title) }));
                        }}
                      >
                        <Trash2 className="size-3.5" />
                        {tr("حذف")}
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )
      ) : (
        <div className="grid max-w-3xl gap-4">
          <form action={reminderAction} data-tour="meetings-reminder-form" className="grid gap-3 rounded-xl border bg-card p-3">
            <p className="text-xs text-muted-foreground">
              {tr("یک یادداشت برای زمانی در آینده تنظیم کنید؛ سرِ موعد به شما یادآوری می‌شود.")}
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="r-at">{t("تاریخ و ساعت")}</FieldLabel>
                <DateTimePicker id="r-at" name="remindAt" required />
              </Field>
              <Field>
                <FieldLabel htmlFor="r-body">{t("متن یادآور")}</FieldLabel>
                <Input id="r-body" name="body" placeholder={t("مثلاً: تماس با کارفرما")} required />
              </Field>
            </div>

            <fieldset className="grid gap-1.5" data-tour="meetings-reminder-leads">
              <legend className="text-sm">{t("چه زمانی یادآوری شود؟ (می‌توانید چند مورد را انتخاب کنید)")}</legend>
              <div className="flex flex-wrap gap-3">
                {LEAD_OPTIONS.map((o) => (
                  <label key={o.minutes} className="flex items-center gap-1.5 text-sm">
                    <Checkbox
                      name="leads"
                      value={String(o.minutes)}
                      defaultChecked={o.minutes === 0}
                    />
                    {tr(o.label)}
                  </label>
                ))}
              </div>
            </fieldset>

            {reminderState.error && (
              <p className="text-xs text-destructive">{tr(reminderState.error)}</p>
            )}
            <div>
              <SubmitButton label={t("ثبت یادآور")} />
            </div>
          </form>

          {/* پورتِ یادداشتِ زیرِ فهرستِ افزونه — کاربر نباید از ناپدیدشدنِ یادآورِ کهنه غافلگیر شود. */}
          <p className="text-xs text-muted-foreground">{t("یادآورها یک هفته پس از موعدشان به‌صورت خودکار پاک می‌شوند.")}</p>
          {reminders.length === 0 ? (
            <EmptyState title={t("یادآوری ندارید.")} />
          ) : (
            <ul className="grid gap-2" data-tour="meetings-reminder-list">
              {/* ردیفِ Item ِ shadcn — سطحِ سفید روی زمینه؛ متن، زمان، و دکمه‌ها در جایگاهِ خودشان. */}
              {reminders.map((r) => (
                <Item key={r.id} asChild variant="outline" size="sm" className="gap-3 p-3">
                  <li>
                    <ItemContent className="gap-0.5">
                      <ItemTitle className="font-normal">{r.body}</ItemTitle>
                      <ItemDescription className="num text-xs">{when(r.remindAt, tz)}</ItemDescription>
                    </ItemContent>
                    <ItemActions>
                      <span className="text-xs text-muted-foreground">
                        {(r.leadMinutes ?? [0]).map((m) => leadLabel(m, tr)).join(tr('، '))}
                      </span>
                      <Badge variant={r.isSent ? 'success' : 'secondary'}>
                        {r.isSent
                          ? tr('ارسال‌شده')
                          : now !== null && new Date(r.remindAt).getTime() <= now
                            ? tr('در حال ارسال…')
                            : tr('در انتظار')}
                      </Badge>
                      <IconButton
                        variant="ghost"
                        className="size-7 text-muted-foreground hover:text-destructive"
                        label={t("حذفِ یادآور")}
                        disabled={pending}
                        onClick={async () => {
                          if (await confirm({ title: t('این یادآور حذف شود؟') })) run(() => deleteReminderAction(r.id), tr('یادآورِ «{name}» حذف شد.', { name: shortName(r.body) }));
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </IconButton>
                    </ItemActions>
                  </li>
                </Item>
              ))}
            </ul>
          )}
        </div>
      )}

      {canManage && (
        <MeetingForm
          open={formOpen}
          onOpenChange={setFormOpen}
          meeting={editing}
          options={options}
        canCreateGeneral={canCreateGeneral}
        />
      )}

      {/* جزئیاتِ جلسه — خط به خط، نه فشرده در یک کارت. */}
      <Dialog open={detail !== null} onOpenChange={(open) => { if (!open) setDetail(null); }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg" data-tour="meetings-detail">
          <DialogHeader>
            <DialogTitle>{detail?.title ?? ''}</DialogTitle>
            <DialogDescription>
              {/* نامِ پروژه پیوند است، نه متنِ خام (dash-2 #65). */}
              {detail?.meetingScope === 'project' && detail.projectId ? (
                <Link href={`/projects/${detail.projectId}`} className="hover:text-foreground hover:underline">
                  {tr('جلسهٔ پروژه: {name}', { name: detail.projectTitle ?? tr('بدونِ نام') })}
                </Link>
              ) : detail?.meetingScope === 'project'
                ? tr('جلسهٔ پروژه: {name}', { name: detail?.projectTitle ?? tr('بدونِ نام') })
                : tr('جلسهٔ عمومی: {name}', { name: detail?.officeName ?? tr('همهٔ دفاتر') })}
            </DialogDescription>
          </DialogHeader>

          {detail && (
            <dl className="grid gap-3 text-sm">
              <div className="grid gap-1">
                <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <CalendarDays className="size-3.5" />
                  {t('تاریخ و ساعت')}
                </dt>
                <dd className="num">{when(detail.meetAt, tz)}</dd>
                {detail.createdAt && (
                  <dd className="text-xs text-muted-foreground">
                    {tr('ثبت‌شده در {date}', { date: when(detail.createdAt, tz) })}
                  </dd>
                )}
              </div>

              <div className="grid gap-1" data-tour="meetings-detail-location">
                <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <MapPin className="size-3.5" />
                  {t('مکان')}
                </dt>
                {/* لینکِ جلسهٔ آنلاین قابلِ کلیک باشد، نه متنِ خام. */}
                <dd className="break-all">
                  {detail.location
                    ? (/^https?:\/\//.test(detail.location)
                      ? (
                        <a
                          href={detail.location}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary hover:underline"
                        >
                          {detail.location}
                        </a>
                      )
                      : detail.location)
                    : <span className="text-muted-foreground">—</span>}
                </dd>
              </div>

              <div className="grid gap-1">
                <dt className="text-xs text-muted-foreground">{t('توضیحات')}</dt>
                <dd className="whitespace-pre-wrap">
                  {detail.description
                    ? detail.description
                    : <span className="text-muted-foreground">{t('توضیحی ثبت نشده.')}</span>}
                </dd>
              </div>

              <div className="grid gap-1" data-tour="meetings-detail-attendees">
                <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Users className="size-3.5" />
                  {tr('دعوت‌شدگان ({n})', { n: detail.attendees.length })}
                </dt>
                <dd>
                  {detail.attendees.length === 0 ? (
                    <span className="text-muted-foreground">{t('کسی دعوت نشده.')}</span>
                  ) : (
                    <ul className="grid gap-1">
                      {detail.attendees.map((a) => (
                        <li key={a.userId} className="rounded-md bg-muted/50 px-2 py-1 text-xs"><UserName userId={a.userId} name={a.name} /></li>
                      ))}
                    </ul>
                  )}
                </dd>
              </div>
            </dl>
          )}

          <DialogFooter>
            {detail && (
              <CalendarMenu
                meetingId={detail.id}
                title={detail.title}
                description={detail.description ?? ''}
                location={detail.location ?? ''}
                meetAt={detail.meetAt}
              />
            )}
            <Button type="button" variant="outline" onClick={() => setDetail(null)}>{t('بستن')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
