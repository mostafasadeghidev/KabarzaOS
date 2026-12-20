import { closingPreview } from '@/server/finance/service';
import { redirect } from 'next/navigation';
import { currentActor } from '@/server/auth';
import { getSettings } from '@/server/settings/service';
import { listStaff, listStaffCandidates } from '@/server/people/service';
import { getReportConfig } from '@/server/scheduler/daily-report';
import { getSystemConfig } from '@/server/settings/system-service';
import { getTelegramSettings } from '@/server/settings/telegram-service';
import { getTurnstileSettings } from '@/server/settings/turnstile-service';
import { getSmtpSettings } from '@/server/settings/smtp-service';
import { getCorpMailSettings } from '@/server/corp-mail/settings';
import { listCloudConnections } from '@/server/cloud/connections';
import { getFileStoreView } from '@/server/files/cloud-store';
import { lastTickAt } from '@/server/scheduler/service';
import { bucketCheck } from '@/server/files/bucket-probe';
import { schedulerHealth } from '@/domain/scheduler/health';
import { appVersionInfo } from '@/server/system/version';
import { currentLockDate } from '@/server/finance/service';
import { ForbiddenError } from '@/domain/access/guard';
import { canManageSection } from '@/domain/access/permissions';
import { EmptyState } from '@/components/ui/empty-state';
import { SettingsView } from './settings-view';
import { primeTranslations, t } from '@/i18n/server';
import { getCompany, INVOICING_DEFAULTS } from '@/server/people/profile-service';
import { assignOptions, listLibrary } from '@/server/onboarding/service';
import { getBackupView } from '@/server/backup/service';
import { PageHeader, PageShell } from '@/components/page-shell';
import { pageTitle } from '@/i18n/page-title';

export const generateMetadata = pageTitle('تنظیمات');

/**
 * تنظیمات — فهرست‌های پایه.
 * ⚠️ مالک‌محور است: مجوزِ `settings.manage` هم برای دیدن لازم است، مثلِ نسخهٔ قبلی.
 */
export default async function SettingsPage({
  searchParams,
}: {
  /** `?tab=&type=` — تب و نوعِ تگِ آغازین؛ مثلاً از پیوندِ «مدیریتِ دسته‌ها». */
  searchParams: Promise<{ tab?: string; type?: string }>;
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

  let data;
  try {
    // فهرستِ همکاران فقط برای مالک است؛ برای بقیه تبِ «دسترسی همکاران» خالی می‌ماند.
    const [
      settings, staff, staffCandidates, reportConfig, systemConfig, lockDate, tick, telegram, company, closing,
    ] = await Promise.all([
      getSettings(actor),
      listStaff(actor).catch(() => []),
      // ⚠️ فقط مالک — برای غیرمالک `assertOwner` پرتاب می‌کند و فهرست خالی می‌ماند.
      listStaffCandidates(actor).catch(() => []),
      getReportConfig(),
      getSystemConfig(),
      currentLockDate(),
      lastTickAt(),
      // ⚠️ فقط «توکنی هست یا نه» — خودِ توکن هرگز به کلاینت نمی‌رود.
      getTelegramSettings(actor).catch(() => ({ hasToken: false, username: '', fromEnv: false })),
      // مشخصاتِ شرکت — روی فاکتور و سربرگ می‌نشیند.
      getCompany(),
      // پیش‌نمایشِ بستنِ دوره — فقط مالک؛ برای بقیه null.
      closingPreview(actor).catch(() => null),
    ]);
    data = {
      ...settings, staff, staffCandidates, systemConfig, lockDate, telegram, closing,
      // ⚠️ نشانیِ وب‌هوکِ دیسکورد خودش کلید است (هر کس داشته باشد در کانال می‌نویسد) — فقط مالک (۲.۵۷.۰).
      reportConfig: actor.roles.includes('owner') ? reportConfig : { ...reportConfig, webhook: '' },
      company: company ?? {
        name: '', address: '', taxId: '', email: '',
        phone: '', website: '', bank: '', invoiceFooter: '', logoFileId: null, ...INVOICING_DEFAULTS,
      },
      isOwner: actor.roles.includes('owner'),
      health: schedulerHealth(tick, new Date()),
      // نسخهٔ در حالِ اجرا و زمانِ ساخت (۳.۶.۰).
      version: appVersionInfo(),
      // خودآزماییِ باکت — فقط مالک؛ اگر نتیجه کهنه بود همین حالا آزمون می‌شود.
      bucket: actor.roles.includes('owner') ? await bucketCheck().catch(() => null) : null,
      today: new Date().toISOString().slice(0, 10),
      /**
       * کتابخانهٔ آنبوردینگ — فقط وقتی روشن است. `listLibrary` خودش
       * `settings.manage` می‌خواهد؛ بی‌آن مجوز تب اصلاً نمی‌آید.
       */
      // پشتیبان‌گیری — فقط مالک (`getBackupView` خودش `assertOwner` دارد).
      backup: actor.roles.includes('owner') ? await getBackupView(actor).catch(() => null) : null,
      // کپچا — فقط مالک؛ کلیدِ محرمانه در این شیء نیست.
      turnstile: actor.roles.includes('owner') ? await getTurnstileSettings(actor).catch(() => null) : null,
      // ایمیلِ خروجی — فقط مالک؛ رمز در این شیء نیست.
      smtp: actor.roles.includes('owner') ? await getSmtpSettings(actor).catch(() => null) : null,
      // ایمیلِ شرکتی (۲.۵۹.۰) — فقط مالک؛ کلیدِ API در این شیء نیست.
      corpMail: actor.roles.includes('owner') ? await getCorpMailSettings(actor).catch(() => null) : null,
      // فضای ابری (۳.۴.۰) — فقط مالک؛ رمزِ برنامه در این شیء نیست.
      cloud: actor.roles.includes('owner') ? await listCloudConnections(actor).catch(() => null) : null,
      // محلِ فایل‌های برنامه (۳.۵.۰) — فقط مالک.
      fileStore: actor.roles.includes('owner') ? await getFileStoreView(actor).catch(() => null) : null,
      onboarding: systemConfig.onboardingEnabled
        ? await Promise.all([listLibrary(actor), assignOptions()])
          // «+ ساختِ سرویسِ تازه» فقط برای کسی که دفترِ دسترسی‌ها را اداره می‌کند.
          .then(([items, options]) => ({ items, ...options, canCreateService: canManageSection(actor, 'members') }))
          .catch(() => null)
        : null,
    };
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return (
        <PageShell>
          <PageHeader title={t("تنظیمات")} />
          <EmptyState title={t("دسترسی ندارید")} description={t("تنظیمات برای مدیرِ کل و مدیرِ مالی در دسترس است.")} />
        </PageShell>
      );
    }
    throw error;
  }

  return (
    <PageShell>
      <PageHeader
        title={t("تنظیمات")}
        description={(
          <>{t("فهرست‌های پایه‌ای که همهٔ بخش‌ها از آن‌ها استفاده می‌کنند.")}</>
        )}
      />

      <SettingsView data={data} open={await searchParams} />
    </PageShell>
  );
}
