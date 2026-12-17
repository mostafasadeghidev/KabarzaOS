-- سخت‌سازیِ ربات تلگرام (۳.۲۷.۰، ممیزیِ ربات ۲۰۲۶-۱۲).
--
-- ۱) هر کسی که وارد گروهِ تلگرامِ یک پروژه شد، با شناسهٔ تلگرامِ همان لحظه‌اش ثبت می‌شود.
--    بیرون‌کردن از روی همین جدول است، نه از `users.telegram_chat_id` ِ امروز — با قطعِ اتصال،
--    تغییرِ رمز یا وصلِ تلگرامِ دیگر، حسابِ قبلی هم بیرون می‌رود.
CREATE TABLE IF NOT EXISTS "telegram_group_members" (
  "project_id" bigint NOT NULL REFERENCES "public"."projects"("id") ON DELETE cascade,
  "telegram_user_id" bigint NOT NULL,
  "user_id" bigint REFERENCES "public"."users"("id") ON DELETE set null,
  "joined_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("project_id", "telegram_user_id")
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "telegram_group_members_user_ix" ON "telegram_group_members" USING btree ("user_id");--> statement-breakpoint

-- ۲) کلیدهای یک‌بارمصرفِ کوتاه‌عمر: `update_id` ِ تلگرام (پردازشِ دوباره پس از ری‌استارت)
--    و hash ِ initData ِ مینی‌اپ (ورودِ دوباره با همان نوشته).
CREATE TABLE IF NOT EXISTS "telegram_seen" (
  "key" text PRIMARY KEY NOT NULL,
  "expires_at" timestamp with time zone NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "telegram_seen_expires_ix" ON "telegram_seen" USING btree ("expires_at");--> statement-breakpoint

-- ۳) پیامِ تلگرامیِ هر اعلان — تا حذف یا ویرایشِ پیام، نسخهٔ تلگرامی را هم پاک یا تازه کند.
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "telegram_chat_id" text;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "telegram_message_id" bigint;--> statement-breakpoint

-- ۴) یک گروه فقط به یک پروژه، و یک تلگرام فقط به یک حساب.
-- ⚠️ اگر دادهٔ تکراریِ قدیمی باشد ایندکس ساخته نمی‌شود (مهاجرت نمی‌شکند و برنامه بالا
-- می‌آید)؛ گاردِ همان کار در خودِ برنامه هم هست و تکرارِ تازه نمی‌گذارد.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "projects" WHERE "telegram_group_id" <> '' GROUP BY "telegram_group_id" HAVING count(*) > 1
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS "projects_telegram_group_uq" ON "projects" ("telegram_group_id") WHERE "telegram_group_id" <> '';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "users" WHERE "telegram_chat_id" <> '' GROUP BY "telegram_chat_id" HAVING count(*) > 1
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS "users_telegram_chat_uq" ON "users" ("telegram_chat_id") WHERE "telegram_chat_id" <> '';
  END IF;
END $$;
