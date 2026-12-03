import { todayFor } from '@/server/time/today';
import { redirect } from 'next/navigation';
import { UserAvatar } from '@/components/user-avatar';
import Link from 'next/link';
import { currentActor } from '@/server/auth';
import { teamMember, teamMemberProjects } from '@/server/team/service';
import { ForbiddenError } from '@/domain/access/guard';
import { hoursLabel } from '@/domain/timelogs/timer';
import { RANGE_LABELS, type RangeKey } from '@/domain/access/office-scope';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableNumericCell, TableRow,
} from '@/components/ui/table';
import { TeamMatrix } from '../../projects/[id]/manage-tab';
import { AbsencePanel } from '../../activity/absence-panel';
import { primeTranslations, t } from '@/i18n/server';
import { PageHeader, PageShell, Section } from '@/components/page-shell';
import { StatCard } from '@/components/stat-card';
import { Progress } from '@/components/ui/progress';
import { Thumb } from '@/components/thumb';
import { ProjectBoard } from '../project-board';
import { OpenTaskList } from './open-task-list';
import { pageTitle } from '@/i18n/page-title';
import { listPeople } from '@/server/people/service';
import { getSystemConfig } from '@/server/settings/system-service';
import { canViewSection } from '@/domain/access/permissions';
import { canSeeScope } from '@/domain/access/guard';
import { TeamMemberActions } from './member-actions';
import { RangeFilter } from '../members-panel';

export const generateMetadata = pageTitle('تیمِ من');

/**
 * پروفایلِ کاریِ یک عضو برای مدیرِ دفتر — پورتِ `view_team_member`: آمار،
 * پروژه‌های در حال اجرا، کارکرد به تفکیکِ پروژه، در دسترس بودن، مرخصی.
 * ⚠️ گاردِ دامنه در سرویس است — شناسهٔ خارج از دامنه ۴۰۳ می‌گیرد، نه صفحهٔ خالی.
 */
export default async function TeamMemberPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ range?: string; from?: string; to?: string; show?: string }>;
}) {
  /**
   * ⚠️ هر صفحه **خودش** ترجمه را آماده می‌کند و به چیدمان تکیه نمی‌کند:
   * در ناوبریِ سمتِ کلاینت، Next فقط بخشِ صفحه را دوباره رندر می‌کند و
   * چیدمان را از درختِ کش‌شده برمی‌دارد — پس `primeTranslations()` ِ
   * چیدمان اجرا نمی‌شود و `t()` رشتهٔ فارسیِ مبدأ را برمی‌گرداند.
   * `cache()` تضمین می‌کند در هر درخواست فقط یک بار اجرا شود.
   */
  await primeTranslations();

  const actor = await currentActor();
  if (!actor) redirect('/login');
  // ⚠️ «امروز» ِ بیننده (منطقهٔ خودش)، نه UTC ِ سرور (ممیزیِ ۲۰۲۶-۱۲).
  const todayLocal = await todayFor(actor);

  const userId = Number((await params).id);
  const query = await searchParams;

  /**
   * دریل‌داون‌های کارت‌های آمار — پورتِ `show=tasks` / `show=projects`.
   * تسک‌ها همان بردِ کاملِ تیم است با فیلترِ همین نفر (نه فهرستِ جدا)؛
   * پروژه‌ها بردِ پروژه در حالتِ «عضو».
   */
  if (query.show === 'tasks') redirect(`/team?tab=tasks&tassignee=m:${userId}`);
  if (query.show === 'projects') {
    try {
      const drill = await teamMemberProjects(actor, userId);
      const name = drill.person?.name ?? `#${userId}`;
      return (
        <PageShell>
          <PageHeader
            back={{ href: `/team/${userId}`, label: name }}
            media={<UserAvatar userId={userId} name={name} size="lg" />}
            title={t('پروژه‌های {name}', { name })}
          />
          <ProjectBoard mode="member" projects={drill.projects} empty={t('پروژه‌ای ندارد.')} />
        </PageShell>
      );
    } catch (error) {
      if (!(error instanceof ForbiddenError)) throw error;
      // ادامه: همان پیغامِ «دسترسی ندارید» ِ پایین.
    }
  }

  let data;
  try {
    data = await teamMember(actor, userId, query);
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return (
        <PageShell>
          <PageHeader back={{ href: '/team', label: t("تیمِ من") }} title={t("تیمِ من")} />
          <EmptyState title={t("دسترسی ندارید")} description={t("این عضو در دامنهٔ مدیریتِ شما نیست.")} />
        </PageShell>
      );
    }
    throw error;
  }

  /**
   * «ویرایشِ عضو» و «دسترسی‌های بیرونی» — همان داده و گاردِ صفحهٔ «اعضا».
   * ⚠️ مدیرِ دفتری که `members.view` ندارد هیچ‌کدام را نمی‌بیند؛ دکمه‌ای که
   * به «دسترسی ندارید» برسد بدتر از نبودنش است.
   */
  let actions = null;
  if (canViewSection(actor, 'members')) {
    const people = await listPeople(actor, 'member');
    const person = people.people.find((p) => p.id === userId);
    if (person) {
      actions = (
        <TeamMemberActions
          person={person}
          canManage={people.canManage}
          options={{
            roleTags: people.roleTags,
            offices: people.offices,
            candidates: people.candidates,
            canGrantPrivate: canSeeScope(actor, 'private'),
          }}
          section={{
            role: 'member',
            title: 'اعضای تیم',
            addLabel: 'افزودن عضو',
            editLabel: 'ویرایش عضو',
            supportsTags: true,
            supportsOffices: true,
            supportsOffboarding: true,
            onboarding: (await getSystemConfig()).onboardingEnabled,
          }}
        />
      );
    }
  }

  const today = todayLocal;
  const range = (data.period.range ?? 'week') as RangeKey;
  const period = { range, from: data.period.from ?? '', to: data.period.to ?? '' };
  const stats = [
    // پورتِ افزونه: کارتِ «پروژه‌ها» به همهٔ پروژه‌های این نفر (هر وضعیتی) می‌رود.
    { label: 'پروژه‌ها', value: String(data.stats.projects), href: `/team/${userId}?show=projects` },
    { label: 'در حال اجرا', value: String(data.stats.openProjects), href: null },
    { label: 'مجموع ساعت کاری', value: hoursLabel(data.stats.minutes), href: null },
    // پورتِ افزونه: کارتِ «تسک باز» به بردِ تسک‌های همین نفر می‌رود.
    { label: 'تسک باز', value: String(data.stats.openTasks), href: `/team?tab=tasks&tassignee=m:${userId}` },
  ];

  return (
    <PageShell>
      <PageHeader
        // «برگشت» همان بازه را به فهرست برمی‌گرداند.
        back={{ href: `/team?${new URLSearchParams({ tab: 'members', range, ...(range === 'custom' ? { from: period.from, to: period.to } : {}) })}`, label: t("تیمِ من") }}
        title={data.person?.name ?? `#${userId}`}
        actions={actions}
        media={data.person && (
          <Thumb id={data.person.id} title={data.person.name} fileId={data.person.avatarFileId} person size={56} />
        )}
        description={(
          <>
            {data.person?.roleNames.length ? data.person.roleNames.join(t('، ')) : t('عضو')}
            {' · '}
            {range === 'custom' && period.from && period.to
              ? <span className="num">{period.from} – {period.to}</span>
              : t(RANGE_LABELS[range])}
            {' · '}{t('مجموع')}{' '}
            <span className="num">{hoursLabel(data.stats.minutes)}</span>
          </>
        )}
      />

      {/* بازهٔ ساعت‌ها — همان انتخابگرِ «تیمِ من»؛ کارتِ «مجموع ساعت کاری»، ستونِ ساعتِ پروژه‌ها و جدولِ کارکرد تابعِ آن‌اند. */}
      <div data-tour="team-member-range">
        <RangeFilter range={range} from={period.from} to={period.to} base={`/team/${userId}`} />
      </div>

      {/* پورتِ کارت‌های آمار. */}
      <div className="grid gap-4 @md/main:grid-cols-2 @xl/main:grid-cols-4" data-tour="team-member-stats">
        {stats.map((c) => (
          <StatCard key={c.label} label={t(c.label)} value={c.value} href={c.href} />
        ))}
      </div>

      {/* پروژه‌های در حال اجرا: نقش، پیشرفت، ساعتِ خودش، تسکِ باز. */}
      <Section title={t("پروژه‌های در حال اجرا")}>
        {data.openProjects.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("پروژهٔ بازی ندارد.")}</p>
        ) : (
          <Table data-tour="team-member-projects">
            <TableHeader>
              <TableRow>
                <TableHead>{t("پروژه")}</TableHead>
                <TableHead>{t("نقش")}</TableHead>
                <TableHead>{t("درصد پیشرفت")}</TableHead>
                <TableHead numeric>{t("ساعت کاری")}</TableHead>
                <TableHead numeric>{t("تسک باز")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.openProjects.map((p) => (
                <TableRow key={p.id}>
                  <TableCell><Link href={`/projects/${p.id}`} className="hover:underline">{p.title}</Link></TableCell>
                  <TableCell>{p.roles.length > 0 ? p.roles.join(t('، ')) : '—'}</TableCell>
                  <TableCell>
                    <span className="flex items-center gap-2">
                      <Progress value={p.progress} className="w-24" aria-label={t("درصد پیشرفت")} />
                      <span className="num text-xs">{p.progress}%</span>
                    </span>
                  </TableCell>
                  <TableNumericCell>{hoursLabel(p.minutes)}</TableNumericCell>
                  <TableNumericCell>{p.openTasks}</TableNumericCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>

      <Section title={t("کارکرد به تفکیک پروژه")}>
        {data.hours.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("در این بازه ساعتی ثبت نشده.")}</p>
        ) : (
          <Table data-tour="team-member-hours">
            <TableHeader>
              <TableRow>
                <TableHead>{t("پروژه")}</TableHead>
                <TableHead numeric>{t("ساعت کاری")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.hours.map((l) => (
                <TableRow key={l.projectId ?? 'general'}>
                  <TableCell>
                    {l.projectId ? <Link href={`/projects/${l.projectId}`} className="hover:underline">{l.projectTitle}</Link> : t('کارِ عمومی')}
                  </TableCell>
                  <TableNumericCell>{hoursLabel(l.minutes)}</TableNumericCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell className="font-semibold">{t("مجموع")}</TableCell>
                <TableNumericCell className="font-semibold">{hoursLabel(data.stats.minutes)}</TableNumericCell>
              </TableRow>
            </TableBody>
          </Table>
        )}
      </Section>

      {data.matrix.length > 0 && (
        <Section title={t("در دسترس بودن")}>
          <TeamMatrix rows={data.matrix} dayLabels={data.dayLabels} />
        </Section>
      )}

      {/* پورتِ کارتِ مرخصی: مدیرِ دفتر برای این عضو مرخصی ثبت/حذف می‌کند. */}
      {data.canLeave && data.person && (
        <Section
          title={t("مرخصی / غیبت")}
          description={t("برای این عضو مرخصی ثبت کنید؛ به او اطلاع داده می‌شود و در بُردِ تیم دیده می‌شود.")}
        >
          <AbsencePanel
            data={{
              mine: data.absences,
              targets: [{ id: data.person.id, name: data.person.name }],
              meId: data.person.id,
              today,
              listTitle: 'مرخصی‌های عضو',
            }}
          />
        </Section>
      )}

      <Section title={t("تسک‌های بازِ این عضو")}>
        <OpenTaskList tasks={data.openTasks} />
      </Section>
    </PageShell>
  );
}
