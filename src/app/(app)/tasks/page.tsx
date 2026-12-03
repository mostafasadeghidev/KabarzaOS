import { todayFor } from '@/server/time/today';
import { redirect } from 'next/navigation';
import { currentActor } from '@/server/auth';
import { myTasks, taskableProjects } from '@/server/projects/service';
import { EmptyState } from '@/components/ui/empty-state';
import { primeTranslations, t } from '@/i18n/server';
import { TaskTable } from './task-table';
import { TasksTabs } from './tasks-tabs';
import { PageHeader, PageShell, Panel } from '@/components/page-shell';
import { pageTitle } from '@/i18n/page-title';

export const generateMetadata = pageTitle('تسک‌ها');

/**
 * «تسک‌های شما» — پورتِ `view_tasks()` ِ داشبوردِ نسخهٔ قبلی.
 *
 * عضو: «جاری» و «در انتظارِ بررسی» — با قاعدهٔ دیدِ افزونه (تسکِ نقشیِ
 * ادعانشده هم می‌آید تا بشود برداشتش). کارفرما: تسک‌هایی که منتظرِ بررسیِ
 * اویند روی پروژه‌هایش.
 *
 * ⚠️ گاردِ خاصی ندارد چون دادهٔ **خودِ کاربر** است — کوئری فقط دیدنی‌های او
 * را می‌آورد (و دامنهٔ خصوصی هم در همان‌جا فیلتر می‌شود).
 */
export default async function MyTasksPage() {
  /**
   * ⚠️ هر صفحه **خودش** ترجمه را آماده می‌کند و به چیدمان تکیه نمی‌کند:
   * در ناوبریِ سمتِ کلاینت، Next فقط بخشِ صفحه را دوباره رندر می‌کند و
   * چیدمان را از درختِ کش‌شده برمی‌دارد.
   */
  await primeTranslations();

  const actor = await currentActor();
  if (!actor) redirect('/login');
  // ⚠️ «امروز» ِ بیننده (منطقهٔ خودش)، نه UTC ِ سرور (ممیزیِ ۲۰۲۶-۱۲).
  const todayLocal = await todayFor(actor);

  const inbox = await myTasks(actor);

  if (inbox.kind === 'client') {
    /**
     * ⚠️ کارفرما دو دسته دارد و هر دو کارِ **اوست**: آنچه به خودش سپرده شده
     * (تأیید، فرستادنِ محتوا، امضا) و آنچه تیم برای بررسیِ او فرستاده.
     * پیش از این فقط دستهٔ دوم را می‌دید.
     */
    const total = inbox.active.length + inbox.review.length;
    return (
      // ⚠️ تمام‌عرض، مثلِ هر صفحهٔ جدولی (قاعدهٔ دوسطحیِ `PageShell`).
      <PageShell>
        <PageHeader
          title={t("تسک‌های شما")}
          description={(
            <>
              {t('{n} تسکِ سپرده‌شده به شما', { n: inbox.active.length })}
              {inbox.review.length > 0 && <> · {t('{n} در انتظارِ بررسیِ شما', { n: inbox.review.length })}</>}
            </>
          )}
        />

        {total === 0 ? (
          <EmptyState
            title={t("تسکی برای شما نیست")}
            description={t("وقتی کاری به شما سپرده شود یا تیم چیزی را برای بررسی بفرستد، اینجا می‌آید.")}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {inbox.active.length > 0 && (
              <div data-tour="tasks-client-assigned"><Panel title={t("سپرده‌شده به شما")}><TaskTable rows={inbox.active} empty="" showAssignee={false} /></Panel></div>
            )}
            {inbox.review.length > 0 && (
              <div data-tour="tasks-client-review"><Panel title={t("در انتظارِ بررسی")}><TaskTable rows={inbox.review} empty="" showAssignee={false} /></Panel></div>
            )}
          </div>
        )}
      </PageShell>
    );
  }

  const { active, waiting, review } = inbox;
  // پروژه‌هایی که همین کاربر می‌تواند رویشان تسک بزند — تبِ «افزودنِ سریع».
  const projects = await taskableProjects(actor);

  const inboxPanel = (
    <>
      {active.length === 0 && waiting.length === 0 && review.length === 0 ? (
        <EmptyState
          title={t("تسکی به شما سپرده نشده")}
          description={t("تسک‌هایی که به شما یا نقشتان سپرده شوند اینجا می‌آیند.")}
        />
      ) : (
        /**
         * ⚠️ یک ستون، نه دو: جدولِ تسک شش ستون دارد (تسک، اولویت، وضعیت،
         * پروژه، ددلاین، کنش) و در نیمهٔ صفحه اسکرولِ افقی می‌خورد. کارت‌ها
         * زیرِ هم و تمام‌عرض‌اند تا هر ستون جای خودش را داشته باشد.
         */
        <div className="grid grid-cols-1 gap-4">
          {/* data-tour: راهنمای «تسک‌ها» به این بخش‌ها اشاره می‌کند. */}
          <div data-tour="tasks-inbox-current">
            <Panel title={t("تسک‌های جاری شما")}>
              <TaskTable rows={active} empty={t("تسکِ جاری ندارید.")} filterable />
            </Panel>
          </div>
          <div data-tour="tasks-inbox-waiting">
            <Panel title={t("در انتظارِ بررسی")}>
              <TaskTable rows={waiting} empty={t("موردی در انتظارِ بررسی نیست.")} />
            </Panel>
          </div>
          {/*
            ⚠️ فقط برای مدیر پر می‌شود (سرور تصمیم می‌گیرد): کارهایی که تیم
            روی پروژه‌های تحتِ مدیریتِ او برای بررسی فرستاده. تا امروز تنها
            راهِ دیدنشان بازکردنِ تک‌تکِ پروژه‌ها بود.
          */}
          {review.length > 0 && (
            <div data-tour="tasks-review-panel">
              <Panel title={t("فرستاده‌شده برای بررسیِ شما")}>
                <TaskTable rows={review} empty="" />
              </Panel>
            </div>
          )}
        </div>
      )}
    </>
  );

  return (
    <PageShell>
      <PageHeader
        title={t("تسک‌ها")}
        description={(
          <>
            {t('{n} تسکِ جاری', { n: active.length })}
            {waiting.length > 0 && <> · {t('{n} در انتظارِ بررسی', { n: waiting.length })}</>}
          </>
        )}
      />

      <TasksTabs
        inbox={inboxPanel}
        inboxCount={active.length + waiting.length}
        projects={projects}
        today={todayLocal}
      />
    </PageShell>
  );
}
