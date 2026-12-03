import { todayFor } from '@/server/time/today';
import Link from 'next/link';
import { projectCodeOf } from '@/domain/projects/task-ref';
import { UserName } from '@/components/user-avatar';
import { RichText } from '@/components/media/rich-text';
import { listReviews, reviewFormOptions } from '@/server/projects/reviews';
import { isClientOnly } from '@/server/projects/authority';
import { notFound, redirect } from 'next/navigation';
import { currentActor } from '@/server/auth';
import { projectGroupSummary } from '@/server/messaging/service';
import { clientGuidesFor, entryOptions, projectCombinedCode, projectLibrary } from '@/server/library/service';
import { getSystemConfig } from '@/server/settings/system-service';
import { groupInviteFor } from '@/server/telegram/group-members';
import { listUnitEntries, myRequests, myUnpaidUnits, unitStatusOptions } from '@/server/finance/member-service';
import {
  getBidderView, getMemberTender, getMembersForm, getProjectFormOptions, getProjectTabs,
  getQaForm,
  getTaskFormOptions,
  getTaskStatusOptions, NotFoundError, getClientsForm, taskStatusOptionsFor,
} from '@/server/projects/service';
import { ForbiddenError } from '@/domain/access/guard';
import { format } from '@/domain/money/money';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardHeader } from '@/components/ui/card';
import { MembersDialog } from '../_form/members-dialog';
import { ClientsDialog } from '../_form/clients-dialog';
import { MemberAccessToggle } from '../_form/member-access';
import { MemberRemoveButton } from '../_form/member-remove';
import { canManageSection } from '@/domain/access/permissions';
import { ProjectDialog } from '../_form/project-dialog';
import { ProjectTabs } from './project-tabs';
import { BidderView } from './bidder-view';
import { Table, TableActionsCell, TableActionsHead, TableBody, TableCell, TableHead, TableHeader, TableNumericCell, TableRow } from '@/components/ui/table';
import { ProjectStatus } from '../project-status';
import { primeTranslations, t } from '@/i18n/server';
import { deadlineLabel, taskProgress } from '@/domain/projects/deadline';
import { StatusPicker } from '../status-picker';
import { TagChip } from '@/components/ui/tag-chip';
import { countOpenThreads } from '@/domain/projects/threads';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { CreatedNotice } from './created-notice';
import { Thumb } from '@/components/thumb';
import { CircleAlert, FolderKanban } from 'lucide-react';
import { PageHeader, PageShell, Panel } from '@/components/page-shell';
import { SiteLinksBody } from '@/components/site-links';
import { UnitEntriesSection, type UnitSectionData } from './unit-entries-section';
import { canSeeSiteLinks } from '@/domain/projects/site-links';
import { pageTitle } from '@/i18n/page-title';
import { Hint } from '@/components/ui/tooltip';
import { Amount } from '@/components/amount-privacy';
import { isUnitMember } from '@/domain/projects/pay-type';
import { listProjectMeetings } from '@/server/meetings/service';
import { getBilling, syncRecurringPrice } from '@/server/projects/billing';

export const generateMetadata = pageTitle('پروژه‌ها');

export default async function ProjectDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  /**
   * ⚠️ `?tab=` و `?view=` لینکِ عمیق‌اند — شمارنده‌های کارتِ پروژه به تبِ
   * خودشان می‌روند («تسک‌ها»، «کامنت‌ها»، و زیرتبِ «نیازمند ریویو»). نسخهٔ
   * قبلی هم همین را سمتِ سرور حل می‌کند تا صفحه از فریمِ اول روی تبِ درست
   * بنشیند و تبِ پیش‌فرض یک‌لحظه چشمک نزند.
   */
  searchParams: Promise<{ tab?: string; view?: string; created?: string; incomplete?: string; review?: string; task?: string }>;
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

  const query = await searchParams;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  let detail;
  try {
    detail = await getProjectTabs(actor, id);
    /**
     * ⚠️ قیمتِ پروژهٔ دوره‌ای هم‌گام می‌شود (۳.۲۱.۰): اگر از آخرین تیکِ زمان‌بند
     * ماهِ تازه‌ای شروع شده، تبِ مالی همین حالا آن را ببیند. خودِ تابع بی‌گارد است،
     * پس فقط **بعد از** گاردِ دیدن (`getProjectTabs`) و نه در «دیدن به‌جای کاربر»
     * (فقط دیدن — هیچ نوشتنی) اجرا می‌شود. پیش از این هر کاربرِ واردشده با بازکردنِ
     * `/projects/<هر شناسه>` نوشتن روی پروژهٔ دیگران را راه می‌انداخت.
     */
    if (!actor.viewOnly && detail.project.billingMode === 'recurring' && await syncRecurringPrice(id)) {
      detail = await getProjectTabs(actor, id);
    }
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) {
      /**
       * ⚠️ تنها استثنای دسترسیِ غیرعضو: **مناقصه‌گرِ واجدِ شرایط**.
       * نمایش عمداً تنگ است (عنوان، تسک‌های نقشِ خودش، فایل‌ها، فرمِ
       * پیشنهاد) — وگرنه هر کسی با یک تگِ نقش داخلِ پروژه‌ها را می‌دید.
       */
      const bidder = await getBidderView(actor, id);
      if (bidder) return <BidderView data={bidder} tab={query.tab} />;

      // پروژهٔ خصوصیِ خارج از دسترس هم «یافت نشد» می‌دهد، نه «ممنوع».
      notFound();
    }
    throw error;
  }

  const { project, members, tasks, canManage } = detail;

  /**
   * «پولِ من» — کارکرد و درخواستِ پرداخت.
   * ⚠️ مجوزِ مالی لازم ندارد؛ ولی اگر کاربر نه عضو باشد نه مدیر، سرویس
   * ForbiddenError می‌دهد و تب اصلاً ساخته نمی‌شود.
   */
  /**
   * ⚠️ «عضو برای خودش» (پورتِ `$as_member` ِ افزونه): عضوِ پروژه که مدیرِ
   * سراسریِ پروژه‌ها نیست. مدیرِ پروژه و مدیرِ تیم اگر خودشان عضو باشند
   * **درخواستِ پرداخت می‌دهند** — پیش از این شرطِ فرم `canManage` (مدیریتِ همین
   * پروژه) بود و از ۱.۱۱۹.۰ که مدیرِ دفتر/پروژه هم مدیر حساب شد، فرم برایشان
   * پنهان ماند. `seesAll` همان مرزِ `listUnitEntries` است: کارکردِ همه را فقط
   * مدیرِ سراسری می‌بیند (مبلغِ کارکرد حقوقِ عضو است).
   */
  const seesAll = canManageSection(actor, 'projects');
  const isProjectMember = members.some((m) => m.userId === actor.id);
  const asMember = isProjectMember && !seesAll;
  /**
   * نوعِ دستمزدِ هر نفر (۲.۵۱.۰): تعدادی بودن مالِ خودِ عضو است و نوعِ پروژه
   * فقط پیش‌فرض. بخشِ کارکرد برای هر کسی باز است که روی پروژه عضوِ تعدادی دارد.
   */
  const unitUserIds = new Set(
    [...new Set(members.map((m) => m.userId))]
      .filter((uid) => isUnitMember(members.filter((m) => m.userId === uid), project.isUnitBased)),
  );
  const iAmUnit = isUnitMember(members.filter((m) => m.userId === actor.id), project.isUnitBased);

  let myMoney = null;
  try {
    const [units, unpaid, requests] = await Promise.all([
      listUnitEntries(actor, id),
      myUnpaidUnits(actor, id),
      myRequests(actor, id),
    ]);
    myMoney = {
      projectId: id,
      seesAll,
      asMember,
      isFrozen: detail.isFrozen,
      // تعدادی بودنِ **خودِ بیننده** — پیامِ درخواستِ پرداخت با آن عوض می‌شود.
      isUnitBased: iAmUnit,
      unitManualAmount: project.unitManualAmount,
      units,
      myUnpaidUnits: unpaid,
      requests: requests.requests,
      remaining: requests.remaining,
      agreed: requests.agreed,
      paid: requests.paid,
      currencyCode: requests.currencyCode,
      status: requests.status,
      payouts: requests.payouts,
      available: requests.available,
      outstanding: requests.outstanding,
      // ⚠️ عضوِ دو-نقشه دو ردیفِ عضویت دارد؛ در انتخابگر باید یک‌بار بیاید
      // (نسخهٔ قبلی هم با $seen همین کار را می‌کند).
      // فقط اعضای تعدادی در انتخابگرِ کارکرد — قراردادی ردیفِ کارکرد نمی‌گیرد.
      members: [...new Map(
        members.filter((m) => unitUserIds.has(m.userId))
          .map((m) => [m.userId, { id: m.userId, name: m.userName ?? `#${m.userId}` }]),
      ).values()],
      today: todayLocal,
    };
  } catch { /* نه عضو است نه مدیر — تب دیده نمی‌شود. */ }

  /**
   * ⚠️ مدیری که خودش عضوِ پروژه نیست، «پولِ من» ندارد: نه قراردادی، نه
   * پرداختی، نه درخواستی. پیش از این تبِ مالی برایش ساخته می‌شد و **خالی**
   * باز می‌شد — کاربر روی تبی کلیک می‌کرد که هیچ‌چیز در آن نبود.
   */
  /**
   * کارکردهای پروژهٔ تعدادی (۲.۲۱.۰) در تبِ «اطلاعات» نشان داده می‌شوند، نه «مالی»؛
   * پس داده‌شان **پیش از** تصمیمِ «تبِ مالی خالی است» جدا می‌شود.
   */
  /**
   * ⚠️ کارکردِ ثبت‌شده هم بخش را باز نگه می‌دارد: عضوی که بعداً قراردادی شد
   * ردیف‌های قبلی‌اش (و قسط‌هایشان) را هنوز باید ببیند.
   */
  const showUnits = myMoney !== null && (
    myMoney.units.length > 0 || (asMember ? iAmUnit : unitUserIds.size > 0)
  );
  const unitData: UnitSectionData | null = myMoney && showUnits
    ? {
      projectId: myMoney.projectId,
      seesAll: myMoney.seesAll,
      asMember: myMoney.asMember,
      isFrozen: myMoney.isFrozen,
      unitManualAmount: myMoney.unitManualAmount,
      units: myMoney.units,
      myUnpaidUnits: myMoney.myUnpaidUnits,
      members: myMoney.members,
      today: myMoney.today,
      statuses: await unitStatusOptions(),
    }
    : null;

  if (myMoney && canManage && !asMember) {
    const hasPersonal = Number(myMoney.agreed) > 0
      || myMoney.payouts.length > 0
      || myMoney.requests.length > 0;
    if (!hasPersonal) myMoney = null;
  }

  /**
   * «پیشنهادِ من» — فقط وقتی پروژه مناقصه باشد و کاربر نقشِ بازی داشته باشد.
   * ⚠️ برای مدیر ساخته نمی‌شود: او تبِ «پیشنهادهای مناقصه» را دارد و آنجا
   * همهٔ پیشنهادها را می‌بیند.
   */
  let myBid = null;
  if (!canManage) {
    const tender = await getMemberTender(actor, id);
    if (tender && (tender.openRoles.length > 0 || tender.wonRoles.length > 0)) {
      myBid = { projectId: id, ...tender };
    }
  }
  /**
   * ⚠️ فقط برای مدیر خوانده می‌شود. `getTaskStatusOptions` مجوزِ **سراسریِ**
   * `projects.view` می‌خواهد، ولی عضوِ همین پروژه از مسیرِ عضویت وارد شده و
   * آن مجوز را ندارد — صدازدنِ بی‌قیدش صفحه را با ForbiddenError می‌انداخت،
   * یعنی عضو پروژه‌اش را در فهرست می‌دید ولی نمی‌توانست بازش کند.
   *
   * نبودنش چیزی از او نمی‌گیرد: `TaskStatusPicker` برای غیرمدیر همان چیپِ
   * خواندنی را برمی‌گرداند، مثلِ `task_status_dropdown_html()` نسخهٔ قبلی.
   */
  const [
    taskStatuses, taskFormOptions, qaForm, chat, reviews, clientOnly, reviewOptions, chatSystem, telegramInvite,
    library, clientGuides, projectMeetings, billing,
  ] = await Promise.all([
    // پورتِ افزونه: هر شرکت‌کننده وضعیتِ تسک را عوض می‌کند (عضو تسکش را به ریویو می‌فرستد) — نه روی منجمد.
    detail.canInteract && !detail.isFrozen ? taskStatusOptionsFor(actor, project.id) : Promise.resolve([]),
    /**
     * ⚠️ فرمِ تسک برای **هر کسی که پروژه را می‌بیند** — عضو و کارفرما هم.
     * سرویس همان گارد را دارد، پس این شرط و آن گارد یکی‌اند و از هم جدا
     * نمی‌افتند. پروژهٔ منجمد فرم نمی‌گیرد (نوشتن رد می‌شود، پس دکمه هم
     * نباید باشد).
     */
    detail.isFrozen ? Promise.resolve(null) : getTaskFormOptions(actor, project.id),
    canManage ? getQaForm(actor, project.id) : Promise.resolve(null),
    // گروهِ گفتگو: سرویس خودش کارفرما و غیرعضو را `null` می‌دهد — حتی وجودِ گروه را نمی‌بینند.
    projectGroupSummary(actor, project.id),
    // بازبینی‌ها — سرویس فقط آنچه این بیننده می‌بیند را می‌دهد (مخاطبِ نقشی، «برای کارفرما»).
    listReviews(actor, project.id),
    isClientOnly(actor, project.id),
    // فرمِ «بازبینیِ تازه» فقط برای مدیرِ پروژهٔ نامنجمد — بقیه دکمه‌اش را نمی‌بینند.
    canManage && !detail.isFrozen ? reviewFormOptions(actor, project.id) : Promise.resolve(null),
    getSystemConfig(),
    // لینکِ «پیوستن در تلگرام» (۲.۳۶.۰) — سرویس فقط به کسی می‌دهد که حقِ عضویت دارد.
    groupInviteFor(actor, project.id).catch(() => null),
    /**
     * کد و راهنما (۲.۳۷.۰): تیم نصب‌های پروژه را می‌گیرد، کارفرما فقط راهنماهای
     * «کارفرما ببیند» ِ خودش — هر کدام برای دیگری `null`.
     */
    projectLibrary(actor, project.id),
    clientGuidesFor(actor, project.id),
    listProjectMeetings(actor, project.id),
    // دریافتیِ کارفرما همان جمعِ تبِ مالی است — دوباره حساب نمی‌شود.
    getBilling(actor, project.id, detail.finance?.incoming ?? null),
  ]);

  // فرم‌ها فقط وقتی خوانده می‌شوند که دکمه‌شان هم دیده شود.
  const [membersForm, formOptions, clientsForm] = canManage
    ? await Promise.all([
        getMembersForm(actor, project.id).then((m) => ({ projectId: project.id, ...m })),
        getProjectFormOptions(actor, project.id),
        getClientsForm(actor, project.id).then((c) => ({ projectId: project.id, ...c })),
      ])
    : [null, null, null];
  const openTasks = tasks.filter((t) => t.statusGroup !== 'complete');

  // رشته‌های بازِ کامنت — همان شمارشی که داشبورد دارد (`countOpenThreads`).
  const openComments = countOpenThreads(detail.comments);
  // متای جزئیات — پورتِ `kteam-detail-meta`.
  const todayIso = todayLocal;
  const daysLeft = project.deadline
    ? Math.floor((Date.parse(project.deadline) - Date.parse(todayIso)) / 86_400_000)
    : null;
  const deadlineHint = daysLeft === null ? '' : deadlineLabel(daysLeft, t);
  const percent = taskProgress(detail.meta.doneTasks, detail.meta.totalTasks);
  const hoursLabel = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  /** `$hide_amounts` ِ نسخهٔ قبلی — فقط دو مجوزِ سراسری. */
  const canSeeAgreedAmounts =
    canManageSection(actor, 'projects') || canManageSection(actor, 'finance');

  return (
    <PageShell>
      {/* data-tour: قابِ سرصفحه برای راهنمای تعاملی — PageHeader خودش ویژگیِ اضافه نمی‌گیرد. */}
      <div data-tour="project-header">
      <PageHeader
        back={{ href: '/projects', label: t("پروژه‌ها") }}
        title={project.title}
        // تصویرِ شاخص کنارِ عنوان (dash-3 #56) — بی‌تصویر، تک‌نگارِ رنگی.
        media={<Thumb id={project.id} title={project.title} fileId={project.thumbnailFileId} size={72} height={40} />}
        description={project.description ? (
          // توضیحِ پروژه — پیش از این فقط داخلِ فرمِ ویرایش دیده می‌شد.
          // پیوندهای توضیح (فیگما، سایتِ آزمایشی) کلیک‌پذیرند؛ پخش‌کنندهٔ ویدئو در سربرگ جا نمی‌شود.
          <RichText text={project.description} embeds={false} linkCards className="max-w-3xl text-[length:inherit]" />
        ) : undefined}
        actions={(
          <>
          {/*
            کدِ پروژه (۲.۱۶.۰) — همان پیشوندِ «ALZ-325»؛ تا تیم بداند تسک‌های این
            پروژه را بیرون از آن با چه کدی بنویسد. عوض‌کردنش در تبِ «مدیریت».
            ⚠️ کارفرما شمارهٔ تسک نمی‌بیند، پس کد هم برایش نیست.
          */}
          {!clientOnly && (
            <Hint label={t('کدِ پروژه — تسک‌ها بیرون از پروژه با این کد نوشته می‌شوند (مثلاً {example}).', { example: `${projectCodeOf(project)}-12` })}>
              <span
                dir="ltr"
                data-tour="project-code"
                className="num inline-flex h-8 items-center rounded-md border bg-muted/50 px-2 font-mono text-xs text-muted-foreground"
              >
                {projectCodeOf(project)}
              </span>
            </Hint>
          )}
          {formOptions && (
          <ProjectDialog
            options={{
              statuses: formOptions.statuses.map((s) => ({ id: s.id, label: s.name })),
              currencies: formOptions.currencies.map((c) => ({ id: c.id, label: c.code })),
              offices: formOptions.offices.map((o) => ({ id: o.id, label: o.name })),
              parents: formOptions.parents.map((p) => ({ id: p.id, label: p.title })),
              defaultCurrencyId: formOptions.currencies.find((c) => c.isDefault)?.id ?? null,
              roleTags: formOptions.roleTags,
              canUsePrivate: formOptions.canUsePrivate,
              canEditMoney: canSeeAgreedAmounts,
              today: todayLocal,
            }}
            project={{
              id: project.id,
              title: project.title,
              description: project.description ?? '',
              regDate: project.regDate ?? '',
              deadline: project.deadline ?? '',
              statusTagId: project.statusTagId ? String(project.statusTagId) : '',
              /**
               * ⚠️ صفر، نه پنهان‌کردن در فرم: هرچه اینجا باشد در payload ِ صفحه
               * می‌ماند و با View Source خوانده می‌شود. مدیرِ پروژه/دفتر قیمت را
               * نمی‌بیند (`canEditMoney`) و سرور هم برایش مقدارِ قبلی را نگه می‌دارد.
               */
              price: canSeeAgreedAmounts ? project.price : '0',
              currencyId: project.currencyId ? String(project.currencyId) : '',
              officeId: project.officeId ? String(project.officeId) : '',
              parentId: project.parentId ? String(project.parentId) : '',
              isUnitBased: project.isUnitBased,
              unitManualAmount: project.unitManualAmount,
              isTender: project.isTender,
              priceLocked: project.billingMode === 'recurring',
              liveUrl: project.liveUrl,
              testUrl: project.testUrl,
              urlsClientVisible: project.urlsClientVisible,
              tenderRoles: canSeeAgreedAmounts ? project.tenderRoles : null,
              scope: project.scope,
              thumbnailFileId: project.thumbnailFileId,
            }}
          />
          )}
          </>
        )}
      >
        {/* پورتِ `project_status_control`: مدیر انتخابگر، بقیه چیپ. */}
        {formOptions ? (
          <StatusPicker
            projectId={project.id}
            name={detail.statusName}
            group={detail.statusGroup}
            statusId={project.statusTagId ?? null}
            options={formOptions.statuses.map((s) => ({ id: s.id, name: s.name, group: s.group ?? null, color: s.color ?? null }))}
            canManage
          />
        ) : (
          <ProjectStatus name={detail.statusName} group={detail.statusGroup} color={detail.statusColor} />
        )}
        {project.scope === 'private' && <Badge variant="warning">{t("خصوصی")}</Badge>}
        {project.isArchived && <Badge variant="secondary">{t("بایگانی‌شده")}</Badge>}
      </PageHeader>
      </div>

      {/* پورتِ نوارِ فقط‌خواندنیِ پروژهٔ منجمد (بایگانی / لغو / توقف). */}
      {detail.isFrozen && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>
            {t("این پروژه بسته یا بایگانی شده است و فقط‌خواندنی است: افزودن یا تغییرِ تسک، ساعت کاری و کامنت غیرفعال است.")}
          </AlertDescription>
        </Alert>
      )}

      {/*
        نوارِ خلاصهٔ پروژه (۲.۳۸.۰) — تاریخِ ثبت، ددلاین، پیشرفت، ساعت‌ها، اعضا،
        تسک‌ها و کامنت‌های باز در **یک** ردیفِ کم‌ارتفاع.

        ⚠️ پیش از این یک شبکهٔ فراداده و زیرش سه کارتِ بزرگِ عددی بود و تب‌ها —
        که کارِ اصلیِ صفحه‌اند — تا نیمهٔ صفحه پایین می‌رفتند. عددها همان‌اند؛
        «تسکِ باز» و «کامنتِ باز» حالا پیوندِ مستقیم به تبِ خودشان‌اند.
        ⚠️ قیمتِ پروژه عمداً اینجا نیست؛ جایش تبِ مالی است.
      */}
      <div className="flex flex-wrap overflow-hidden rounded-xl border bg-card text-sm" data-tour="project-facts">
        <Fact label={t("تاریخ ثبت")}><span className="num">{project.regDate ?? '—'}</span></Fact>
        <Fact label={t("ددلاین")}>
          <span className="num">{project.deadline ?? '—'}</span>
          {deadlineHint && <span className="ms-1 text-xs font-normal text-muted-foreground">({deadlineHint})</span>}
        </Fact>
        <Fact label={t("درصد پیشرفت")} data-tour="project-progress">
          <span className="num">{percent}%</span>
          <span className="ms-1 text-xs font-normal text-muted-foreground tabular-nums">
            ({detail.meta.doneTasks}/{detail.meta.totalTasks})
          </span>
        </Fact>
        {detail.meta.myMinutes !== null && (
          <Fact label={t("ساعت کاری شما")}><span className="num">{hoursLabel(detail.meta.myMinutes)}</span></Fact>
        )}
        {detail.meta.teamMinutes !== null && (
          <Fact label={t("ساعت کاری تیم")}><span className="num">{hoursLabel(detail.meta.teamMinutes)}</span></Fact>
        )}
        <Fact label={t("اعضا")}><span className="tabular-nums">{members.length}</span></Fact>
        <Fact label={t("تسکِ باز")} href={`/projects/${project.id}?tab=tasks`}>
          <span className="tabular-nums">{openTasks.length}</span>
        </Fact>
        <Fact label={t("کامنتِ باز")} href={`/projects/${project.id}?tab=comments`}>
          <span className="tabular-nums">{openComments}</span>
        </Fact>
      </div>

      {/*
        خویشاوندیِ پروژه‌ها سطرِ خودش را دارد: عنوان‌ها بلندند و در شبکه نمی‌نشینند.
        ۳.۱۶.۰ — برچسبِ کم‌رنگ + هر پروژه یک چیپِ پیوندی با آیکون (همان شکلِ چیپ‌های دیگرِ صفحه)؛
        پیش از این متنِ خاکستری با پیوندِ زیرخط‌دارِ خام بود.
      */}
      {(detail.meta.parent || detail.meta.children.length > 0) && (
        <div className="grid gap-2 text-sm">
          {detail.meta.parent && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">{t("پیروِ پروژهٔ")}</span>
              <ProjectChip id={detail.meta.parent.id} title={detail.meta.parent.title} />
            </div>
          )}
          {detail.meta.children.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">{t("زیرپروژه‌ها (تغییر/نگهداری)")}</span>
              {detail.meta.children.map((c) => <ProjectChip key={c.id} id={c.id} title={c.title} />)}
            </div>
          )}
        </div>
      )}

      <CreatedNotice
        created={query.created === '1'}
        incomplete={(query.incomplete ?? '').split(',').filter(Boolean)}
      />

      <ProjectTabs
        // ⚠️ `?task=325` بی `tab` هم به تبِ تسک‌ها می‌رود (پیوندِ «کپیِ پیوند»).
        initialTab={query.tab ?? (Number(query.task) > 0 ? 'tasks' : null)}
        initialView={query.view ?? null}
        initialTask={Number(query.task) > 0 ? Number(query.task) : null}
        initialReview={Number(query.review) > 0 ? Number(query.review) : null}
        data={{
          projectId: project.id,
          // گفتگو در خودِ تب (۲.۳۳.۰) — همان پولِ زندهٔ صفحهٔ «پیام‌ها».
          chat: chat ? { ...chat, poll: { enabled: chatSystem.chatPollEnabled, seconds: chatSystem.chatPollInterval }, telegramInvite } : null,
          library: library
            ? {
              items: library,
              canAdd: detail.canInteract && !detail.isFrozen,
              entries: detail.canInteract && !detail.isFrozen ? await entryOptions(actor) : [],
              // «کدِ یک‌جای پروژه» (۲.۴۷.۰) — فقط وقتی چیزی نصب است.
              combined: library.length > 0 ? await projectCombinedCode(actor, project.id) ?? [] : [],
            }
            : null,
          clientGuides,
          title: project.title,
          isTender: project.isTender,
          isArchived: project.isArchived,
          isFrozen: detail.isFrozen,
          roleHolders: detail.roleHolders,
          currentUserId: detail.currentUserId,
          myMoney,
          myBid,
          /**
           * ⚠️ صفر، نه پنهان‌کردن با CSS: تبِ مالی برای عضوِ خالص هم ساخته
           * می‌شود (دستمزدِ خودش)، پس اگر قیمت را می‌فرستادیم در payload ِ
           * همان صفحه می‌ماند و با View Source خوانده می‌شد.
           */
          price: detail.canSeePrice ? project.price : '0',
          canSeePrice: detail.canSeePrice,
          canManage,
          // ⚠️ پیش از این دکمهٔ حذف با `canManage` ِ پروژه‌محور نشان داده می‌شد و سرور ردش می‌کرد.
          canDeleteAnyFile: canManageSection(actor, 'projects'),
          canInteract: detail.canInteract,
          canSeeFinance: detail.canSeeFinance,
          currencyCode: detail.currencyCode,
            logs: detail.logs,
            matrix: detail.matrix,
            dayLabels: detail.dayLabels,
            weekStart: detail.weekStart,
          tasks,
          taskStatuses: taskStatuses.map((t) => ({
            id: t.id, name: t.name, group: t.group, color: t.color,
          })),
          taskFormOptions,
          qaForm: qaForm ? { roles: qaForm.roles } : null,
          // تسک‌هایی که QA ساخته — تبِ QA گروه‌بندی‌شده با نقش نشانشان می‌دهد.
          qaTasks: detail.qaTasks,
          tenderIsOpen: detail.tenderIsOpen,
          comments: detail.comments,
          reviews,
          reviewFormOptions: reviewOptions,
          isTeamViewer: !clientOnly,
          files: detail.files,
          qa: detail.qa,
          bids: detail.bids,
          hours: detail.hours,
          deleteState: detail.deleteState,
          impactCounts: detail.impactCounts,
          /**
           * ⚠️ حذف فقط مالک (`deleteProject` → `assertOwner`) و سبک‌سازی فقط مجوزِ
           * سراسری (`lightenProject`). پیش از این هر دو جعبه برای هر مدیری دیده
           * می‌شد و کلیک به «اجازه ندارید» می‌خورد.
           */
          canDelete: actor.roles.includes('owner'),
          canLighten: canManageSection(actor, 'projects'),
          // ⚠️ خلاصهٔ سبک‌سازی قیمت و پرداختیِ اعضا را دارد — فقط برای همان که جعبه‌اش را می‌بیند (۲.۵۷.۰).
          lightenSummary: canManageSection(actor, 'projects') ? (project.lightenSummary as {
            minutes: number; price: string; clientPaidEur: string;
            memberPaidEur: string; wasTender: boolean;
          } | null) ?? null : null,
          finance: detail.finance,
          team: detail.team,
          payments: detail.payments,
          meetings: projectMeetings,
          billing,
        }}
        info={
          <div className="grid grid-cols-1 gap-4">
            {/*
              سایتِ پروژه (۲.۱۹.۰) — کارتِ اولِ تبِ اطلاعات.
              ⚠️ کارفرمای صرف فقط با تیکِ «نمایش به کارفرما» می‌بیند؛ سرور هم
              در فهرست همین را اعمال می‌کند.
            */}
            {(project.liveUrl || project.testUrl)
              && canSeeSiteLinks({ clientOnly, urlsClientVisible: project.urlsClientVisible }) && (
              <div data-tour="project-info-site">
              <Panel title={t("سایتِ پروژه")}>
                <SiteLinksBody liveUrl={project.liveUrl} testUrl={project.testUrl} />
              </Panel>
              </div>
            )}
            {/* کارکردهای پروژهٔ تعدادی — نامِ یکتا، ساعت، مبلغ و پرداخت (۲.۲۱.۰). */}
            {unitData && <div data-tour="project-info-units"><UnitEntriesSection data={unitData} /></div>}
            {/* ⚠️ `Panel`: دکمهٔ «مدیریتِ اعضا» در نوارِ عنوان، نه زیرِ آن (`CardHeader` grid بود و `flex-row` بی‌اثر). */}
            {/*
              ⚠️ فهرستِ تیم فقط برای مدیرِ پروژه — نسخهٔ قبلی تبِ «تیم» را فقط با
              `$can_manage` می‌ساخت (D#84). عضو و کارفرما کارِ خودشان را در تسک‌ها دارند.
            */}
            {canManage && (
            <div data-tour="project-info-members">
            <Panel title={t("اعضای پروژه")} actions={membersForm && <MembersDialog data={membersForm} />}>
              {members.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("عضوی ثبت نشده")}</p>
              ) : (
                // ۳.۱۵.۱ — `stack`: روی گوشی هر عضو یک کارت.
                <Table frame={false} stack>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("عضو")}</TableHead>
                      <TableHead>{t("نقش")}</TableHead>
                      {/*
                        ⚠️ دستمزدِ توافقیِ اعضا پول است و فقط مالک/مدیرِ
                        سراسریِ پروژه‌ها و مدیرِ مالی می‌بینندش —
                        `$hide_amounts` ِ نسخهٔ قبلی. حتی کارفرما هم نه:
                        او قیمتِ پروژه را می‌بیند، نه تقسیمِ داخلیِ تیم.
                        پیش از این ستون برای همه رندر می‌شد.
                      */}
                      {canSeeAgreedAmounts && (
                        <TableHead numeric>{unitUserIds.size > 0 ? t("مبلغ یا نرخ") : t("مبلغ توافقی")}</TableHead>
                      )}
                      {canManage && <TableActionsHead />}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {members.map((m) => (
                      <TableRow key={m.id}>
                        <TableCell className="font-medium">
                          <UserName userId={m.userId} name={m.userName} size="sm" />
                          {m.accessBlocked && (
                            <Badge variant="outline" className="ms-1.5 text-[10px]">
                              {t("دسترسی قطع")}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell data-label={t("نقش")}>
                          {/* پورتِ `role_color`: رنگِ تگِ نقش، به شکلِ نقطه (DESIGN.md §۲). */}
                          {m.roleName ? <TagChip color={m.roleColor}>{m.roleName}</TagChip> : '—'}
                        </TableCell>
                        {canSeeAgreedAmounts && (
                          // عضوِ تعدادی (۲.۵۱.۰) نرخِ هر واحد دارد، نه مبلغِ توافقی.
                          <TableNumericCell data-label={unitUserIds.has(m.userId) ? t("مبلغ یا نرخ") : t("مبلغ توافقی")}>
                            {unitUserIds.has(m.userId) ? (
                              <>
                                <Badge variant="outline" className="me-1.5 text-[10px]">{t("تعدادی")}</Badge>
                                <Amount>{format(m.unitRate)}</Amount>
                              </>
                            ) : (
                              <Amount>{format(m.agreedAmount)}</Amount>
                            )}
                          </TableNumericCell>
                        )}
                        {canManage && (
                          <TableActionsCell>
                              <MemberAccessToggle
                                projectId={project.id}
                                userId={m.userId}
                                blocked={m.accessBlocked}
                              />
                              {/* پورتِ `remove_member`: حذفِ صریحِ ردیف، حتی برای عضوِ طلبکار/سابق. */}
                              <MemberRemoveButton
                                projectId={project.id}
                                memberRowId={m.id}
                                name={m.userName ?? `#${m.userId}`}
                              />
                          </TableActionsCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Panel>
            </div>
            )}

            {/* کارفرمایان — پورتِ چیپ‌های کارفرما؛ اولی «کارفرمای اصلی» (قدیمی‌ترین انتساب). */}
            <div data-tour="project-info-clients">
            <Panel title={t("کارفرمایان")} actions={clientsForm && <ClientsDialog data={clientsForm} />}>
              {detail.clients.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("کارفرمایی ثبت نشده")}</p>
              ) : (
                <ul className="grid gap-1 text-sm">
                  {detail.clients.map((c, i) => (
                    <li key={c.userId} className="flex items-center gap-2">
                      <UserName userId={c.userId} name={c.name} size="sm" />
                      {i === 0 && detail.clients.length > 1 && (
                        <Badge variant="outline" className="text-[10px]">{t("کارفرمای اصلی")}</Badge>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            </div>
          </div>
        }
      />

    </PageShell>
  );
}

/**
 * یک خانهٔ نوارِ خلاصه — برچسبِ کوچک بالا، مقدار پایین؛ با `href` کلِ خانه پیوند است.
 * ⚠️ خطِ جداکننده با `border-s` روی هر خانه جز اولی، تا در راست‌به‌چپ و
 * چپ‌به‌راست هر دو درست بنشیند.
 */
// `data-tour` فقط برای راهنمای تعاملی به عنصرِ بیرونی می‌رسد.
function Fact({ label, href, children, 'data-tour': tour }: { label: string; href?: string; children: React.ReactNode; 'data-tour'?: string }) {
  const body = (
    <>
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="font-medium">{children}</span>
    </>
  );
  const cls = 'grid min-w-28 flex-1 gap-0.5 border-s px-4 py-2.5 first:border-s-0';
  return href ? (
    <Link href={href} scroll={false} data-tour={tour} className={`${cls} transition-colors hover:bg-muted/60`}>{body}</Link>
  ) : (
    <div data-tour={tour} className={cls}>{body}</div>
  );
}

/** پیوندِ پروژهٔ خویشاوند — چیپِ گرد با آیکونِ پروژه (۳.۱۶.۰). */
function ProjectChip({ id, title }: { id: number; title: string }) {
  return (
    <Link
      href={`/projects/${id}`}
      className="inline-flex max-w-full items-center gap-1.5 rounded-full border bg-card px-2.5 py-0.5 text-xs font-medium transition-colors hover:border-primary/40 hover:text-primary"
    >
      <FolderKanban className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <span className="truncate">{title}</span>
    </Link>
  );
}
