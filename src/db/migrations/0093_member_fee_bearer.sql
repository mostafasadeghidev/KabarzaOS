-- هزینهٔ انتقالِ پرداخت به عضو به عهدهٔ کیست (۳.۳۴.۰).
-- 'company' = از طلبِ عضو کم نمی‌شود؛ خالی = به عهدهٔ عضو (همهٔ ردیف‌های قبلی).
ALTER TABLE "ledger" ADD COLUMN "transfer_fee_by" text;
