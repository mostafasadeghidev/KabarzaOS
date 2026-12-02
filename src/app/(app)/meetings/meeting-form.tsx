'use client';

import { useFreshKey } from '@/hooks/use-fresh-key';
import { UserName } from '@/components/user-avatar';
import { useActionState, useEffect, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { loadCandidatesAction, saveMeetingAction, type MeetingFormState } from './_form/actions';
import type { Candidate } from '@/domain/meetings/attendees';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Input } from '@/components/ui/input';
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { Combobox } from '@/components/ui/combobox';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { useActionToast } from '@/components/ui/toast';
import { useT, useTimeZone } from '@/i18n/client';
import { formatForDateTimeInput } from '@/i18n/datetime';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Checkbox } from '@/components/ui/checkbox';
import { DateTimePicker } from '@/components/ui/date-picker';

export interface MeetingFormOptions {
  projects: Array<{ id: number; title: string }>;
  offices: Array<{ id: number; name: string }>;
}

export interface MeetingView {
  id: number;
  title: string;
  description: string;
  meetAt: Date | string;
  location: string;
  projectId: number | null;
  officeId: number | null;
  attendees: Array<{ userId: number; name: string }>;
}


/** `datetime-local` مقدارِ محلیِ **کاربر** می‌خواهد، نه ISO ِ UTC و نه منطقهٔ مرورگرِ اتفاقی. */
function toLocalInput(value: Date | string | null, tz: string): string {
  return formatForDateTimeInput(value, tz);
}

function SubmitButton({ isEdit }: { isEdit: boolean }) {
  const t = useT();
  const { pending } = useFormStatus();
  if (pending) return <Button type="submit" disabled><Spinner />{t("در حالِ ذخیره…")}</Button>;
  return <Button type="submit">{isEdit ? t('ذخیرهٔ جلسه') : t('ایجاد جلسه')}</Button>;
}

/**
 * فرمِ جلسه — `meetings/create-form.php`:
 * نوعِ جلسه (پروژه‌ای/عمومی) ← پروژه یا دفتر ← موضوع ← تاریخ و ساعت ←
 * مکان ← توضیحات ← دعوت‌شدگان.
 *
 * ⚠️ فهرستِ دعوت‌شدگان با تغییرِ پروژه/دفتر **از سرور** تازه می‌شود — قواعدش
 * (تیکِ پیش‌فرض، حذفِ عضوِ سابق، اختیاری‌بودنِ مدیران) در دامنه است.
 */
function MeetingFormBody({
  open,
  onOpenChange,
  meeting,
  options,
  canCreateGeneral = true,
  presetProject = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null یعنی جلسهٔ نو. */
  meeting: MeetingView | null;
  options: MeetingFormOptions;
  /** جلسهٔ عمومی فقط برای مالک/مدیرِ بخش و مدیرِ دفتر. */
  canCreateGeneral?: boolean;
  /**
   * پروژهٔ ازپیش‌انتخاب‌شده (۳.۲۱.۰) — فرم از تبِ «جلسه‌ها» ی صفحهٔ پروژه باز شده؛
   * نوع و پروژه قفل‌اند و فقط موضوع، زمان و دعوت‌شدگان پرسیده می‌شوند.
   */
  presetProject?: { id: number; title: string } | null;
}) {
  const tr = useT();
  const t = useT();
  const tz = useTimeZone();
  const [state, formAction] = useActionState<MeetingFormState, FormData>(saveMeetingAction, {});
  useActionToast(state, { success: 'ذخیره شد.' });
  const isEdit = meeting !== null;

  // ⚠️ جلسهٔ نو پیش‌فرض «مرتبط با پروژه» است (اولین گزینهٔ نسخهٔ قبلی)، تا کاربر
  // ناخواسته یک جلسهٔ عمومی با همهٔ اعضا نسازد.
  const [kind, setKind] = useState<'project' | 'general'>(
    meeting === null || meeting.projectId ? 'project' : 'general',
  );
  const initialProjectId = meeting?.projectId ?? (meeting === null ? presetProject?.id ?? null : null);
  const titleOf = (id: number | null) => (id === null ? ''
    : options.projects.find((p) => p.id === id)?.title ?? (presetProject?.id === id ? presetProject.title : ''));
  const [projectId, setProjectId] = useState<string>(initialProjectId ? String(initialProjectId) : '');
  const [project, setProject] = useState<{ id: number | null; label: string }>({
    id: initialProjectId,
    label: titleOf(initialProjectId),
  });
  const [officeId, setOfficeId] = useState<string>(meeting?.officeId ? String(meeting.officeId) : '');
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  /** با هر بار باز شدن یکی بالا می‌رود — کلیدِ ریستِ فرم. */
  const [formKey, setFormKey] = useState(0);
  const [checked, setChecked] = useState<Set<number>>(
    new Set(meeting?.attendees.map((a) => a.userId) ?? []),
  );

  /**
   * هر بار که مودال **باز می‌شود** فرم از نو مقدار می‌گیرد.
   *
   * ⚠️ `open` هم در وابستگی‌هاست، نه فقط `meeting`: برای جلسهٔ نو مقدارِ
   * `meeting` همیشه `null` است و افکت دوباره اجرا نمی‌شد — پس پروژه و
   * دعوت‌شدگانِ جلسهٔ **قبلی** در فرمِ «جلسهٔ جدید» باقی می‌ماندند و کاربر
   * ناخواسته همان را دوباره ثبت می‌کرد.
   */
  useEffect(() => {
    if (!open) return;
    setFormKey((n) => n + 1);
    setKind(meeting === null || meeting.projectId ? 'project' : 'general');
    setProjectId(initialProjectId ? String(initialProjectId) : '');
    // ⚠️ **متنِ** انتخابگر هم ریست می‌شود، نه فقط شناسه: بدونِ این، نامِ
    // پروژهٔ جلسهٔ قبلی در فیلد می‌ماند در حالی که شناسه خالی شده بود.
    setProject({ id: initialProjectId, label: titleOf(initialProjectId) });
    setOfficeId(meeting?.officeId ? String(meeting.officeId) : '');
    setChecked(new Set(meeting?.attendees.map((a) => a.userId) ?? []));
    setCandidates(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meeting, open, options.projects]);

  // فهرستِ دعوت‌شدگان با نوع/پروژه/دفتر عوض می‌شود.
  useEffect(() => {
    if (!open) return;
    if (kind === 'project' && !projectId) {
      setCandidates(null);
      return;
    }
    const pid = kind === 'project' ? Number(projectId) : null;
    const offices = kind === 'general' && officeId ? [Number(officeId)] : [];
    let alive = true;
    loadCandidatesAction(pid, offices).then((list) => {
      if (!alive) return;
      setCandidates(list);
      // در حالتِ ویرایش، تیک‌های ذخیره‌شده می‌مانند؛ در حالتِ نو، پیش‌فرضِ دامنه.
      if (!isEdit) setChecked(new Set(list.filter((c) => c.checked).map((c) => c.userId)));
    });
    return () => { alive = false; };
  }, [open, kind, projectId, officeId, isEdit]);

  useEffect(() => {
    if (state.ok) onOpenChange(false);
  }, [state, onOpenChange]);

  const toggle = (userId: number) =>
    setChecked((cur) => {
      const next = new Set(cur);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? tr('ویرایشِ جلسه') : tr('جلسهٔ جدید')}</DialogTitle>
          <DialogDescription>
            {tr("دعوت‌شدگان با نوعِ جلسه و پروژه/دفترِ انتخابی تعیین می‌شوند.")}
          </DialogDescription>
        </DialogHeader>

        {/* ⚠️ کلید شاملِ شمارندهٔ باز‌شدن است تا فیلدهای غیرکنترل‌شده (عنوان،
            تاریخ، مکان، توضیحات) هم در «جلسهٔ جدیدِ» بعدی خالی باشند. */}
        <form key={`${meeting?.id ?? 'new'}-${formKey}`} action={formAction} className="grid gap-3">
          {isEdit && <input type="hidden" name="meetingId" value={meeting.id} />}

          <Field data-tour="meetings-form-kind">
            <FieldLabel htmlFor="m-kind">{t("نوع جلسه")}</FieldLabel>
            {/* ⚠️ نوع و پروژه/دفتر پس از ساخت عوض نمی‌شوند (پورتِ `Meetings::update()`) —
                سرور هم آن‌ها را نادیده می‌گیرد؛ اینجا فقط قفل نشان داده می‌شود. */}
            <NativeSelect
              id="m-kind"
              containerClassName="w-full"
              value={kind}
              disabled={isEdit || presetProject !== null}
              onChange={(e) => setKind(e.target.value as 'project' | 'general')}
            >
              <NativeSelectOption value="project">{t("مرتبط با پروژه")}</NativeSelectOption>
              {(canCreateGeneral || kind === 'general') && (
                <NativeSelectOption value="general">{t("عمومی / تیمی (بدون پروژه)")}</NativeSelectOption>
              )}
            </NativeSelect>
            {isEdit && (
              <FieldDescription>
                {tr("نوعِ جلسه و پروژه/دفترِ آن پس از ساخت تغییر نمی‌کند.")}
              </FieldDescription>
            )}
          </Field>

          {kind === 'project' ? (
            <Field data-tour="meetings-form-scope">
              <FieldLabel htmlFor="m-project">{t("پروژه")}</FieldLabel>
              {/*
                ⚠️ جستجوی زنده، نه فهرستِ کشویی: تیمِ واقعی ده‌ها پروژه دارد و
                پیمایشِ یک select ِ بلند عملاً غیرقابلِ استفاده است.
                فهرستِ دعوت‌شدگان هم با تغییرِ همین مقدار تازه می‌شود.
              */}
              {/*
                ⚠️ **متنِ** انتخابگر هم state ِ خودش را دارد، نه فقط شناسه.
                پیش از این برچسب هر بار از روی `projectId` بازساخته می‌شد؛
                تایپ‌کردن اول شناسه را باطل می‌کرد (`id: null`) و بلافاصله
                برچسب به رشتهٔ خالی برمی‌گشت — یعنی فیلد عملاً قفل بود و
                هیچ حرفی داخلش نمی‌ماند.
              */}
              <Combobox
                id="m-project"
                name="projectId"
                options={options.projects.map((p) => ({ value: p.id, label: p.title }))}
                value={project}
                onChange={(next) => {
                  setProject(next);
                  setProjectId(next.id ? String(next.id) : '');
                }}
                placeholder={t("نامِ پروژه را تایپ کنید…")}
                disabled={isEdit || presetProject !== null}
              />
            </Field>
          ) : (
            <Field data-tour="meetings-form-scope">
              <FieldLabel htmlFor="m-office">{t("دفتر (برای جلسهٔ عمومی)")}</FieldLabel>
              <NativeSelect
                id="m-office"
                name="officeId"
                containerClassName="w-full"
                value={officeId}
                disabled={isEdit}
                onChange={(e) => setOfficeId(e.target.value)}
              >
                <NativeSelectOption value="">{t("همهٔ دفاتر")}</NativeSelectOption>
                {options.offices.map((o) => (
                  <NativeSelectOption key={o.id} value={o.id}>{o.name}</NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          )}

          <Field data-tour="meetings-form-title">
            <FieldLabel htmlFor="m-title">{t("موضوع جلسه")}</FieldLabel>
            <Input
              id="m-title"
              name="title"
              defaultValue={state.values?.title ?? meeting?.title ?? ''}
              placeholder={t("مثلاً: بررسی پیشرفت پروژه")}
              required
            />
            {state.fieldErrors?.title && (
              <FieldError>{tr(state.fieldErrors.title)}</FieldError>
            )}
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field data-tour="meetings-form-when">
              <FieldLabel htmlFor="m-at">{t("تاریخ و ساعت")}</FieldLabel>
              <DateTimePicker
                id="m-at"
                name="meetAt"
                defaultValue={state.values?.meetAt ?? toLocalInput(meeting?.meetAt ?? null, tz)}
                required
              />
              {state.fieldErrors?.meetAt && (
                <FieldError>{tr(state.fieldErrors.meetAt)}</FieldError>
              )}
            </Field>

            <Field data-tour="meetings-form-location">
              <FieldLabel htmlFor="m-loc">{t("مکان")}</FieldLabel>
              <Input
                id="m-loc"
                name="location"
                defaultValue={state.values?.location ?? meeting?.location ?? ''}
                placeholder={t("مثلاً: meet.google.com/…")}
              />
            </Field>
          </div>

          <Field data-tour="meetings-form-desc">
            <FieldLabel htmlFor="m-desc">{t("توضیحات (اختیاری)")}</FieldLabel>
            <Textarea
              id="m-desc"
              name="description"
              rows={2}
              defaultValue={state.values?.description ?? meeting?.description ?? ''}
            />
          </Field>

          <FieldSet variant="box" data-tour="meetings-form-attendees">
            <FieldLegend>{t("دعوت‌شدگان")}</FieldLegend>
            {candidates === null ? (
              <p className="text-xs text-muted-foreground">
                {tr("برای انتخابِ دعوت‌شدگان، ابتدا پروژه (یا نوعِ جلسه) را مشخص کنید.")}
              </p>
            ) : candidates.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("فرد قابلِ دعوتی یافت نشد.")}</p>
            ) : (
              <>
                <div className="flex gap-2 text-xs">
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    className="px-0 text-muted-foreground"
                    onClick={() => setChecked(new Set(candidates.map((c) => c.userId)))}
                  >
                    {tr("انتخاب همه")}
                  </Button>
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    className="px-0 text-muted-foreground"
                    onClick={() => setChecked(new Set())}
                  >
                    {tr("هیچ‌کدام")}
                  </Button>
                </div>
                <div className="grid gap-1">
                  {candidates.map((c) => (
                    <label key={c.userId} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        name="attendees"
                        value={String(c.userId)}
                        checked={checked.has(c.userId)}
                        onCheckedChange={() => toggle(c.userId)}
                      />
                      <UserName userId={c.userId} name={c.name} />
                      {/* ⚠️ `sub` کلیدِ ترجمه است: یا نامِ تگ (که خودش
                          ترجمه‌شده می‌آید) یا یکی از سه واژهٔ ثابتِ
                          `meetingCandidates`. خام چاپ‌کردنش همان سه واژه را
                          در هر زبانی فارسی نگه می‌داشت. */}
                      <span className="text-xs text-muted-foreground">({tr(c.sub)})</span>
                    </label>
                  ))}
                </div>
              </>
            )}
          </FieldSet>


          <DialogFooter data-tour="meetings-form-save">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {tr("انصراف")}
            </Button>
            <SubmitButton isEdit={isEdit} />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * ⚠️ بدنه با هر بار باز شدن از نو ساخته می‌شود (`useFreshKey`، ۲.۱۷.۱) — تغییرِ
 * ذخیره‌نشده با بستنِ پنجره دور ریخته می‌شود، نه اینکه دفعهٔ بعد سرِ جایش بماند.
 */
export function MeetingForm(props: Parameters<typeof MeetingFormBody>[0]) {
  const key = useFreshKey(props.open);
  return <MeetingFormBody key={key} {...props} />;
}
