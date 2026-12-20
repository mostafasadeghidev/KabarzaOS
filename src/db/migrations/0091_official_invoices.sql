-- فاکتورِ رسمی (۳.۳۱.۰): تنظیماتِ مالیات روی مشخصاتِ شرکت، و سندِ قفل‌شده روی جدولِ فاکتور.
-- جدولِ invoices از اول بود ولی هیچ کدی از آن استفاده نمی‌کرد.
ALTER TABLE "company" ADD COLUMN "vat_id" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "vat_mode" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "vat_rate" numeric(5, 2) DEFAULT '0' NOT NULL;
--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "vat_note" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "prices_include_vat" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "invoice_prefix" text DEFAULT 'RE-' NOT NULL;
--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "invoice_start" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "invoice_due_days" integer DEFAULT 14 NOT NULL;
--> statement-breakpoint
ALTER TABLE "company" ADD CONSTRAINT "company_vat_mode_ck" CHECK ("vat_mode" in ('','standard','small_business','reverse_charge','other'));
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "seq_year" integer;
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "seq" integer;
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "snapshot" jsonb;
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "cancels_id" bigint REFERENCES "invoices"("id");
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "cancelled_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "created_by" bigint REFERENCES "users"("id") ON DELETE set null;
--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_seq_ux" ON "invoices" ("seq_year", "seq") WHERE "seq" is not null;
--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_out_number_ux" ON "invoices" ("number") WHERE "direction" = 'outgoing';
--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_cancels_ux" ON "invoices" ("cancels_id") WHERE "cancels_id" is not null;
--> statement-breakpoint
CREATE INDEX "invoices_project_ix" ON "invoices" ("project_id");
