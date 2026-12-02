'use client';

/**
 * انتخابگرِ تاریخ — ترکیبِ رسمیِ shadcn: Popover + Calendar + Button.
 *
 * ⚠️ قراردادِ فرم عوض نمی‌شود: مقدار همان رشتهٔ `yyyy-mm-dd` است که
 * `<input type="date">` می‌فرستاد، در یک `<input type="hidden" name>`. پس هیچ
 * اکشنِ سرور یا فیلترِ GET دست نمی‌خورد.
 *
 * ⚠️ `required` روی input ِ پنهان بی‌اثر است (مرورگر فیلدِ hidden را اعتبارسنجی
 * نمی‌کند). یک input ِ نامرئی و **بی‌نام** روی دکمه همان جلوگیری از ارسالِ
 * خالی را نگه می‌دارد و پیامِ مرورگر کنارِ خودِ فیلد ظاهر می‌شود.
 *
 * ⚠️ تقویم میلادی می‌ماند، با نامِ ماه و روزِ هفته به زبانِ کاربر: همهٔ تاریخ‌های
 * اپ میلادی نمایش داده می‌شوند و تقویمِ دیگری در انتخابگر، تاریخِ انتخاب‌شده را
 * با تاریخِ نمایش‌داده ناهمخوان می‌کرد. ارقام لاتین‌اند (R-I18N-07).
 */

import * as React from 'react';
import { CalendarIcon } from 'lucide-react';
import { arSA, ckb, de, enUS, es, faIR, fr, pt, tr as trTR } from 'react-day-picker/locale';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { useDirection } from '@/components/ui/direction';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useLocale } from '@/i18n/client';
import { cn } from '@/lib/utils';

const DAY_PICKER_LOCALES = { fa: faIR, ar: arSA, ckb, en: enUS, de, es, fr, pt, tr: trTR };

/**
 * برچسبِ BCP-47 برای نامِ ماه در فهرستِ کشویی — با تقویمِ **میلادی** اجباری.
 *
 * ⚠️ `-u-ca-gregory` اختیاری نیست: مرورگر برای `fa-IR` تقویمِ پیش‌فرض را
 * خورشیدی می‌گیرد (و برای بعضی زبان‌های عربی قمری). بدونِ آن، سرِ تقویم
 * «شهریور» می‌نوشت در حالی که خانه‌های زیرش روزهای سپتامبر بودند.
 */
const LOCALE_TAGS: Record<string, string> = {
  fa: 'fa-IR-u-ca-gregory', ar: 'ar-u-ca-gregory', ckb: 'ckb-u-ca-gregory', en: 'en-US-u-ca-gregory',
  de: 'de-DE-u-ca-gregory', es: 'es-ES-u-ca-gregory', fr: 'fr-FR-u-ca-gregory', pt: 'pt-PT-u-ca-gregory',
  tr: 'tr-TR-u-ca-gregory',
};

/** تاریخِ محلی ← `yyyy-mm-dd`. ⚠️ نه `toISOString`: آن UTC است و روز را جابه‌جا می‌کند. */
function toIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function fromIso(value: string | null | undefined): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
}

export interface DatePickerProps {
  id?: string;
  name?: string;
  /** کنترل‌شده — `yyyy-mm-dd` یا رشتهٔ خالی. */
  value?: string;
  /** کنترل‌نشده — مقدارِ آغازین. */
  defaultValue?: string;
  onChange?: (value: string) => void;
  required?: boolean;
  /** کمینه/بیشینهٔ مجاز — `yyyy-mm-dd`. */
  min?: string;
  max?: string;
  disabled?: boolean;
  placeholder?: string;
  size?: 'sm' | 'default';
  /** کلاسِ پوسته — پهنا (مثلِ `w-36`) اینجا می‌نشیند. */
  className?: string;
  'aria-label'?: string;
}

export function DatePicker({
  id,
  name,
  value,
  defaultValue,
  onChange,
  required,
  min,
  max,
  disabled,
  placeholder,
  size = 'default',
  className,
  'aria-label': ariaLabel,
}: DatePickerProps) {
  const locale = useLocale();
  const dir = useDirection();
  const controlled = value !== undefined;
  const [inner, setInner] = React.useState(defaultValue ?? '');
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement>(null);

  // مقدارِ آغازینِ تازه (مثلاً مقدارِ برگشتی پس از خطای فرم) جایگزین می‌شود.
  React.useEffect(() => {
    if (!controlled) setInner(defaultValue ?? '');
  }, [controlled, defaultValue]);

  /**
   * ⚠️ فرمِ کنترل‌نشده پس از اکشنِ موفق `reset` می‌شود (React 19). input ِ
   * بومی خودش به مقدارِ آغازین برمی‌گشت؛ این state باید صریحاً برگردد.
   */
  React.useEffect(() => {
    const form = triggerRef.current?.form;
    if (!form || controlled) return;
    const onReset = () => setInner(defaultValue ?? '');
    form.addEventListener('reset', onReset);
    return () => form.removeEventListener('reset', onReset);
  }, [controlled, defaultValue]);

  const current = (controlled ? value : inner) ?? '';
  const selected = fromIso(current);
  const minDate = fromIso(min);
  const maxDate = fromIso(max);
  const disabledDays = [
    ...(minDate ? [{ before: minDate }] : []),
    ...(maxDate ? [{ after: maxDate }] : []),
  ];
  const year = new Date().getFullYear();

  const pick = (day: Date | undefined) => {
    const iso = day ? toIso(day) : '';
    if (!controlled) setInner(iso);
    onChange?.(iso);
    setOpen(false);
  };

  return (
    <div className={cn('relative w-full', className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            ref={triggerRef}
            id={id}
            type="button"
            variant="outline"
            size={size}
            disabled={disabled}
            aria-label={ariaLabel}
            // `border-input`: همان مرزِ فیلدها و انتخابگرها (DESIGN.md §۷)، نه مرزِ کم‌رنگ‌ترِ دکمهٔ outline.
            className={cn('w-full justify-between border-input font-normal', !current && 'text-muted-foreground')}
          >
            <span className={cn('truncate', current && 'num')}>{current || placeholder || '—'}</span>
            <CalendarIcon className="opacity-60" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto overflow-hidden p-0" align="start">
          <Calendar
            mode="single"
            selected={selected}
            defaultMonth={selected ?? minDate}
            onSelect={pick}
            captionLayout="dropdown"
            startMonth={new Date(year - 10, 0)}
            endMonth={new Date(year + 5, 11)}
            dir={dir}
            locale={DAY_PICKER_LOCALES[locale as keyof typeof DAY_PICKER_LOCALES] ?? enUS}
            disabled={disabledDays.length > 0 ? disabledDays : undefined}
            formatters={{
              formatMonthDropdown: (d) => d.toLocaleString(LOCALE_TAGS[locale] ?? 'en-US-u-ca-gregory', { month: 'short' }),
            }}
          />
        </PopoverContent>
      </Popover>
      {name && <input type="hidden" name={name} value={current} />}
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={current}
          onChange={() => {}}
          className="pointer-events-none absolute inset-0 opacity-0"
        />
      )}
    </div>
  );
}

function splitDateTime(value: string | undefined): { date: string; time: string } {
  return {
    date: value?.slice(0, 10) ?? '',
    time: value && value.length >= 16 ? value.slice(11, 16) : '',
  };
}

/**
 * تاریخ + ساعت — جایگزینِ `datetime-local`، به همان شکلِ نمونهٔ shadcn:
 * انتخابگرِ تاریخ کنارِ `Input type="time"`.
 * ⚠️ مقدار همان `yyyy-MM-ddTHH:mm` است که فیلدِ بومی می‌فرستاد.
 */
export function DateTimePicker({
  id,
  name,
  defaultValue,
  required,
  disabled,
  className,
}: {
  id?: string;
  name?: string;
  defaultValue?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const [parts, setParts] = React.useState(() => splitDateTime(defaultValue));
  const timeRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setParts(splitDateTime(defaultValue));
  }, [defaultValue]);

  React.useEffect(() => {
    const form = timeRef.current?.form;
    if (!form) return;
    const onReset = () => setParts(splitDateTime(defaultValue));
    form.addEventListener('reset', onReset);
    return () => form.removeEventListener('reset', onReset);
  }, [defaultValue]);

  const combined = parts.date && parts.time ? `${parts.date}T${parts.time}` : '';

  return (
    <div className={cn('flex gap-2', className)}>
      <DatePicker
        id={id}
        value={parts.date}
        onChange={(date) => setParts((p) => ({ ...p, date }))}
        required={required}
        disabled={disabled}
        className="min-w-0 flex-1"
      />
      <Input
        ref={timeRef}
        type="time"
        value={parts.time}
        onChange={(e) => setParts((p) => ({ ...p, time: e.target.value }))}
        required={required}
        disabled={disabled}
        className="num w-28 shrink-0 appearance-none bg-transparent [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-calendar-picker-indicator]:appearance-none"
      />
      {name && <input type="hidden" name={name} value={combined} />}
    </div>
  );
}

export interface DateRangeValue {
  /** `yyyy-mm-dd` یا خالی. */
  from: string;
  to: string;
}

export interface DateRangePreset {
  key: string;
  label: string;
  /** هنگامِ کلیک حساب می‌شود، نه هنگامِ رندر — صفحه‌ای که از دیروز باز مانده «امروز» را درست بگیرد. */
  range: () => DateRangeValue;
}

/**
 * انتخابگرِ بازهٔ تاریخ — Calendar ِ shadcn در حالتِ `range`، با میان‌بُرها (مثلاً
 * «این هفته»، «این ماه») بالای همان تقویم.
 *
 * ⚠️ بازه با **دو کلیک** ثبت می‌شود و تا کلیکِ دوم به `onChange` نمی‌رسد: فیلتر
 * با بازهٔ نیمه اعمال نمی‌شود و جدول با کلیکِ اول نمی‌پرد. ترتیبِ کلیک مهم
 * نیست — تاریخِ کوچک‌تر «از» می‌شود؛ دو کلیک روی یک روز یعنی همان یک روز.
 *
 * ⚠️ `name` نمی‌گیرد: برای فیلترهای سمتِ کلاینت است، نه فرم.
 */
export function DateRangePicker({
  value,
  onChange,
  presets = [],
  weekStartsOn,
  placeholder,
  size = 'default',
  className,
  'aria-label': ariaLabel,
}: {
  value: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
  presets?: DateRangePreset[];
  /** ۰ = یکشنبه … ۶ = شنبه — قراردادِ react-day-picker، نه تنظیماتِ اپ. */
  weekStartsOn?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  placeholder?: string;
  size?: 'sm' | 'default';
  className?: string;
  'aria-label'?: string;
}) {
  const locale = useLocale();
  const dir = useDirection();
  const [open, setOpen] = React.useState(false);
  /** سرِ اولِ بازه تا وقتی سرِ دوم انتخاب نشده. */
  const [first, setFirst] = React.useState('');
  const year = new Date().getFullYear();

  const commit = (next: DateRangeValue) => {
    onChange(next);
    setFirst('');
    setOpen(false);
  };

  const onDay = (day: Date) => {
    const iso = toIso(day);
    if (first === '') {
      setFirst(iso);
      return;
    }
    commit(iso < first ? { from: iso, to: first } : { from: first, to: iso });
  };

  const shown = first !== '' ? { from: first, to: '' } : value;
  const label = value.from && value.to
    ? value.from === value.to ? value.from : `${value.from} – ${value.to}`
    : '';

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setFirst('');
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size={size}
          aria-label={ariaLabel}
          className={cn('justify-between font-normal', !label && 'text-muted-foreground', className)}
        >
          <span className={cn('truncate', label && 'num')}>{label || placeholder || '—'}</span>
          <CalendarIcon className="opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto overflow-hidden p-0" align="start">
        {presets.length > 0 && (
          <div className="flex flex-wrap gap-1 border-b p-2">
            {presets.map((preset) => {
              const range = preset.range();
              const active = range.from === value.from && range.to === value.to;
              return (
                <Button
                  key={preset.key}
                  type="button"
                  size="sm"
                  variant={active ? 'secondary' : 'ghost'}
                  className="h-7 px-2.5 text-xs"
                  onClick={() => commit(range)}
                >
                  {preset.label}
                </Button>
              );
            })}
          </div>
        )}
        <Calendar
          mode="range"
          selected={{ from: fromIso(shown.from), to: fromIso(shown.to) }}
          onSelect={(_range, day) => onDay(day)}
          defaultMonth={fromIso(value.to) ?? fromIso(value.from)}
          captionLayout="dropdown"
          startMonth={new Date(year - 10, 0)}
          endMonth={new Date(year + 5, 11)}
          weekStartsOn={weekStartsOn}
          dir={dir}
          locale={DAY_PICKER_LOCALES[locale as keyof typeof DAY_PICKER_LOCALES] ?? enUS}
          formatters={{
            formatMonthDropdown: (d) => d.toLocaleString(LOCALE_TAGS[locale] ?? 'en-US-u-ca-gregory', { month: 'short' }),
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/**
 * ددلاین با شروعِ اختیاری (۳.۲۳.۰) — یک فیلد، دو حالت در همان تقویم:
 *  · «فقط ددلاین»: یک کلیک = پایان، مثلِ DatePicker.
 *  · «شروع و پایان»: کلیکِ اول شروع، کلیکِ دوم پایان (ترتیب مهم نیست).
 *
 * ⚠️ دو input ِ پنهان (`startName`/`endName`) — قراردادِ فرم همان `yyyy-mm-dd` است.
 * شروعِ بی‌پایان معنا ندارد: «فقط ددلاین» شروع را پاک می‌کند.
 * ⚠️ مثلِ DatePicker با `reset` ِ فرم (React 19 پس از اکشنِ موفق) به مقدارِ آغازین برمی‌گردد.
 */
export function DeadlinePicker({
  id,
  startName,
  endName,
  defaultStart = '',
  defaultEnd = '',
  labels,
  onChange,
  size = 'default',
  compact = false,
  overdue = false,
  disabled,
  'aria-label': ariaLabel,
  className,
}: {
  id?: string;
  /** بی نام = بیرون از فرم (ویرایشِ درجا با `onChange`). */
  startName?: string;
  endName?: string;
  defaultStart?: string;
  defaultEnd?: string;
  /** متن‌ها ترجمه‌شده از بیرون می‌آیند تا این جزءِ پایه به i18n وابسته نباشد. */
  labels: { single: string; range: string; pickStart: string; pickEnd: string; clear: string };
  /** هر انتخابِ کامل (تک‌روز، بازه یا پاک‌کردن) — برای ذخیرهٔ درجا در فهرست. */
  onChange?: (value: { start: string; end: string }) => void;
  size?: 'sm' | 'default';
  /** نمای کوتاه برای ستونِ باریک: سالِ جاری نوشته نمی‌شود. */
  compact?: boolean;
  /** ددلاینِ گذشته — متن قرمز می‌شود. */
  overdue?: boolean;
  disabled?: boolean;
  'aria-label'?: string;
  className?: string;
}) {
  const locale = useLocale();
  const dir = useDirection();
  const initial = () => ({ start: defaultEnd ? defaultStart : '', end: defaultEnd });
  const [value, setValue] = React.useState(initial);
  const [mode, setMode] = React.useState<'single' | 'range'>(defaultStart && defaultEnd ? 'range' : 'single');
  const [first, setFirst] = React.useState('');
  /** روزِ زیرِ نشانگر پس از کلیکِ اول — پیش‌نمایشِ بازه پیش از کلیکِ دوم. */
  const [hover, setHover] = React.useState('');
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const year = new Date().getFullYear();

  React.useEffect(() => {
    setValue(initial());
    setMode(defaultStart && defaultEnd ? 'range' : 'single');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultStart, defaultEnd]);

  React.useEffect(() => {
    const form = triggerRef.current?.form;
    if (!form) return;
    const onReset = () => { setValue(initial()); setMode(defaultStart && defaultEnd ? 'range' : 'single'); };
    form.addEventListener('reset', onReset);
    return () => form.removeEventListener('reset', onReset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultStart, defaultEnd]);

  const close = () => { setFirst(''); setHover(''); setOpen(false); };
  const commit = (next: { start: string; end: string }) => {
    setValue(next);
    if (next.start !== value.start || next.end !== value.end) onChange?.(next);
  };
  const onDay = (day: Date) => {
    const iso = toIso(day);
    if (mode === 'single') {
      commit({ start: '', end: iso });
      close();
      return;
    }
    if (first === '') { setFirst(iso); return; }
    // دو کلیک روی یک روز = همان یک روز، بی شروعِ جدا.
    if (iso === first) commit({ start: '', end: iso });
    else commit(iso < first ? { start: iso, end: first } : { start: first, end: iso });
    close();
  };

  /** نمای کوتاه: تاریخِ سالِ جاری بی سال («12-18»)؛ سالِ دیگر کامل. */
  const thisYear = String(year);
  const short = (iso: string) => (compact && iso.startsWith(`${thisYear}-`) ? iso.slice(5) : iso);
  const label = value.end ? (value.start ? `${value.start} – ${value.end}` : value.end) : '';
  const lang = DAY_PICKER_LOCALES[locale as keyof typeof DAY_PICKER_LOCALES] ?? enUS;
  const common = {
    captionLayout: 'dropdown' as const,
    startMonth: new Date(year - 10, 0),
    endMonth: new Date(year + 5, 11),
    dir,
    locale: lang,
    defaultMonth: fromIso(value.end) ?? fromIso(value.start),
    formatters: {
      formatMonthDropdown: (d: Date) => d.toLocaleString(LOCALE_TAGS[locale] ?? 'en-US-u-ca-gregory', { month: 'short' }),
    },
  };

  return (
    <div className={cn('relative w-full', className)}>
      <Popover open={open} onOpenChange={(next) => { setOpen(next); if (!next) { setFirst(''); setHover(''); } }}>
        <PopoverTrigger asChild>
          <Button
            ref={triggerRef}
            id={id}
            type="button"
            variant="outline"
            size={size}
            disabled={disabled}
            aria-label={ariaLabel ? (label ? `${ariaLabel}: ${label}` : ariaLabel) : undefined}
            title={label || undefined}
            className={cn(
              'w-full justify-between border-input font-normal',
              !label && 'text-muted-foreground',
              overdue && label && 'text-destructive',
            )}
          >
            {/* ⚠️ دو span در جهتِ متن، نه رشتهٔ «a – b»: در RTL ترتیبِ دو تاریخ برعکس دیده می‌شد. */}
            {value.end ? (
              <bdi className="flex min-w-0 items-center gap-1 truncate">
                {value.start && <><span className="num">{short(value.start)}</span><span className="opacity-50">–</span></>}
                <span className="num">{short(value.end)}</span>
              </bdi>
            ) : <span>—</span>}
            <CalendarIcon className="shrink-0 opacity-60" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto overflow-hidden p-0" align="start">
          {/*
            کلیدِ دوحالته (segmented): ظرفِ خاکستری و گزینهٔ فعال روی سطحِ سفید با سایه —
            دو متنِ ساده کنارِ هم دکمه به نظر نمی‌رسیدند.
          */}
          <div className="border-b p-2">
            <div role="radiogroup" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
              {(['single', 'range'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  className={cn(
                    'h-7 cursor-pointer rounded-md px-3 text-xs font-medium transition-colors',
                    'focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
                    mode === m
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-background/60 hover:text-foreground',
                  )}
                  onClick={() => {
                    setMode(m);
                    setFirst('');
                    // «فقط ددلاین» شروع را برمی‌دارد و پایان را نگه می‌دارد.
                    if (m === 'single' && value.start) commit({ start: '', end: value.end });
                  }}
                >
                  {m === 'single' ? labels.single : labels.range}
                </button>
              ))}
            </div>
          </div>
          {mode === 'range' && (
            <p className="px-3 pt-2 text-xs text-muted-foreground">{first ? labels.pickEnd : labels.pickStart}</p>
          )}
          {mode === 'single' ? (
            <Calendar mode="single" selected={fromIso(value.end)} onSelect={(_d, day) => onDay(day)} {...common} />
          ) : (
            <Calendar
              mode="range"
              selected={
                first
                  ? hover && hover !== first
                    ? { from: fromIso(hover < first ? hover : first), to: fromIso(hover < first ? first : hover) }
                    : { from: fromIso(first), to: undefined }
                  : { from: fromIso(value.start || value.end), to: fromIso(value.end) }
              }
              onSelect={(_r, day) => onDay(day)}
              onDayMouseEnter={(day) => { if (first) setHover(toIso(day)); }}
              /*
                روزهای میانِ بازه با رنگِ اصلیِ ملایم — `bg-accent` ِ پیش‌فرض در حالتِ تیره
                تقریباً دیده نمی‌شد و کاربر نمی‌فهمید کدام روزها در بازه‌اند.
              */
              className="[&_[data-range-middle=true]]:!bg-primary/20 [&_[data-range-middle=true]]:!text-foreground"
              {...common}
            />
          )}
          {value.end && (
            <div className="flex justify-end border-t p-2">
              <Button type="button" size="sm" variant="ghost" className="h-7 px-2.5 text-xs" onClick={() => { commit({ start: '', end: '' }); close(); }}>
                {labels.clear}
              </Button>
            </div>
          )}
        </PopoverContent>
      </Popover>
      {startName && <input type="hidden" name={startName} value={value.start} />}
      {endName && <input type="hidden" name={endName} value={value.end} />}
    </div>
  );
}
