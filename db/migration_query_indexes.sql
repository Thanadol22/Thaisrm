-- Index ที่ประกาศไว้ใน prisma/schema.prisma แต่ยังไม่มีในฐานข้อมูล (Local และ Neon)
-- สร้างเฉพาะ index เท่านั้น ไม่แก้หรือลบข้อมูล รันซ้ำได้ (IF NOT EXISTS)

BEGIN;

CREATE INDEX IF NOT EXISTS "idx_coupon_usages_coupon" ON "coupon_usages"("coupon_id");
CREATE INDEX IF NOT EXISTS "idx_coupon_usages_email" ON "coupon_usages"("attendee_email");
CREATE INDEX IF NOT EXISTS "idx_coupon_usages_meeting" ON "coupon_usages"("meeting_id");
CREATE INDEX IF NOT EXISTS "idx_coupon_usages_member" ON "coupon_usages"("member_no");
CREATE INDEX IF NOT EXISTS "idx_coupons_meeting" ON "coupons"("meeting_id");
CREATE INDEX IF NOT EXISTS "idx_attendance_sponsor" ON "meeting_attendances"("sponsor_id");
CREATE INDEX IF NOT EXISTS "idx_daily_checkin_meeting" ON "meeting_daily_checkins"("meeting_id");
CREATE INDEX IF NOT EXISTS "idx_daily_checkin_attendance" ON "meeting_daily_checkins"("attendance_id");
CREATE INDEX IF NOT EXISTS "idx_daily_checkin_date" ON "meeting_daily_checkins"("checkin_date");
CREATE INDEX IF NOT EXISTS "idx_member_educations_member" ON "member_educations"("member_no");
CREATE INDEX IF NOT EXISTS "idx_members_sponsor_id" ON "members"("sponsor_id");
CREATE INDEX IF NOT EXISTS "idx_slips_meeting" ON "payment_slips"("meeting_id");
CREATE INDEX IF NOT EXISTS "idx_slips_member" ON "payment_slips"("member_no");
CREATE INDEX IF NOT EXISTS "idx_receipts_meeting" ON "receipts"("meeting_id");
CREATE INDEX IF NOT EXISTS "idx_receipts_slip" ON "receipts"("slip_id");
CREATE INDEX IF NOT EXISTS "idx_sponsor_group_members_sponsor" ON "sponsor_group_members"("sponsor_id");
CREATE INDEX IF NOT EXISTS "idx_sponsor_group_members_member" ON "sponsor_group_members"("member_no");
CREATE INDEX IF NOT EXISTS "idx_sponsor_otp_verify" ON "sponsor_otp_codes"("email", "otp_code");
CREATE INDEX IF NOT EXISTS "idx_sponsor_quotas_meeting" ON "sponsor_quotas"("meeting_id");
CREATE INDEX IF NOT EXISTS "idx_sponsors_contact_email" ON "sponsors"("contact_email");

COMMIT;
