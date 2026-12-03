import { redirect } from 'next/navigation';
import { currentActor } from '@/server/auth';
import {
  filterOptions, hasTeamAvailability, onlineNow, rowCells, runningTimers, teamMatrix,
} from '@/server/availability/service';
import { getSystemConfig } from '@/server/settings/system-service';
import { weekOrder } from '@/domain/availability/weekly';
import { localNowFor } from '@/server/time/today';
import { addDays } from '@/domain/time/local';
import { formatElapsed } from '@/domain/availability/team';
import { EmptyState } from '@/components/ui/empty-state';
import { AvailabilityBoard } from './availability-board';
import { primeTranslations, t } from '@/i18n/server';
import { leaveTargets, listAbsences } from '@/server/availability/absence-service';
import { AbsencePanel } from '../activity/absence-panel';
import { PageHeader, PageShell, Section } from '@/components/page-shell';
import { pageTitle } from '@/i18n/page-title';
import { listAbsences as listTeamAbsences } from '@/server/activity/service';
import { TeamAbsences } from './team-absences';

export const generateMetadata = pageTitle('حضور و مرخصیِ تیم');

/**
 * «در دسترس بودن اعضا» — پورتِ صفحهٔ مستقلِ `Admin\Availability_Page`.
 *
 * ⚠️ چرا صفحهٔ **جدا** و نه یک تب: در نسخهٔ قبلی هم آیتمِ مستقلِ منو است.
 * تبِ داخلِ «فعالیت» نه لینک‌شدنی بود، نه در جستجوی فرمان می‌آمد، و پشتِ
 * مجوزی قفل بود که مخاطبِ اصلی‌اش — مدیرِ دفتر — اصلاً ندارد.
 *
 * ⚠️ گارد اینجا `hasTeamAvailability` است، نه `members.view`: مدیرِ دفتر
 * مجوزِ بخش ندارد ولی باید تیمِ خودش را ببیند. دامنهٔ افراد را خودِ سرویس
 * محدود می‌کند.
 */
export default async function AvailabilityPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  await primeTranslations();

  const actor = await currentActor();
  if (!actor) redirect('/login');
  if (!(await hasTeamAvailability(actor))) redirect('/');

  const view = (await searchParams).view === 'board' ? 'board' : 'matrix';
  const now = new Date();
  // ⚠️ «امروز» و روزِ هفته در منطقهٔ کاربر، نه UTC ِ سرور (ممیزیِ ۲۰۲۶-۱۲).
  const local = await localNowFor(actor, now);
  const today = local.date;

  const monthAgo = addDays(today, -30);
  const [rows, timers, online, options, system, teamAbsences] = await Promise.all([
    teamMatrix(actor, now),
    runningTimers(actor, now),
    onlineNow(actor),
    filterOptions(actor),
    getSystemConfig(),
    // مرخصی‌های تیم (۳۰ روزِ اخیر) — از «فعالیت ← مرخصی‌ها» به اینجا آمد (۲.۲.۰).
    // ⚠️ `members.view` می‌خواهد؛ مدیرِ دفترِ بی‌این مجوز جدولش را نمی‌بیند.
    listTeamAbsences(actor, { from: monthAgo, to: today }).catch(() => null),
  ]);

  const order = weekOrder(system.weekStart);
  const todayIdx = local.weekday;
  // پورتِ فرمِ «ثبت مرخصی برای عضو» ِ صفحهٔ دسترس‌پذیری — فقط برای کسی که بیش از خودش را مدیریت می‌کند.
  const [targets, mine] = await Promise.all([
    leaveTargets(actor),
    listAbsences(actor, actor.id, { upcomingOnly: true, today }).catch(() => []),
  ]);

  return (
    <PageShell>
      <PageHeader
        title={t("حضور و مرخصیِ تیم")}
        description={(
          <>{t("هر عضو روزهای کاری و مرخصی‌اش را خودش در «برنامهٔ من» ثبت می‌کند؛ این صفحه نمای کلِ تیم است.")}</>
        )}
      />

      {rows.length === 0 ? (
        <EmptyState title={t("عضوی ثبت نشده.")} />
      ) : (
        <AvailabilityBoard
          view={view}
          order={order}
          todayIdx={todayIdx}
          /**
           * ⚠️ خانه‌ها روی **سرور** ساخته می‌شوند: قاعدهٔ «مرخصی فقط خانهٔ
           * امروز را می‌گیرد» یک تصمیم است، نه شکل — و تصمیم نباید در
           * کلاینت تکرار شود.
           */
          rows={rows.map((r) => ({ ...r, cells: rowCells(r, order, todayIdx) }))}
          summary={{
            total: rows.length,
            withSchedule: rows.filter((r) => r.hasSchedule).length,
            availableNow: rows.filter((r) => r.availableNow).length,
          }}
          away={rows
            .filter((r) => r.onLeave)
            .map((r) => ({ id: r.id, name: r.name, until: r.leaveUntil ?? '' }))}
          running={timers.map((x) => ({ ...x, duration: formatElapsed(x.minutes) }))}
          none={rows.filter((r) => !r.hasSchedule).map((r) => ({ id: r.id, name: r.name }))}
          online={online.map((o) => ({ ...o, seen: o.seen.toISOString() }))}
          offices={options.offices}
          roles={options.roles}
        />
      )}
      {/*
        ⚠️ برنامهٔ هفتگیِ خودِ مدیر دیگر اینجا نیست (۲.۲.۰): در دو جا بود و
        گیج می‌کرد. جای یکتایش «برنامهٔ من» است که در منوی همه هست.
      */}
      {teamAbsences && <TeamAbsences rows={teamAbsences} />}

      {targets.length > 1 && (
        <Section title={t("ثبت مرخصی برای عضو")}>
          <AbsencePanel data={{ mine, targets, meId: actor.id, today }} />
        </Section>
      )}
    </PageShell>
  );
}
