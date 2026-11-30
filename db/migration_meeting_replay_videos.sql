-- ตารางวิดีโอย้อนหลังของการประชุม (28 พ.ย. 2026) รันที่ Local แล้ว รอรันบน Neon
BEGIN;
-- CreateTable
CREATE TABLE "meeting_replay_videos" (
    "id" BIGSERIAL NOT NULL,
    "meeting_id" VARCHAR(50) NOT NULL,
    "program_id" VARCHAR(100) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "speaker" VARCHAR(255) NOT NULL DEFAULT '',
    "session" VARCHAR(100) NOT NULL DEFAULT '',
    "recorded_date" DATE,
    "duration" VARCHAR(20) NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "video_url" VARCHAR(1000) NOT NULL,
    "is_published" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meeting_replay_videos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_replay_videos_meeting_order" ON "meeting_replay_videos"("meeting_id", "sort_order");

-- AddForeignKey
ALTER TABLE "meeting_replay_videos" ADD CONSTRAINT "meeting_replay_videos_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("meeting_id") ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT;
