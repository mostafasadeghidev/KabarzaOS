-- پرداختِ دوره‌ای (۳.۲۱.۰): قراردادِ ماهانه/سه‌ماهه/سالانه با حداقلِ هر دوره و کارکردِ قابلِ صورت‌حساب.
-- پروژه‌های موجود همه «قیمتِ ثابت» می‌مانند؛ هیچ داده‌ای عوض نمی‌شود.
ALTER TABLE "projects" ADD COLUMN "billing_mode" text DEFAULT 'fixed' NOT NULL;
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "billing_amount" numeric(20, 4) DEFAULT '0' NOT NULL;
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "billing_interval" text DEFAULT 'month' NOT NULL;
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "billing_start" date;
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "billing_end" date;
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "billing_unit" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "billing_unit_rate" numeric(20, 4) DEFAULT '0' NOT NULL;
--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_billing_mode_ck" CHECK ("billing_mode" in ('fixed','recurring'));
--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_billing_interval_ck" CHECK ("billing_interval" in ('month','quarter','year'));
--> statement-breakpoint
CREATE TABLE "project_billing_items" (
  "id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "project_id" bigint NOT NULL REFERENCES "projects"("id") ON DELETE cascade,
  "item_date" date NOT NULL,
  "quantity" numeric(12, 2) DEFAULT '1' NOT NULL,
  "amount" numeric(20, 4) DEFAULT '0' NOT NULL,
  "description" text DEFAULT '' NOT NULL,
  "created_by" bigint REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "project_billing_items_project_ix" ON "project_billing_items" ("project_id", "item_date");
