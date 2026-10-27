-- ตรวจสลิปอัตโนมัติด้วย EasySlip: เก็บเลขอ้างอิงรายการโอน (กันสลิปซ้ำ) และผลตรวจล่าสุด
-- รันบน Neon ก่อน deploy โค้ดที่ใช้คอลัมน์เหล่านี้ (ตรงกับ prisma/schema.prisma model payment_slips)
ALTER TABLE "payment_slips" ADD COLUMN IF NOT EXISTS "slip_trans_ref" VARCHAR(100);
ALTER TABLE "payment_slips" ADD COLUMN IF NOT EXISTS "auto_verify" JSONB;
CREATE UNIQUE INDEX IF NOT EXISTS "uq_slips_trans_ref" ON "payment_slips"("slip_trans_ref");
