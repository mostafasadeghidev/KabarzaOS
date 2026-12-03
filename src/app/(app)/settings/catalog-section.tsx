'use client';

import { shortName } from '@/lib/short-name';
import { useActionState, useEffect, useState, useTransition } from 'react';
import { useFormStatus } from 'react-dom';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { SettingsState } from './_form/actions';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { IconButton } from '@/components/ui/icon-button';
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Table, TableActionsCell, TableActionsHead, TableBody, TableCell, TableHead, TableHeader,
  TableNumericCell, TableRow,
} from '@/components/ui/table';
import { Section } from '@/components/page-shell';
import { cn } from '@/lib/utils';
import { useActionToast, useToast } from '@/components/ui/toast';
import { useT } from '@/i18n/client';
import { useConfirm, type ConfirmOptions } from '@/components/ui/confirm';

/**
 * الگوی مشترکِ هر فهرستِ پایه: جدول + فرم در دیالوگ + حذف.
 *
 * ⚠️ چرا دیالوگ و نه فرمِ درجا: فرم پیش‌تر بالای جدول باز می‌شد و صفحه را
 * به اندازهٔ خودش پایین می‌راند؛ روی فهرست‌های بلند، جدول از دید بیرون
 * می‌رفت و کاربر نمی‌دانست چه چیزی را ویرایش می‌کند.
 *
 * ⚠️ یک جزءِ مشترک برای همهٔ فهرست‌ها، تا رفتارِ حذف و پیام‌های خطا
 * همه‌جا یکسان بماند.
 */

/**
 * ⚠️ `title` و `description` هم مثلِ `header` **کلیدِ ترجمه**اند، نه متنِ
 * نهایی: از راهِ پراپ می‌رسند و هرگز داخلِ `t()` نمی‌آیند، پس اگر فراخوان
 * ترجمه‌شان کند، در زمانِ ساختِ آرایه ترجمه می‌شوند — پیش از آنکه زبانِ
 * کاربر معلوم باشد.
 */
export interface Column<T> {
  /**
   * ⚠️ **کلیدِ ترجمه**، نه متنِ نهایی: خودِ جدول ترجمه‌اش می‌کند. اگر
   * فراخوان `t()` بزند، رشته در زمانِ ساختِ آرایه ترجمه می‌شود — پیش از
   * آنکه زبانِ کاربر معلوم باشد — و برای همه فارسی می‌ماند.
   */
  header: string;
  cell: (row: T) => React.ReactNode;
  numeric?: boolean;
  /** پهنای ستون (مثلاً `w-20`) — فقط در جدولِ `fixed` معنا دارد. */
  className?: string;
}

/** نامِ نمایشیِ ردیف برای توست — بیشترِ کاتالوگ‌ها `name` یا `title` یا `label` دارند. */
function rowName(row: object): string {
  const r = row as { name?: unknown; title?: unknown; label?: unknown };
  const v = r.name ?? r.title ?? r.label;
  return typeof v === 'string' ? v : '';
}

export function CatalogSection<T extends { id: number }>({
  title,
  description,
  rows,
  columns,
  saveAction,
  deleteAction,
  renderForm,
  addLabel,
  rowActions,
  canDelete,
  deleteConfirm,
  fixed = false,
  tour,
}: {
  title: string;
  description?: string;
  rows: T[];
  columns: Array<Column<T>>;
  saveAction: (prev: SettingsState, formData: FormData) => Promise<SettingsState>;
  deleteAction: (row: T) => Promise<SettingsState>;
  /** فرم برای ردیفِ در حالِ ویرایش، یا null برای افزودن. */
  renderForm: (editing: T | null) => React.ReactNode;
  addLabel: string;
  /** دکمه‌های اضافیِ هر ردیف (مثلاً «پیش‌فرض کن»). */
  rowActions?: (row: T) => React.ReactNode;
  /** ردیفی که حذف ندارد (مثلاً تگِ سیستمی) — دکمه اصلاً کشیده نمی‌شود (پورتِ «delete link hidden for protected»). */
  canDelete?: (row: T) => boolean;
  /** متنِ پنجرهٔ تأییدِ حذفِ هر ردیف (ترجمه‌شده) — پیش‌فرض «حذف شود؟». */
  deleteConfirm?: (row: T) => ConfirmOptions;
  /**
   * پهنای ثابتِ ستون‌ها. ⚠️ برای جدولی که محتوایش جا عوض می‌کند و خودِ جدول
   * سرِ جایش می‌ماند (تگ‌ها: پنج نوع در یک جا): با چیدمانِ خودکار هر نوع
   * پهنای ستون‌های خودش را می‌گرفت و با هر تعویض، سرستون‌ها جا عوض می‌کردند.
   */
  fixed?: boolean;
  /** نامِ این فهرست در راهنمای تعاملی (data-tour = settings-add-<نام> و …)؛ نبودن = «list». */
  tour?: string;
}) {
  const tr = useT();
  const { show } = useToast();
  const confirm = useConfirm();
  const t = useT();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<T | null>(null);
  const [pending, startTransition] = useTransition();
  const [state, formAction] = useActionState<SettingsState, FormData>(saveAction, {});
  useActionToast(state, { success: 'ذخیره شد.' });

  useEffect(() => {
    if (state.ok) { setOpen(false); setEditing(null); }
  }, [state]);

  return (
    <Section
      title={tr(title)}
      description={description ? tr(description) : undefined}
      actions={(
        <Button
          data-tour={`settings-add-${tour ?? 'list'}`}
          size="sm"
          onClick={() => { setEditing(null); setOpen(true); }}
        >
          <Plus className="size-4" />
          {tr(addLabel)}
        </Button>
      )}
    >

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-tour={`settings-form-${tour ?? 'list'}`} className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? tr('ویرایش') : tr(addLabel)}</DialogTitle>
          </DialogHeader>
          {/* key: با باز/بستهٔ دیالوگ، مقادیرِ پیش‌فرضِ فرم از نو خوانده شوند. */}
          <form key={editing?.id ?? 'new'} action={formAction} className="grid gap-3">
            {editing && <input type="hidden" name="id" value={editing.id} />}
            {renderForm(editing)}
            <DialogFooter>
              <Button data-tour="settings-form-cancel" type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>
                {tr("انصراف")}
              </Button>
              <SaveButton />
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {rows.length === 0 ? (
        <EmptyState title={t("موردی ثبت نشده")} />
      ) : (
        // ⚠️ `min-w` فقط در حالتِ ثابت: ستونِ نام باقیِ عرض را می‌گیرد و روی
        // موبایل به صفر می‌رسید؛ حالا جدول پیمایش می‌خورد و نام دیده می‌ماند.
        // ۳.۱۵.۱ — روی گوشی کارت (`stack`): کمینهٔ ۴۰rem فقط از md به بالا، وگرنه کارت‌ها هم ۶۴۰ پیکسل می‌شدند.
        <Table data-tour={`settings-table-${tour ?? 'list'}`} stack className={fixed ? 'md:min-w-[40rem] md:table-fixed' : undefined}>
          <TableHeader>
            <TableRow>
              {/*
                ⚠️ سرستونِ عددی هم `numeric` می‌گیرد؛ بدونِ آن سرستون
                `text-start` می‌ماند و در رابطِ چپ‌به‌راست، عدد و عنوانش به
                دو لبهٔ ستون می‌رفتند — همان چیزی که در ۱.۷۴.۰ همه‌جا اصلاح شد.
              */}
              {columns.map((c) => (
                <TableHead key={c.header} numeric={c.numeric} className={c.className}>{tr(c.header)}</TableHead>
              ))}
              {/* در حالتِ ثابت `w-px` یعنی یک پیکسل؛ پهنا باید صریح باشد. */}
              <TableActionsHead className={fixed ? (rowActions ? 'w-32' : 'w-24') : undefined} />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                {columns.map((c) => (c.numeric ? (
                  <TableNumericCell key={c.header}>{c.cell(row)}</TableNumericCell>
                ) : (
                  <TableCell key={c.header} className={cn(fixed && 'truncate')}>{c.cell(row)}</TableCell>
                )))}
                <TableActionsCell>
                  {rowActions?.(row)}
                  <IconButton
                    data-tour={`settings-edit-${tour ?? 'list'}`}
                    variant="ghost"
                    className="size-8"
                    label={t("ویرایش")}
                    onClick={() => { setEditing(row); setOpen(true); }}
                  >
                    <Pencil className="size-3.5" />
                  </IconButton>
                  {(canDelete?.(row) ?? true) && (
                    <IconButton
                      variant="ghost"
                      className="size-8 text-muted-foreground hover:text-destructive"
                      label={t("حذف")}
                      disabled={pending}
                      onClick={async () => {
                        // پورتِ `confirm('حذف شود؟')` ِ هر ردیفِ کاتالوگ — حذفِ یک‌کلیکی نه.
                        if (!(await confirm(deleteConfirm?.(row) ?? { title: t('حذف شود؟') }))) return;
                        startTransition(async () => {
                          const result = await deleteAction(row);
                          if (result.error) { show(t(result.error), 'error'); return; }
                          // پیامِ کلیِ «حذف شد.» با نامِ ردیف (۳.۲۵.۰)؛ پیامِ ویژهٔ اکشن (مثلاً «غیرفعال شد؛ تاریخچه‌اش ماند») دست نمی‌خورد.
                          const name = rowName(row);
                          const generic = !result.message || /^(\S+ )?حذف شد\.$/.test(result.message);
                          show(generic && name ? t('«{name}» حذف شد.', { name: shortName(name) }) : t(result.message ?? 'حذف شد.'), 'success');
                        });
                      }}
                    >
                      <Trash2 className="size-3.5" />
                    </IconButton>
                  )}
                </TableActionsCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Section>
  );
}

function SaveButton() {
  const { pending } = useFormStatus();
  const tr = useT();
  return <Button type="submit" size="sm" disabled={pending}>{pending ? <><Spinner />{tr('در حالِ ذخیره…')}</> : tr('ذخیره')}</Button>;
}
