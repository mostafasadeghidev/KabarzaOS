'use client';

import { useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import {
  Briefcase, Building2, Eye, KeyRound, Lock, Mail, MoreVertical, Phone, RotateCcw, Sparkles, Sprout, Trash2, Wallet, XCircle,
} from 'lucide-react';
import {
  removePersonAction, setPersonPasswordAction, setStateAction, type PasswordState,
} from './_form/actions';
import { canSignIn, stateLabel, type MemberState } from '@/domain/people/offboarding';
import { startViewAsAction } from '../_actions/view-as';
import { assignToursAction } from '../_actions/tours';
import { Thumb } from '@/components/thumb';
import { PresenceDot } from '@/components/presence';
import type { PresenceState } from '@/domain/people/presence';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useT, useTimeZone } from '@/i18n/client';
import { formatDateTime } from '@/i18n/datetime';
import { agoLabel } from '@/domain/people/last-online';
import { Hint } from '@/components/ui/tooltip';
import { useConfirm } from '@/components/ui/confirm';
import { TagChip } from '@/components/ui/tag-chip';
import { CopyText } from '@/components/copy-text';
import { PasswordInput } from '@/components/ui/password-input';

export interface PersonView {
  id: number;
  name: string;
  email: string;
  phone: string;
  memberState: MemberState;
  /** تصویرِ پروفایل؛ null ← تک‌نگار. */
  avatarFileId: number | null;
  /** حضورِ زنده. */
  presence: PresenceState | null;
  /** «آخرین حضور» (۲.۶۴.۰) — فقط وقتی حضور روشن است. */
  lastOnlineAt?: Date | string | null;
  /** «همکارِ ادمین» است؟ فقط این افراد دسترسیِ پیکربندی‌شدنی دارند. */
  isStaff: boolean;
  /** رمز دارد؟ اگر نه، هنوز نمی‌تواند وارد شود. */
  hasPassword: boolean;
  /** راهِ دومِ ورود؛ null یعنی ندارد. فرمِ ویرایش نشانش می‌دهد. */
  username: string | null;
  /** گرنتِ دیدنِ پروژه‌های خصوصی — نقش نیست، گرنتِ per-user است. */
  privateAccess: boolean;
  /** دسترسی‌های بیرونیِ بازِ این شخص — دفترِ `/access`. */
  openGrants: number;
  /** نشانیِ صندوقِ شرکتی (۳.۱.۰) — خودکار از دفترِ دسترسی؛ null یعنی ندارد. */
  companyEmail?: string | null;
  offices: Array<{ id: number; name: string; manages: boolean }>;
  tags: Array<{ id: number; name: string; color: string | null }>;
}

/**
 * پیکربندیِ بخش — معادلِ چهار پرچمِ در نسخهٔ قبلی
 * (نقش · تگ‌ها · دفاتر · off-boarding).
 */
export interface SectionConfig {
  role: 'member' | 'client';
  title: string;
  addLabel: string;
  editLabel: string;
  /** تگِ نقش دارد؟ (اعضا آری، کارفرمایان نه) */
  supportsTags: boolean;
  supportsOffices: boolean;
  /** زیرتبِ فعال/سابق و منوی سه‌حالتی دارد؟ */
  supportsOffboarding: boolean;
  /** پیوندِ «آنبوردینگ» در منوی کارت — فقط اعضا و فقط وقتی روشن است. */
  onboarding?: boolean;
  /** پیوندِ «ایمیلِ شرکتی» (۲.۶۱.۰) — فقط وقتی سرورِ ایمیل وصل است و بیننده اعضا را اداره می‌کند. */
  corpMail?: boolean;
  /** «فرستادنِ راهنما» — همان گاردِ سرور (`assignToursAction`: مالک یا مدیرِ اعضا). */
  sendTour?: boolean;
}

/**
 * کارتِ یک نفر — بازسازیِ `person_card_html()`:
 * آواتار · نام · ایمیل · تلفن · دفتر(ها) · تگِ نقش · نشانِ «سابق».
 *
 * ⚠️ منوی اقدام سه‌حالتیِ off-boarding را نشان می‌دهد (R-PEOPLE-01)، نه یک
 * کلیدِ فعال/غیرفعال.
 */
export function PersonCard({
  person,
  section,
  canManage,
  canDelete = true,
  canViewReports,
  isOwner,
  onEdit,
  onAccess,
  onNotice,
}: {
  person: PersonView;
  section: SectionConfig;
  /** پیوندِ نام به پروفایلِ گزارش‌ها ساخته شود؟ سرور تصمیم می‌گیرد. */
  canViewReports: boolean;
  canManage: boolean;
  /** ⚠️ مدیرِ دفتر در «کارفرمایانِ دفترِ من» می‌سازد و ویرایش می‌کند، ولی حذف نه (۲.۴۴.۰). */
  canDelete?: boolean;
  /** ⚠️ فقط مالک «دسترسی‌ها» را می‌بیند (R-RBAC-10). */
  isOwner: boolean;
  onEdit: (person: PersonView) => void;
  onAccess: (person: PersonView) => void;
  /**
   * ⚠️ پیام به **شبکه** گزارش می‌شود، نه روی خودِ کارت.
   * چون اقدام‌های off-boarding کارت را به تبِ دیگری می‌برند و کارت unmount
   * می‌شود — مهم‌ترین پیام («حذف نشد، قطع شد») هرگز دیده نمی‌شد.
   */
  onNotice: (message: string, isError: boolean) => void;
}) {
  const tr = useT();
  const tz = useTimeZone();
  const confirm = useConfirm();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [passwordState, setPasswordState] = useState<PasswordState>({});
  // ⚠️ ref، نه state: تایپِ رمز نباید هر نویسه کارت را دوباره رندر کند.
  const newPassword = useRef('');
  const [pending, startTransition] = useTransition();

  // بدونِ off-boarding، حالتِ عضو اصلاً نمایش داده نمی‌شود (کارفرما «سابق» ندارد).
  const label = section.supportsOffboarding ? stateLabel(person.memberState) : null;
  const isFormer = section.supportsOffboarding && person.memberState !== 'active';

  const run = (fn: () => Promise<{ error?: string; message?: string }>) =>
    startTransition(async () => {
      const result = await fn();
      if (result.error) onNotice(result.error, true);
      else if (result.message) onNotice(result.message, false);
    });

  return (
    // ⚠️ عضوِ سابق با قابِ نقطه‌چین، نه `opacity`: کم‌رنگیِ کلِ کارت ایمیل و تلفن را به ۳٫۶ کنتراست می‌رساند.
    <Card className={`gap-2 py-4 ${isFormer ? 'border-dashed' : ''}`} data-tour="people-card">
      <CardContent className="grid gap-2 px-4">
        <div className="flex items-start gap-3">
          <Thumb id={person.id} title={person.name} fileId={person.avatarFileId} person className="rounded-full" />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              {/* حضورِ خاموش ← بی‌نقطه، نه نقطهٔ خاکستریِ گمراه‌کننده. */}
              {person.presence && <PresenceDot state={person.presence} userId={person.id} />}
              {/*
                پورتِ `profile_url`: نامِ عضو به تبِ «اعضا» و نامِ کارفرما به
                تبِ «کارفرمایانِ» گزارش‌ها می‌رود — همان‌جا که نسخهٔ قبلی هم
                می‌بُرد. بدونِ مجوزِ گزارش‌ها متنِ ساده می‌ماند.
              */}
              {canViewReports ? (
                <Link
                  href={`/reports/${section.role === 'client' ? 'client' : 'member'}/${person.id}`}
                  className="hover:underline"
                >
                  {person.name}
                </Link>
              ) : (
                person.name
              )}
            </p>
            {/*
              «آخرین حضور» (۲.۶۴.۰) — فقط برای آفلاین‌ها؛ آنلاین را نقطهٔ سبز می‌گوید.
              ⚠️ suppressHydrationWarning: «چند دقیقه پیش» در سرور و مرورگر چند ثانیه فاصله دارد.
            */}
            {person.presence === 'offline' && (person.lastOnlineAt ? (
              // زمانِ دقیق در راهنمای برنامه (Hint)، نه title ِ خامِ مرورگر.
              <Hint label={formatDateTime(person.lastOnlineAt, tz)}>
                <p className="w-fit text-xs text-muted-foreground" suppressHydrationWarning>
                  {tr('آخرین حضور: {when}', { when: agoLabel(person.lastOnlineAt, tr) })}
                </p>
              </Hint>
            ) : (
              <p className="text-xs text-muted-foreground">{tr('هنوز حضوری ثبت نشده')}</p>
            ))}
            {/* پورتِ کارتِ افزونه: نامِ کاربری (login) کنارِ نام. */}
            {person.username && (
              <p className="num text-xs text-muted-foreground" dir="ltr">@{person.username}</p>
            )}
            {label && <Badge variant="outline" className="mt-0.5" data-tour="people-card-state">{tr(label)}</Badge>}
            {/*
              ⚠️ عضوی که رفته ولی حسابش در سرویس‌های بیرونی باز مانده.
              درست همان‌جایی دیده می‌شود که off-boardش کرده‌ای — وگرنه
              هیچ نشانه‌ای نبود که کاری مانده.
            */}
            {person.memberState !== 'active' && person.openGrants > 0 && (
              <Badge variant="destructive" className="mt-0.5" data-tour="people-card-open-grants">
                {tr('{n} دسترسیِ باز', { n: person.openGrants })}
              </Badge>
            )}
          </div>

          {canManage && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className="rounded-md p-1 text-muted-foreground hover:bg-muted disabled:opacity-60"
                disabled={pending}
                aria-label={tr("اقدام‌ها")}
                data-tour="people-card-menu"
              >
                <MoreVertical className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => onEdit(person)} data-tour="people-menu-edit">{tr(section.editLabel)}</DropdownMenuItem>
                {/*
                  دفترِ دسترسی‌های بیرونی، فیلترشده روی همین شخص — وقتی روی
                  یک نفر کار می‌کنی نباید مجبور شوی صفحه عوض کنی.
                  ⚠️ فقط برای اعضا: کارفرما کاربرِ بیرونی است و به سامانه‌های
                  داخلیِ شرکت دسترسی نمی‌گیرد.
                */}
                {section.role === 'member' && (
                  <DropdownMenuItem asChild data-tour="people-menu-access">
                    <Link href={`/access?user=${person.id}`} prefetch={false}>
                      <KeyRound className="size-3.5" />
                      {tr("دسترسی‌های بیرونی")}
                    </Link>
                  </DropdownMenuItem>
                )}
                {section.role === 'member' && section.corpMail && canManage && (
                  <DropdownMenuItem asChild data-tour="people-menu-mail">
                    <Link href={`/access/mail?create=${person.id}`} prefetch={false}>
                      <Mail className="size-3.5" />
                      {tr("ایمیلِ شرکتی")}
                    </Link>
                  </DropdownMenuItem>
                )}
                {section.onboarding && (
                  <DropdownMenuItem asChild data-tour="people-menu-onboarding">
                    <Link href={`/onboarding/${person.id}`} prefetch={false}>
                      <Sprout className="size-3.5" />
                      {tr("آنبوردینگ")}
                    </Link>
                  </DropdownMenuItem>
                )}
                {/*
                  «دیدن به‌جای این کاربر» (۲.۵۳.۰) — فقط مالک، فقط کسی که واردشدنی است.
                  گاردِ اصلی در سرور است (`canViewAs`)؛ این فقط دکمهٔ بی‌حاصل را پنهان می‌کند.
                */}
                {/*
                  «فرستادنِ راهنما» (۳.۱۹.۰) — راهنماهای خوش‌آمدِ نقشِ این کاربر بارِ بعدِ ورودش خودکار باز می‌شود،
                  حتی اگر قبلاً دیده باشد. گارد در سرور است (مالک یا مدیرِ اعضا).
                */}
                {section.sendTour && canSignIn(person.memberState, false) && (
                  <DropdownMenuItem onSelect={() => run(() => assignToursAction([person.id]))} data-tour="people-menu-send-tour">
                    <Sparkles className="size-3.5" />
                    {tr("فرستادنِ راهنما")}
                  </DropdownMenuItem>
                )}
                {isOwner && canSignIn(person.memberState, false) && (
                  <DropdownMenuItem onSelect={() => run(() => startViewAsAction(person.id))} data-tour="people-menu-view-as">
                    <Eye className="size-3.5" />
                    {tr("دیدن به‌جای این کاربر")}
                  </DropdownMenuItem>
                )}
                {isOwner && person.isStaff && (
                  <DropdownMenuItem onSelect={() => onAccess(person)} data-tour="people-menu-permissions">
                    <KeyRound className="size-3.5" />
                    {tr("دسترسی‌ها")}
                  </DropdownMenuItem>
                )}
                {/*
                  ⚠️ جدا از فرمِ ویرایش، عمداً: با یک ذخیرهٔ اتفاقیِ فرم
                  نباید رمزِ کسی بی‌خبر عوض شود.
                */}
                {canManage && (
                  <DropdownMenuItem onSelect={() => setPasswordOpen(true)} data-tour="people-menu-password">
                    <Lock className="size-3.5" />
                    {person.hasPassword ? tr("تغییرِ رمزِ ورود") : tr("تعیینِ رمزِ ورود")}
                  </DropdownMenuItem>
                )}
                {section.supportsOffboarding && <DropdownMenuSeparator />}

                {section.supportsOffboarding && person.memberState !== 'active' && (
                  <DropdownMenuItem onSelect={() => run(() => setStateAction(person.id, 'active', section.role))} data-tour="people-menu-reactivate">
                    <RotateCcw className="size-3.5" />
                    {tr("بازفعال‌سازی")}
                  </DropdownMenuItem>
                )}
                {section.supportsOffboarding && person.memberState !== 'finance' && (
                  <DropdownMenuItem onSelect={() => run(() => setStateAction(person.id, 'finance', section.role))} data-tour="people-menu-former">
                    <Wallet className="size-3.5" />
                    {tr("عضو سابق (فقط مالی)")}
                  </DropdownMenuItem>
                )}
                {section.supportsOffboarding && person.memberState !== 'locked' && (
                  <DropdownMenuItem onSelect={() => run(() => setStateAction(person.id, 'locked', section.role))} data-tour="people-menu-lock">
                    <XCircle className="size-3.5" />
                    {tr("قطع کامل دسترسی")}
                  </DropdownMenuItem>
                )}

                {canDelete && <DropdownMenuSeparator />}
                {canDelete && (
                <DropdownMenuItem
                  variant="destructive"
                  data-tour="people-menu-delete"
                  onSelect={async () => {
                    if (await confirm({
                      title: tr('این کاربر حذف شود؟'),
                      description: tr('اگر سابقهٔ مالی/کاری داشته باشد، به‌جای حذف دسترسی‌اش قطع می‌شود.'),
                    })) run(() => removePersonAction(person.id, section.role));
                  }}
                >
                  <Trash2 className="size-3.5" />
                  {tr("حذف")}
                </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        <dl className="grid gap-1 text-xs text-muted-foreground" data-tour="people-card-contacts">
          {/*
            ۳.۱.۰ — دو ایمیل: شخصی (همان ایمیلِ ورود و اعلان) و شرکتی (خودکار از دفترِ
            دسترسی؛ با دادن یا بستنِ صندوق خودش عوض می‌شود). با هر دو می‌شود وارد شد.
          */}
          <div className="flex items-center gap-1.5">
            <Hint label={tr('ایمیلِ شخصی')}><Mail className="size-3 shrink-0" /></Hint>
            {/* کلیک = کپی (۲.۵۲.۰) */}
            <dd className="num min-w-0 truncate"><CopyText value={person.email} className="max-w-full truncate" /></dd>
          </div>
          {person.companyEmail && (
            <div className="flex items-center gap-1.5">
              <Hint label={tr('ایمیلِ شرکتی')}><Briefcase className="size-3 shrink-0" /></Hint>
              <dd className="num min-w-0 truncate"><CopyText value={person.companyEmail} className="max-w-full truncate" /></dd>
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <Phone className="size-3" />
            <dd className="num">{person.phone ? <CopyText value={person.phone} /> : '—'}</dd>
          </div>
          {section.supportsOffices && person.offices.length > 0 && (
            <div className="flex items-center gap-1.5">
              <Building2 className="size-3" />
              <dt>{person.offices.length > 1 ? tr('دفاتر') : tr('دفتر')}</dt>
              <dd>
                {person.offices.map((o) => o.name + (o.manages ? ' ★' : '')).join(tr('، '))}
              </dd>
            </div>
          )}
        </dl>

        {section.supportsTags && person.tags.length > 0 && (
          <div className="flex flex-wrap gap-1" data-tour="people-card-tags">
            {person.tags.map((t) => (
              <TagChip key={t.id} color={t.color}>{t.name}</TagChip>
            ))}
          </div>
        )}
      </CardContent>

      {/* تعیینِ رمز — فرمِ کوچکِ جدا. */}
      {passwordOpen && (
        <CardContent className="grid gap-2 border-t px-4 pt-3">
          <Label htmlFor={`pw-${person.id}`} className="text-xs">
            {tr("رمزِ تازه برای")} {person.name}
          </Label>
          <div className="flex flex-wrap items-center gap-2">
            <PasswordInput
              id={`pw-${person.id}`}
              autoComplete="new-password"
              minLength={10}
              className="h-8 max-w-56"
              placeholder={tr("دستِ‌کم ۱۰ نویسه")}
              onChange={(e) => { newPassword.current = e.target.value; }}
            />
            <Button
              size="sm"
              disabled={pending}
              onClick={() => startTransition(async () => {
                const result = await setPersonPasswordAction(person.id, newPassword.current);
                setPasswordState(result);
                // ⚠️ موفقیت هم توست می‌خواهد — پیش از این فرم بی‌صدا بسته می‌شد.
                if (result.message) {
                  setPasswordOpen(false);
                  onNotice(result.message, false);
                }
              })}
            >
              {tr("ذخیرهٔ رمز")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPasswordOpen(false)}>
              {tr("انصراف")}
            </Button>
          </div>
          {passwordState.error && (
            <p className="text-xs text-destructive">{tr(passwordState.error)}</p>
          )}
          {!person.hasPassword && !passwordState.error && (
            <p className="text-xs text-muted-foreground">
              {tr("این فرد هنوز رمزی ندارد و نمی‌تواند وارد شود.")}
            </p>
          )}
        </CardContent>
      )}
    </Card>
  );
}
