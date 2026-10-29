-- คำขอใบเสร็จที่บริษัทส่งจากหน้า /account (เลือกบิลลงทะเบียน/สลิปค่าบูธหลายรายการรวมเป็นคำขอเดียว)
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
