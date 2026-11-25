-- ============================================================================
-- ล้างค่ารหัสผ่านจากระบบเก่าใน members.password_hash (ไม่ใช่ bcrypt ใช้เข้าระบบไม่ได้)
-- รหัสที่สมาชิกตั้งเองในหน้า /account เป็น bcrypt จะไม่ถูกแตะ
-- ล้างแล้วกู้คืนได้จาก branch สำรองของ Neon เท่านั้น
-- วิธีใช้: สร้าง branch สำรองก่อน แล้ววางทั้งไฟล์ใน SQL Editor (รันซ้ำได้)
-- ============================================================================

-- 1) ตรวจก่อนรัน (25 พ.ย. 2026 ได้ legacy = 999, bcrypt = 0)
SELECT count(*) FILTER (WHERE password_hash !~ '^\$2[aby]\$[0-9]{2}\$.{53}$') AS legacy,
       count(*) FILTER (WHERE password_hash ~ '^\$2[aby]\$[0-9]{2}\$.{53}$') AS bcrypt
FROM members WHERE password_hash IS NOT NULL;

BEGIN;

UPDATE members
SET password_hash = NULL
WHERE password_hash IS NOT NULL
  AND password_hash !~ '^\$2[aby]\$[0-9]{2}\$.{53}$';

COMMIT;

-- 2) ตรวจหลังรัน: legacy ต้องเป็น 0 และ bcrypt ต้องเท่าเดิม
SELECT count(*) FILTER (WHERE password_hash !~ '^\$2[aby]\$[0-9]{2}\$.{53}$') AS legacy,
       count(*) FILTER (WHERE password_hash ~ '^\$2[aby]\$[0-9]{2}\$.{53}$') AS bcrypt
FROM members WHERE password_hash IS NOT NULL;
