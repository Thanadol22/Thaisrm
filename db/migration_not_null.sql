-- บังคับห้ามว่างที่ระดับฐานข้อมูล ให้ตรงกับ prisma/schema.prisma (ตรวจแล้วไม่มีแถวว่างในทุกคอลัมน์ทั้ง Local และ Neon)
-- เฉพาะ SET NOT NULL เท่านั้น ไม่แก้ค่า default ไม่แตะข้อมูล รันซ้ำได้ ย้อนกลับด้วย ALTER COLUMN ... DROP NOT NULL

BEGIN;

ALTER TABLE "coupon_usages" ALTER COLUMN "coupon_id" SET NOT NULL, ALTER COLUMN "meeting_id" SET NOT NULL, ALTER COLUMN "discount_applied" SET NOT NULL, ALTER COLUMN "final_amount" SET NOT NULL, ALTER COLUMN "used_at" SET NOT NULL;
ALTER TABLE "coupons" ALTER COLUMN "meeting_id" SET NOT NULL, ALTER COLUMN "discount_type" SET NOT NULL, ALTER COLUMN "discount_value" SET NOT NULL, ALTER COLUMN "applicable_type" SET NOT NULL, ALTER COLUMN "max_uses" SET NOT NULL, ALTER COLUMN "used_count" SET NOT NULL, ALTER COLUMN "is_active" SET NOT NULL, ALTER COLUMN "created_at" SET NOT NULL, ALTER COLUMN "updated_at" SET NOT NULL;
ALTER TABLE "meeting_daily_checkins" ALTER COLUMN "meeting_id" SET NOT NULL, ALTER COLUMN "checkin_status" SET NOT NULL, ALTER COLUMN "created_at" SET NOT NULL, ALTER COLUMN "updated_at" SET NOT NULL;
ALTER TABLE "payment_slips" ALTER COLUMN "slip_id" SET NOT NULL, ALTER COLUMN "meeting_id" SET NOT NULL, ALTER COLUMN "is_member" SET NOT NULL, ALTER COLUMN "amount" SET NOT NULL, ALTER COLUMN "status" SET NOT NULL, ALTER COLUMN "created_at" SET NOT NULL, ALTER COLUMN "updated_at" SET NOT NULL;
ALTER TABLE "receipts" ALTER COLUMN "payer_type" SET NOT NULL, ALTER COLUMN "total_amount" SET NOT NULL, ALTER COLUMN "status" SET NOT NULL, ALTER COLUMN "created_at" SET NOT NULL, ALTER COLUMN "updated_at" SET NOT NULL;
ALTER TABLE "sponsor_group_members" ALTER COLUMN "sponsor_id" SET NOT NULL, ALTER COLUMN "meeting_id" SET NOT NULL, ALTER COLUMN "member_no" SET NOT NULL, ALTER COLUMN "discount_amount" SET NOT NULL, ALTER COLUMN "net_price" SET NOT NULL, ALTER COLUMN "status" SET NOT NULL, ALTER COLUMN "created_at" SET NOT NULL, ALTER COLUMN "updated_at" SET NOT NULL;
ALTER TABLE "sponsor_otp_codes" ALTER COLUMN "is_used" SET NOT NULL, ALTER COLUMN "created_at" SET NOT NULL;
ALTER TABLE "sponsor_quotas" ALTER COLUMN "sponsor_id" SET NOT NULL, ALTER COLUMN "meeting_id" SET NOT NULL, ALTER COLUMN "quota_seats" SET NOT NULL, ALTER COLUMN "used_seats" SET NOT NULL, ALTER COLUMN "members_only" SET NOT NULL, ALTER COLUMN "created_at" SET NOT NULL, ALTER COLUMN "updated_at" SET NOT NULL;
ALTER TABLE "sponsors" ALTER COLUMN "tier" SET NOT NULL, ALTER COLUMN "is_active" SET NOT NULL, ALTER COLUMN "created_at" SET NOT NULL, ALTER COLUMN "updated_at" SET NOT NULL;
ALTER TABLE "system_settings" ALTER COLUMN "updated_at" SET NOT NULL;

COMMIT;
