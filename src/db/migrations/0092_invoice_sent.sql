-- «به مشتری فرستاده شد» (۳.۳۲.۰): تا پیش از آن فاکتور پنهان از کارفرما و قابلِ حذف است.
ALTER TABLE "invoices" ADD COLUMN "sent_at" timestamp with time zone;
--> statement-breakpoint
-- ⚠️ فاکتورهای پیش از این نسخه را کارفرما از لحظهٔ صدور می‌دید، پس «فرستاده‌شده» حساب می‌شوند.
UPDATE "invoices" SET "sent_at" = "created_at" WHERE "seq" is not null;
