-- หลักฐานตำแหน่ง Fellow RM (บังคับแนบเมื่อเลือกตำแหน่ง 2 Fellow RM ตอนสมัครสมาชิก)
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "fellow_proof_doc" VARCHAR(500);
