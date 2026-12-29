'use client';

import type { FeeBearer } from '@/domain/ledger/transfer-fee';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useT } from '@/i18n/client';

/** انتخاب روی طلبِ عضو اثر دارد؛ رنگِ پیش‌فرضِ حالتِ روشن در زمینهٔ تیره تقریباً دیده نمی‌شد. */
const ON = 'px-3 data-[state=on]:bg-primary/15 data-[state=on]:text-primary';

/** «هزینهٔ انتقال به عهدهٔ کیست؟» (۳.۳۴.۰) — مشترکِ پرداختِ تکی و تقسیم بینِ پروژه‌ها. */
export function FeeBearerToggle({ value, onChange }: { value: FeeBearer; onChange: (by: FeeBearer) => void }) {
  const t = useT();
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <span className="text-muted-foreground">{t('به عهدهٔ')}</span>
      <ToggleGroup
        type="single" variant="outline" size="sm" value={value} aria-label={t('هزینهٔ انتقال به عهدهٔ')}
        onValueChange={(v) => { if (v) onChange(v as FeeBearer); }}
      >
        <ToggleGroupItem value="member" className={ON}>{t('عضو')}</ToggleGroupItem>
        <ToggleGroupItem value="company" className={ON}>{t('شرکت')}</ToggleGroupItem>
      </ToggleGroup>
    </span>
  );
}
