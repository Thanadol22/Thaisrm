-- รายชื่อ Fellow ที่รับรองแล้ว (ระดับบุคคล ใช้ได้ทุกรอบการประชุม) ใช้คิดราคา Fellow อัตโนมัติ
-- ไม่มีวันหมดสิทธิ์ (เหมือนสถานะสมาชิก) แอดมินปิดเองด้วย is_active
-- source: manual = แอดมินกรอกเอง, signup = สมัครสมาชิกตำแหน่ง Fellow และอนุมัติแล้ว, history = นำเข้าจากรายการเดิม
CREATE TABLE IF NOT EXISTS "fellows" (
  "id"           BIGSERIAL    NOT NULL,
  "member_no"    VARCHAR(20),
  "full_name_th" VARCHAR(255) NOT NULL,
  "full_name_en" VARCHAR(255),
  "email"        VARCHAR(255),
  "source"       VARCHAR(20)  NOT NULL DEFAULT 'manual',
  "proof_doc"    VARCHAR(500),
  "note"         TEXT,
  "is_active"    BOOLEAN      NOT NULL DEFAULT TRUE,
  "verified_by"  VARCHAR(100),
  "created_at"   TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"   TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fellows_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fellows_member_no_fkey" FOREIGN KEY ("member_no") REFERENCES "members"("member_no") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_fellows_member_no" ON "fellows"("member_no");
CREATE INDEX IF NOT EXISTS "idx_fellows_email" ON "fellows"("email");
