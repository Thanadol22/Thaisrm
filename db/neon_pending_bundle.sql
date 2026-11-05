-- ============================================================================
-- รวมการเปลี่ยนโครงสร้างที่รันบน Local แล้ว แต่ยังไม่ได้รันบน Neon
-- วิธีใช้: Neon Console → สร้าง branch สำรองก่อน → SQL Editor → วางทั้งไฟล์แล้วรัน
-- ทั้งไฟล์อยู่ใน transaction เดียว ถ้าผิดพลาดตรงไหนจะยกเลิกทั้งหมด ไม่มีอะไรเปลี่ยน
-- ทุกคำสั่งรันซ้ำได้ (IF NOT EXISTS / OR REPLACE) ไม่ลบหรือแก้ข้อมูลเดิม
-- ไม่มีการคัดลอกแถวจาก Local ขึ้นไป: ข้อมูลที่เติมทั้งหมดคำนวณจากข้อมูลบน Neon เอง
--
-- ต้นฉบับแต่ละส่วนอยู่ใน db/ ตามชื่อหัวข้อ ถ้าแก้ต้นฉบับต้องแก้ไฟล์นี้ด้วย
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- A) db/migration_account_login.sql (เขียนใหม่ให้รันซ้ำได้)
--    รหัสผ่านบัญชีบริษัทหน้า /account + สลิปค่าบูธที่บริษัทอัปโหลด
-- ---------------------------------------------------------------------------
ALTER TABLE "sponsors" ADD COLUMN IF NOT EXISTS "password_hash" VARCHAR(255);

CREATE TABLE IF NOT EXISTS "sponsor_booth_slips" (
  "id"               VARCHAR(50)  NOT NULL,
  "sponsor_id"       VARCHAR(50)  NOT NULL,
  "meeting_id"       VARCHAR(50)  NOT NULL,
  "slip_url"         VARCHAR(500) NOT NULL,
  "status"           VARCHAR(20)  NOT NULL DEFAULT 'pending',
  "rejection_reason" VARCHAR(500),
  "reviewed_by"      VARCHAR(100),
  "reviewed_at"      TIMESTAMPTZ(6),
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sponsor_booth_slips_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sponsor_booth_slips_sponsor_id_fkey" FOREIGN KEY ("sponsor_id") REFERENCES "sponsors"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "sponsor_booth_slips_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("meeting_id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX IF NOT EXISTS "idx_booth_slips_sponsor" ON "sponsor_booth_slips"("sponsor_id");
CREATE INDEX IF NOT EXISTS "idx_booth_slips_status" ON "sponsor_booth_slips"("status");

-- ---------------------------------------------------------------------------
-- 1) db/migration_fellow_proof_doc.sql
--    หลักฐานตำแหน่ง Fellow RM (บังคับแนบเมื่อเลือกตำแหน่ง 2 Fellow RM ตอนสมัครสมาชิก)
-- ---------------------------------------------------------------------------
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "fellow_proof_doc" VARCHAR(500);

-- ---------------------------------------------------------------------------
-- 2) db/migration_sponsor_receipt_requests.sql
--    คำขอใบเสร็จที่บริษัทส่งจากหน้า /account
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "sponsor_receipt_requests" (
  "id"               VARCHAR(50)  NOT NULL,
  "sponsor_id"       VARCHAR(50)  NOT NULL,
  "items"            JSONB        NOT NULL,
  "total_amount"     INTEGER      NOT NULL DEFAULT 0,
  "payer_name"       VARCHAR(255) NOT NULL,
  "branch_name"      VARCHAR(255),
  "payer_address"    VARCHAR(500) NOT NULL,
  "payer_tax_id"     VARCHAR(20)  NOT NULL,
  "payer_phone"      VARCHAR(50),
  "note"             VARCHAR(500),
  "status"           VARCHAR(20)  NOT NULL DEFAULT 'pending',
  "receipt_no"       VARCHAR(255),
  "rejection_reason" VARCHAR(500),
  "reviewed_by"      VARCHAR(100),
  "reviewed_at"      TIMESTAMPTZ(6),
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sponsor_receipt_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sponsor_receipt_requests_sponsor_id_fkey" FOREIGN KEY ("sponsor_id") REFERENCES "sponsors"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX IF NOT EXISTS "idx_receipt_requests_sponsor" ON "sponsor_receipt_requests"("sponsor_id");
CREATE INDEX IF NOT EXISTS "idx_receipt_requests_status" ON "sponsor_receipt_requests"("status");

-- ---------------------------------------------------------------------------
-- 3) db/migration_sponsor_quota_tier.sql
--    ระดับสปอนเซอร์แยกตามการประชุม
-- ---------------------------------------------------------------------------
ALTER TABLE "sponsor_quotas" ADD COLUMN IF NOT EXISTS "tier" VARCHAR(50);

UPDATE "sponsor_quotas" sq
SET "tier" = s."tier"
FROM "sponsors" s
WHERE sq."sponsor_id" = s."id" AND sq."tier" IS NULL;

INSERT INTO "sponsor_quotas" ("id", "sponsor_id", "meeting_id", "tier", "quota_seats", "used_seats", "members_only", "created_at", "updated_at")
SELECT gen_random_uuid()::text, s."id", 'TSRM34', s."tier", 0, 0, true, now(), now()
FROM "sponsors" s
WHERE EXISTS (SELECT 1 FROM "meetings" m WHERE m."meeting_id" = 'TSRM34')
  AND NOT EXISTS (SELECT 1 FROM "sponsor_quotas" sq WHERE sq."sponsor_id" = s."id");

-- ---------------------------------------------------------------------------
-- 4) db/migration_fellows.sql
--    รายชื่อ Fellow ที่รับรองแล้ว (สร้างตารางว่าง รายชื่อเติมผ่านเมนูแอดมินหลัง deploy)
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- 5) db/migration_slip_transfer_at.sql
--    วันเวลาโอนของสลิปแบบชนิดวันที่ คำนวณจาก transfer_date/transfer_time ด้วย trigger
-- ---------------------------------------------------------------------------
ALTER TABLE "payment_slips" ADD COLUMN IF NOT EXISTS "transfer_at" TIMESTAMPTZ(6);

CREATE OR REPLACE FUNCTION parse_slip_transfer_at(p_date TEXT, p_time TEXT)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  d TEXT := btrim(coalesce(p_date, ''));
  t TEXT := btrim(coalesce(p_time, ''));
  m TEXT[];
  y INT; mo INT; dd INT;
  hh INT := 0; mi INT := 0; ss INT := 0;
  months TEXT[] := ARRAY['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
  months_full TEXT[] := ARRAY['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
BEGIN
  IF d = '' THEN RETURN NULL; END IF;

  IF d ~ '^\d{4}-\d{1,2}-\d{1,2}' THEN
    m := regexp_match(d, '^(\d{4})-(\d{1,2})-(\d{1,2})');
    y := m[1]::INT; mo := m[2]::INT; dd := m[3]::INT;
  ELSIF d ~ '^\d{1,2}/\d{1,2}/\d{4}$' THEN
    m := regexp_match(d, '^(\d{1,2})/(\d{1,2})/(\d{4})$');
    dd := m[1]::INT; mo := m[2]::INT; y := m[3]::INT;
  ELSIF d ~ '^\d{1,2}\s+\S+\s+\d{4}$' THEN
    m := regexp_match(d, '^(\d{1,2})\s+(\S+)\s+(\d{4})$');
    dd := m[1]::INT; y := m[3]::INT;
    mo := coalesce(array_position(months, m[2]), array_position(months_full, m[2]));
    IF mo IS NULL THEN RETURN NULL; END IF;
  ELSE
    RETURN NULL;
  END IF;

  IF y > 2400 THEN y := y - 543; END IF;

  IF t ~ '^\d{1,2}[:.]\d{2}([:.]\d{2})?$' THEN
    m := regexp_match(t, '^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?$');
    hh := m[1]::INT; mi := m[2]::INT; ss := coalesce(m[3], '0')::INT;
  END IF;

  RETURN make_timestamptz(y, mo, dd, hh, mi, ss, 'Asia/Bangkok');
EXCEPTION WHEN others THEN
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION payment_slips_set_transfer_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.transfer_at := parse_slip_transfer_at(NEW.transfer_date, NEW.transfer_time);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payment_slips_transfer_at ON "payment_slips";
CREATE TRIGGER trg_payment_slips_transfer_at
  BEFORE INSERT OR UPDATE OF transfer_date, transfer_time, transfer_at ON "payment_slips"
  FOR EACH ROW EXECUTE FUNCTION payment_slips_set_transfer_at();

UPDATE "payment_slips"
SET transfer_at = parse_slip_transfer_at(transfer_date, transfer_time)
WHERE transfer_at IS DISTINCT FROM parse_slip_transfer_at(transfer_date, transfer_time);

CREATE INDEX IF NOT EXISTS "idx_slips_transfer_at" ON "payment_slips" ("transfer_at");

-- ----------------------------------------------------------------------------
-- 6) db/migration_medical_proof_doc.sql
-- ----------------------------------------------------------------------------
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "medical_proof_doc" VARCHAR(500);

-- ----------------------------------------------------------------------------
-- 7) db/migration_admin_audit_logs.sql
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "admin_audit_logs" (
  "id"             BIGSERIAL      NOT NULL,
  "actor_username" VARCHAR(255)   NOT NULL,
  "actor_name"     VARCHAR(255),
  "session_id"     VARCHAR(36),
  "action"         VARCHAR(30)    NOT NULL,
  "target_type"    VARCHAR(50)    NOT NULL,
  "target_id"      VARCHAR(255),
  "summary"        TEXT,
  "detail"         JSONB,
  "method"         VARCHAR(10),
  "path"           VARCHAR(500),
  "ip_address"     VARCHAR(64),
  "user_agent"     VARCHAR(500),
  "created_at"     TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "idx_admin_audit_created_at" ON "admin_audit_logs"("created_at");
CREATE INDEX IF NOT EXISTS "idx_admin_audit_actor" ON "admin_audit_logs"("actor_username", "created_at");
CREATE INDEX IF NOT EXISTS "idx_admin_audit_target" ON "admin_audit_logs"("target_type", "target_id");

COMMIT;

-- ============================================================================
-- ตรวจหลังรัน (SELECT อย่างเดียว)
-- ============================================================================
-- ทุกแถวต้องได้ count = 1 (ครบ 9 รายการ)
SELECT 'sponsors.password_hash' AS item, count(*) FROM information_schema.columns WHERE table_name = 'sponsors' AND column_name = 'password_hash'
UNION ALL SELECT 'sponsor_booth_slips', count(*) FROM information_schema.tables WHERE table_name = 'sponsor_booth_slips'
UNION ALL SELECT 'members.fellow_proof_doc', count(*) FROM information_schema.columns WHERE table_name = 'members' AND column_name = 'fellow_proof_doc'
UNION ALL SELECT 'sponsor_receipt_requests', count(*) FROM information_schema.tables WHERE table_name = 'sponsor_receipt_requests'
UNION ALL SELECT 'sponsor_quotas.tier', count(*) FROM information_schema.columns WHERE table_name = 'sponsor_quotas' AND column_name = 'tier'
UNION ALL SELECT 'fellows', count(*) FROM information_schema.tables WHERE table_name = 'fellows'
UNION ALL SELECT 'payment_slips.transfer_at', count(*) FROM information_schema.columns WHERE table_name = 'payment_slips' AND column_name = 'transfer_at'
UNION ALL SELECT 'members.medical_proof_doc', count(*) FROM information_schema.columns WHERE table_name = 'members' AND column_name = 'medical_proof_doc'
UNION ALL SELECT 'admin_audit_logs', count(*) FROM information_schema.tables WHERE table_name = 'admin_audit_logs';

-- สลิปที่มีวันโอนแต่อ่านไม่ได้ (ควรเป็น 0 แถว)
SELECT slip_id, transfer_date, transfer_time FROM payment_slips
WHERE btrim(coalesce(transfer_date, '')) <> '' AND transfer_at IS NULL;
