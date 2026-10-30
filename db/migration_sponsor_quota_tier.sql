-- ระดับสปอนเซอร์แยกตามการประชุม (เดิมเก็บค่าเดียวที่ sponsors.tier ใช้ร่วมกันทุกการประชุม)
ALTER TABLE "sponsor_quotas" ADD COLUMN IF NOT EXISTS "tier" VARCHAR(50);

-- แถวโควต้าที่มีอยู่แล้ว ใช้ระดับปัจจุบันของบริษัท
UPDATE "sponsor_quotas" sq
SET "tier" = s."tier"
FROM "sponsors" s
WHERE sq."sponsor_id" = s."id" AND sq."tier" IS NULL;

-- บริษัทที่ยังไม่มีแถวโควต้าเลย (สร้างไว้ตอนงาน TSRM34 แต่ไม่ได้ตั้งโควต้า) ให้ระดับเดิมผูกกับ TSRM34
-- โควต้า 0 = ไม่ได้กำหนดที่นั่ง ทำงานเหมือนไม่มีแถวโควต้า
INSERT INTO "sponsor_quotas" ("id", "sponsor_id", "meeting_id", "tier", "quota_seats", "used_seats", "members_only", "created_at", "updated_at")
SELECT gen_random_uuid()::text, s."id", 'TSRM34', s."tier", 0, 0, true, now(), now()
FROM "sponsors" s
WHERE EXISTS (SELECT 1 FROM "meetings" m WHERE m."meeting_id" = 'TSRM34')
  AND NOT EXISTS (SELECT 1 FROM "sponsor_quotas" sq WHERE sq."sponsor_id" = s."id");
