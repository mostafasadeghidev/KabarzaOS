import { todayFor } from '@/server/time/today';
import { redirect } from 'next/navigation';
import { UserAvatar } from '@/components/user-avatar';
import { currentActor } from '@/server/auth';
import {
  canCreateProjects, getCardOptions, getProjectFormOptions, getStatusOptions, listProjects,
} from '@/server/projects/service';
import { ForbiddenError } from '@/domain/access/guard';
import { canManageSection, canViewSection } from '@/domain/access/permissions';
import { activeTab, buildTabs } from '@/domain/projects/tabs';
import { EmptyState } from '@/components/ui/empty-state';
import { ProjectGrid } from './project-grid';
import { ProjectDialog } from './_form/project-dialog';
import { primeTranslations, t } from '@/i18n/server';
import { PageHeader, PageShell } from '@/components/page-shell';
import { pageTitle } from '@/i18n/page-title';

export const generateMetadata = pageTitle('پروژه‌ها');

/**
 * نمای کارتِ پروژه‌ها — ساختار از نسخهٔ قبلی:
 * سرصفحه + دکمهٔ افزودن ← تب‌های وضعیت با شمارنده ← جستجو ← شبکهٔ کارت
 *
 * ⚠️ تب‌ها روی **سرور** ساخته می‌شوند تا صفحه از فریمِ اول روی تبِ درست
 * بیاید — بدونِ پرشِ لحظه‌ایِ تبِ پیش‌فرض.
 */
export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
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

  let projects;
  try {
    projects = await listProjects(actor);
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return (
        <PageShell>
          <PageHeader title={t("پروژه‌ها")} />
          <EmptyState title={t("دسترسی ندارید")} description={t("برای دیدنِ پروژه‌ها از مدیر دسترسی بگیرید.")} />
        </PageShell>
      );
    }
    throw error;
  }

  const requested = (await searchParams).tab ?? null;
  const tabs = buildTabs(projects, requested);
  const canManage = canManageSection(actor, 'projects');

  /**
   * گزینه‌های فرم فقط وقتی خوانده می‌شوند که دکمه‌اش هم دیده شود.
   * ⚠️ مدیرِ دفتر بی‌مجوزِ سراسری هم فرمِ ساخت دارد (فقط دفاترِ خودش).
   */
  /**
   * ⚠️ منوی کارت برای مدیرِ دفتر/پروژه هم ساخته می‌شود؛ روی هر کارت فقط وقتی
   * دیده می‌شود که آن پروژه را مدیریت کند (`manageableIds`). کسی که هیچ پروژه‌ای
   * را مدیریت نمی‌کند ForbiddenError می‌گیرد ← بی‌منو.
   */
  const [formOptions, cardOptions] = canManage
    ? await Promise.all([getProjectFormOptions(actor), getCardOptions(actor)])
    : [
      await canCreateProjects(actor) ? await getProjectFormOptions(actor) : null,
      await getCardOptions(actor).catch((error: unknown) => {
        if (error instanceof ForbiddenError) return null;
        throw error;
      }),
    ];

  /**
   * وضعیت‌ها فقط خوراکِ منوی چیپِ **قابلِ تغییر**اند و آن منو فقط برای مدیر
   * رندر می‌شود؛ چیپِ خواندنی نام/گروه را از خودِ ردیف دارد.
   * ⚠️ برای عضو/کارفرما اصلاً صدا نمی‌زنیم — `getStatusOptions` مجوزِ بخش
   * می‌خواهد و صدازدنِ بی‌قیدش همین‌جا صفحهٔ عضو را می‌انداخت.
   */
  const statuses = (formOptions?.statuses
    ?? cardOptions?.statuses
    ?? (canViewSection(actor, 'projects') ? await getStatusOptions(actor) : [])
  ).map((s) => ({
    id: s.id,
    name: s.name,
    group: s.group,
    color: s.color,
  }));

  const header = {
    title: t("پروژه‌ها"),
    description: (
      <><span className="num">{projects.filter((p) => !p.isArchived).length}</span> {t("پروژهٔ فعال")}</>
    ),
    // R-RBAC-06 — دکمهٔ تغییر فقط برای مدیر (سرویس هم مستقل گارد دارد).
    actions: formOptions && (
      <ProjectDialog
        options={{
          statuses: formOptions.statuses.map((s) => ({ id: s.id, label: s.name })),
          currencies: formOptions.currencies.map((c) => ({ id: c.id, label: c.code })),
          offices: formOptions.offices.map((o) => ({ id: o.id, label: o.name })),
          parents: formOptions.parents.map((p) => ({ id: p.id, label: p.title })),
          defaultCurrencyId: formOptions.currencies.find((c) => c.isDefault)?.id ?? null,
          roleTags: formOptions.roleTags,
          canUsePrivate: formOptions.canUsePrivate,
          officeRequired: formOptions.officeRequired,
          canEditMoney: formOptions.canSetMoney,
          today: todayLocal,
          // بخش‌های اولیه فقط در همین فرمِ ساخت لازم‌اند.
          bootstrap: {
            people: formOptions.people.map((p) => ({ value: p.id, label: p.name, media: <UserAvatar userId={p.id} name={p.name} size="xs" /> })),
            clients: formOptions.clientPeople.map((c) => ({ value: c.id, label: c.name, media: <UserAvatar userId={c.id} name={c.name} size="xs" /> })),
            memberRoles: formOptions.memberRoles,
            pmRoleIds: formOptions.pmRoleIds,
            canAssignPm: formOptions.canAssignPm,
            roleTags: formOptions.roleTags,
            priorities: formOptions.priorities.map((p) => ({ id: p.id, label: p.name })),
            currencies: formOptions.currencies.map((c) => ({ id: c.id, label: c.code })),
            defaultCurrencyId: formOptions.currencies.find((c) => c.isDefault)?.id ?? null,
            hasQaLibrary: formOptions.hasQaLibrary,
            qaItems: formOptions.qaItems,
          },
        }}
      />
    ),
  };

  return (
    <PageShell>
      {/* ⚠️ سرصفحه را شبکه می‌کشد (جستجو کنارِ دکمهٔ اصلی)؛ حالتِ خالی جستجو ندارد. */}
      {projects.length === 0 ? (
        <>
          <PageHeader {...header} />
          <EmptyState title={t("پروژه‌ای ثبت نشده")} description={t("اولین پروژه را بسازید تا اینجا دیده شود.")} />
        </>
      ) : (
        <ProjectGrid
          header={header}
          projects={projects}
          tabs={tabs}
          initialTab={activeTab(tabs)}
          today={todayLocal}
          statuses={statuses}
          cardOptions={cardOptions}
        />
      )}
    </PageShell>
  );
}
