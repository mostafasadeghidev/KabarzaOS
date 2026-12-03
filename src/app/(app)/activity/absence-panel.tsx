'use client';

import { UserAvatar } from '@/components/user-avatar';
import { useActionState, useTransition } from 'react';
import { useFormStatus } from 'react-dom';
import { Trash2 } from 'lucide-react';
import {
  deleteAbsenceAction, saveAbsenceAction, type AbsenceState,
} from './_form/absence-actions';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { Field, FieldLabel } from '@/components/ui/field';
import { Table, TableActionsCell, TableActionsHead, TableBody, TableCell, TableHead, TableHeader, TableDateCell, TableNumericCell, TableRow } from '@/components/ui/table';
import { useActionToast, useResultToast } from '@/components/ui/toast';
import { useT } from '@/i18n/client';
import { useConfirm } from '@/components/ui/confirm';
import { NativeSelectOption } from '@/components/ui/native-select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { DatePicker } from '@/components/ui/date-picker';
import { Section, SectionHeader } from '@/components/page-shell';

export interface MyAbsence {
  id: number;
  fromDate: string;
  toDate: string;
  note: string;
}

export interface AbsencePanelData {
  /** مرخصی‌های خودِ کاربر — گذشته و آینده. */
  mine: MyAbsence[];
  /** اعضایی که می‌شود برایشان ثبت کرد؛ یک نفره یعنی فقط خودش. */
  targets: Array<{ id: number; name: string }>;
  meId: number;
  today: string;
  /** عنوانِ فهرست — روی پروفایلِ عضو «مرخصی‌های عضو» است، نه «مرخصی‌های من». */
  listTitle?: string;
}

function Submit() {
  const tr = useT();
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" disabled={pending}>
      {pending ? <><Spinner />{tr('در حالِ ذخیره…')}</> : tr('ثبتِ مرخصی')}
    </Button>
  );
}

/**
 * ثبت و حذفِ مرخصیِ موردی — پورتِ فرم‌های `handle_add_absence` /
 * `handle_manager_add_absence` نسخهٔ قبلی.
 *
 * ⚠️ انتخابگرِ «برای چه کسی» فقط وقتی دیده می‌شود که کاربر واقعاً بیش از
 * خودش را مدیریت کند؛ فهرستِ تک‌نفره فقط جای فرم را می‌گیرد. سرور در هر حال
 * دوباره بررسی می‌کند.
 */
export function AbsencePanel({ data }: { data: AbsencePanelData }) {
  const tr = useT();
  const confirm = useConfirm();
  const toastResult = useResultToast();
  const [state, formAction] = useActionState(saveAbsenceAction, {} as AbsenceState);
  useActionToast(state);
  const [pending, startTransition] = useTransition();
  const canPickPerson = data.targets.length > 1;

  return (
    <div className="grid gap-4">
      <form action={formAction} className="grid gap-3 rounded-xl border bg-card p-3">
        <SectionHeader as="h3" title={tr('ثبتِ مرخصی')} />

        <div className="grid gap-3 @md/main:grid-cols-4">
          {canPickPerson ? (
            <Field>
              <FieldLabel htmlFor="a-user">{tr('برای')}</FieldLabel>
              <SearchableSelect
                id="a-user"
                name="userId"
                defaultValue={data.meId}
                renderMedia={(v) => (
                  <UserAvatar userId={Number(v)} name={data.targets.find((p) => String(p.id) === v)?.name} size="xs" />
                )}
              >
                {data.targets.map((p) => (
                  <NativeSelectOption key={p.id} value={p.id}>
                    {p.id === data.meId ? tr('خودم') : p.name}
                  </NativeSelectOption>
                ))}
              </SearchableSelect>
            </Field>
          ) : (
            <input type="hidden" name="userId" value={data.meId} />
          )}

          <Field>
            <FieldLabel htmlFor="a-from">{tr('از تاریخ')}</FieldLabel>
            <DatePicker id="a-from" name="from" defaultValue={data.today} required />
          </Field>
          <Field>
            <FieldLabel htmlFor="a-to">{tr('تا تاریخ')}</FieldLabel>
            <DatePicker id="a-to" name="to" defaultValue={data.today} required />
          </Field>
          <Field>
            <FieldLabel htmlFor="a-note">{tr('توضیح (اختیاری)')}</FieldLabel>
            <Input id="a-note" name="note" placeholder={tr('سفر، بیماری…')} />
          </Field>
        </div>

        {/* ⚠️ ادغام رفتارِ عمدی است، نه خطا — کاربر باید بداند چرا دو ردیف یکی شد. */}
        <p className="text-xs text-muted-foreground">
          {tr('بازه‌ای که با مرخصیِ موجود همپوشانی یا هم‌مرزی داشته باشد، با آن یکی می‌شود.')}
        </p>

        <div className="flex items-center gap-3">
          <Submit />
          {state.message && <span className="text-sm text-muted-foreground">{tr(state.message)}</span>}
        </div>
      </form>

      <Section title={tr(data.listTitle ?? 'مرخصی‌های من')}>
        {data.mine.length === 0 ? (
          // ⚠️ یک خطِ متن، مثلِ بخش‌های کناری‌اش — نه جعبهٔ خالیِ بزرگ. و «ثبت نکرده‌اید»
          // فقط وقتی فهرست مالِ خودِ کاربر است؛ روی صفحهٔ عضوِ دیگر غلط بود.
          <p className="text-sm text-muted-foreground">
            {data.listTitle ? tr('مرخصی‌ای ثبت نشده.') : tr('مرخصی‌ای ثبت نکرده‌اید')}
          </p>
        ) : (
          // ۳.۱۵.۱ — روی گوشی هر مرخصی یک کارت.
          <Table stack>
            <TableHeader>
              <TableRow>
                <TableHead>{tr('از')}</TableHead>
                <TableHead>{tr('تا')}</TableHead>
                <TableHead>{tr('توضیح')}</TableHead>
                <TableActionsHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.mine.map((a) => (
                <TableRow key={a.id}>
                  <TableDateCell data-label={tr('از')}>{a.fromDate}</TableDateCell>
                  <TableDateCell data-label={tr('تا')}>{a.toDate}</TableDateCell>
                  <TableCell data-label={tr('توضیح')}>{a.note || '—'}</TableCell>
                  <TableActionsCell>
                      <IconButton
                        variant="ghost"
                        className="size-8 text-muted-foreground hover:text-destructive"
                        label={tr('حذف')}
                        disabled={pending}
                        onClick={async () => {
                          if (await confirm({ title: tr('این مرخصی حذف شود؟') })) {
                            startTransition(async () => {
                              const r = await deleteAbsenceAction(a.id);
                              // بازهٔ مرخصی در پیام (۳.۲۵.۰) — «مرخصی حذف شد» نمی‌گفت کدام.
                              toastResult(r.error ? r : { ok: true }, tr('مرخصیِ {from} تا {to} حذف شد.', { from: `⁦${a.fromDate}⁩`, to: `⁦${a.toDate}⁩` }));
                            });
                          }
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </IconButton>
                  </TableActionsCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>
    </div>
  );
}
