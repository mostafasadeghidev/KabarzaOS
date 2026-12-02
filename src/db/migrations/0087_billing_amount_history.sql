-- تاریخچهٔ مبلغِ دوره (۳.۲۲.۰): تغییرِ مبلغ از دورهٔ بعد اثر می‌کند و دوره‌های گذشته مبلغِ قبلی را نگه می‌دارند.
ALTER TABLE "projects" ADD COLUMN "billing_history" jsonb DEFAULT '[]'::jsonb NOT NULL;
