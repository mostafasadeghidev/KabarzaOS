-- اعلانِ پیام به خودِ پیام بسته می‌شود: حذفِ پیام اعلانش را می‌برد و ویرایش متنش را تازه می‌کند.
-- پاک‌سازیِ دوره‌ایِ پیام‌ها اعلان را پاک نمی‌کند، فقط پیوند را خالی می‌کند (set null).
ALTER TABLE "notifications" ADD COLUMN "message_id" bigint;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notifications_message_ix" ON "notifications" USING btree ("message_id") WHERE "notifications"."message_id" is not null;
