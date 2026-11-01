-- หลักฐานรับรองการเป็นแพทย์ (บังคับแนบเมื่อเลือกตำแหน่ง 1 RM หรือ 2 Fellow RM ตอนสมัครสมาชิก/แก้ข้อมูลสมาชิก)
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "medical_proof_doc" VARCHAR(500);
