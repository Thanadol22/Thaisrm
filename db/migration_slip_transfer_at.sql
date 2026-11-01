-- วันเวลาโอนของสลิปแบบชนิดวันที่ (payment_slips.transfer_at) ใช้เรียง/กรองตามช่วงวันที่ได้ถูกต้อง
-- ช่องข้อความเดิม transfer_date / transfer_time ยังเก็บไว้ตามเดิม (โค้ดยังอ่าน-เขียนช่องเดิม)
-- transfer_at คำนวณอัตโนมัติด้วย trigger ทุกครั้งที่เพิ่ม/แก้แถว ไม่ต้องเขียนจากโค้ด
-- รูปแบบที่อ่านได้: 2026-10-09 | 5/10/2569 | 15/10/2026 | 16 ต.ค. 2569 | 16 ตุลาคม 2569 (ปี > 2400 ถือเป็น พ.ศ.)
-- เวลา: 01:53 | 01:53:20 | 01.53 ไม่มีเวลา = 00:00 ตามเวลาไทย อ่านไม่ได้ = NULL
-- รันซ้ำได้ (idempotent)

BEGIN;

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
  -- วันที่ไม่มีจริง เช่น 31/02/2569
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

-- เติมค่าให้แถวเดิม (ตั้งค่าตรง ๆ ไม่แตะ updated_at)
UPDATE "payment_slips"
SET transfer_at = parse_slip_transfer_at(transfer_date, transfer_time)
WHERE transfer_at IS DISTINCT FROM parse_slip_transfer_at(transfer_date, transfer_time);

CREATE INDEX IF NOT EXISTS "idx_slips_transfer_at" ON "payment_slips" ("transfer_at");

COMMIT;

-- ตรวจหลังรัน: แถวที่มีวันโอนแต่อ่านไม่ได้ (ควรเป็น 0 แถว ถ้ามีให้แก้ข้อความ transfer_date ของแถวนั้น)
-- SELECT slip_id, transfer_date, transfer_time FROM payment_slips WHERE btrim(coalesce(transfer_date,'')) <> '' AND transfer_at IS NULL;
