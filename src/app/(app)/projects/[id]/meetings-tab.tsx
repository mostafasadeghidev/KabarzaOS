'use client';

import { shortName } from '@/lib/short-name';
import { useMemo, useState, useTransition } from 'react';
import { CalendarDays, MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { MeetingForm, type MeetingView } from '../../meetings/meeting-form';
import { deleteMeetingAction } from '../../meetings/_form/actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { EmptyState } from '@/components/ui/empty-state';
import { StatCard } from '@/components/stat-card';
import { Section } from '@/components/page-shell';
import { Table, TableActionsCell, TableActionsHead, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useConfirm } from '@/components/ui/confirm';
import { useToast } from '@/components/ui/toast';
import { useT, useTimeZone } from '@/i18n/client';
import { formatDateTime } from '@/i18n/datetime';

/** یک جلسه در تبِ پروژه — نام‌ها از سرور ماسک‌شده می‌آیند (R-MEET-08). */
export interface ProjectMeetingRow {
  id: number;
  title: string;
  description: string;
  meetAt: Date | string;
  location: string;
  projectId: number | null;
  officeId: number | null;
  attendees: Array<{ userId: number; name: string }>;
  /** کارفرمای همین پروژه دعوت شده بود. */
  withClient: boolean;
  upcoming: boolean;
  canEdit: boolean;
}

export interface ProjectMeetingsData {
  meetings: ProjectMeetingRow[];
  /** مدیرِ همین پروژه — دکمهٔ «جلسهٔ تازه». */
  canCreate: boolean;
}

/**
 * تبِ «جلسه‌ها» (۳.۲۱.۰) — همهٔ جلسه‌های این پروژه، گذشته و پیشِ‌رو.
 *
 * جلسه همان جلسهٔ صفحهٔ «جلسه‌ها» است، نه چیزِ تازه: ساختن و ویرایش با همان
 * فرم انجام می‌شود و پروژه از پیش انتخاب شده. مدتِ جلسه پرسیده نمی‌شود —
 * فقط چه روزی و با چه کسانی.
 */
export function MeetingsTab({
  projectId,
  projectTitle,
  data,
  isFrozen,
}: {
  projectId: number;
  projectTitle: string;
  data: ProjectMeetingsData;
  isFrozen: boolean;
}) {
  const t = useT();
  const tz = useTimeZone();
  const confirm = useConfirm();
  const { show } = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<MeetingView | null>(null);
  const [pending, startTransition] = useTransition();

  const total = data.meetings.length;
  const withClient = data.meetings.filter((m) => m.withClient).length;
  const upcoming = data.meetings.filter((m) => m.upcoming).length;
  const canCreate = data.canCreate && !isFrozen;
  // ⚠️ پایدار با useMemo: فرمِ جلسه با عوض‌شدنِ `options.projects` ریست می‌شود و هر رندرِ
  // دوباره (مثلاً رفرشِ زنگِ اعلان) وسطِ تایپ فیلدها را پاک می‌کرد.
  const options = useMemo(() => ({ projects: [{ id: projectId, title: projectTitle }], offices: [] }), [projectId, projectTitle]);
  const presetProject = useMemo(() => ({ id: projectId, title: projectTitle }), [projectId, projectTitle]);

  const openNew = () => { setEditing(null); setFormOpen(true); };
  const remove = async (m: ProjectMeetingRow) => {
    if (!(await confirm({ title: t('این جلسه حذف شود؟'), description: m.title, destructive: true }))) return;
    startTransition(async () => {
      const res = await deleteMeetingAction(m.id);
      if (res.error) show(t(res.error), 'error');
      else show(t('جلسهٔ «{name}» حذف شد.', { name: shortName(m.title) }), 'success');
    });
  };

  return (
    <div className="grid gap-6">
      <Section
        title={t('جلسه‌ها')}
        description={t('جلسه‌هایی که برای این پروژه گذاشته شده — با تیم یا با کارفرما.')}
        actions={canCreate && (
          <Button size="sm" onClick={openNew}>
            <Plus />
            {t('جلسهٔ تازه')}
          </Button>
        )}
      >
        {total > 0 && (
          <div className="grid grid-cols-2 gap-4 @xl/main:grid-cols-4">
            <StatCard label={t('همهٔ جلسه‌ها')} value={total} />
            <StatCard label={t('با کارفرما')} value={withClient} />
            <StatCard label={t('تیمی')} value={total - withClient} />
            <StatCard label={t('پیشِ‌رو')} value={upcoming} />
          </div>
        )}

        {total === 0 ? (
          <EmptyState
            icon={<CalendarDays />}
            title={t('هنوز جلسه‌ای برای این پروژه ثبت نشده')}
            description={canCreate
              ? t('با «جلسهٔ تازه» زمان و دعوت‌شدگان را تعیین کنید.')
              : t('جلسه‌هایی که برای این پروژه گذاشته شود اینجا دیده می‌شوند.')}
          />
        ) : (
          <Table stack>
            <TableHeader>
              <TableRow>
                <TableHead>{t('تاریخ و ساعت')}</TableHead>
                <TableHead>{t('موضوع جلسه')}</TableHead>
                <TableHead>{t('حاضران')}</TableHead>
                <TableHead>{t('نوع')}</TableHead>
                {data.meetings.some((m) => m.canEdit) && <TableActionsHead />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.meetings.map((m) => (
                <TableRow key={m.id} className={m.upcoming ? undefined : 'text-muted-foreground'}>
                  <TableCell className="whitespace-nowrap">
                    <span className="num">{formatDateTime(m.meetAt, tz)}</span>
                    {m.upcoming && <Badge variant="success" className="ms-2 text-[10px]">{t('پیشِ‌رو')}</Badge>}
                  </TableCell>
                  <TableCell data-label={t('موضوع جلسه')}>
                    <div className="grid gap-0.5">
                      <bdi className="font-medium text-foreground">{m.title}</bdi>
                      {m.location && (
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <MapPin className="size-3" aria-hidden />
                          <bdi>{m.location}</bdi>
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell data-label={t('حاضران')}>
                    {m.attendees.length === 0 ? '—' : (
                      <span className="text-sm">{m.attendees.map((a) => a.name).join(t('، '))}</span>
                    )}
                  </TableCell>
                  <TableCell data-label={t('نوع')}>
                    <Badge variant={m.withClient ? 'secondary' : 'outline'}>
                      {m.withClient ? t('با کارفرما') : t('تیمی')}
                    </Badge>
                  </TableCell>
                  {data.meetings.some((x) => x.canEdit) && (
                    <TableActionsCell>
                      {m.canEdit && !isFrozen && (
                        <>
                          <IconButton variant="ghost"
                            label={t('ویرایشِ جلسه')}
                            onClick={() => { setEditing(m); setFormOpen(true); }}
                          >
                            <Pencil className="size-3.5" />
                          </IconButton>
                          <IconButton variant="ghost" label={t('حذفِ جلسه')} disabled={pending} onClick={() => remove(m)}>
                            <Trash2 className="size-3.5" />
                          </IconButton>
                        </>
                      )}
                    </TableActionsCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>

      {(canCreate || data.meetings.some((m) => m.canEdit)) && (
        <MeetingForm
          open={formOpen}
          onOpenChange={setFormOpen}
          meeting={editing}
          options={options}
          canCreateGeneral={false}
          presetProject={presetProject}
        />
      )}
    </div>
  );
}
