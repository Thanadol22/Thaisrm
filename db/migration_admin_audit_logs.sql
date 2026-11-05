-- บันทึกการใช้งานของแอดมิน: ใครเข้าระบบ เพิ่ม ลบ แก้ไข อนุมัติ อะไร เมื่อไร
-- ตารางนี้เพิ่มอย่างเดียว ไม่มีการแก้หรือลบผ่านระบบ และไม่ผูก FK เพื่อให้ประวัติอยู่ต่อแม้รายการถูกลบ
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
