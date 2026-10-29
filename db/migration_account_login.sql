-- AlterTable
ALTER TABLE "sponsors" ADD COLUMN     "password_hash" VARCHAR(255);

-- CreateTable
CREATE TABLE "sponsor_booth_slips" (
    "id" VARCHAR(50) NOT NULL,
    "sponsor_id" VARCHAR(50) NOT NULL,
    "meeting_id" VARCHAR(50) NOT NULL,
    "slip_url" VARCHAR(500) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "rejection_reason" VARCHAR(500),
    "reviewed_by" VARCHAR(100),
    "reviewed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sponsor_booth_slips_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_booth_slips_sponsor" ON "sponsor_booth_slips"("sponsor_id");

-- CreateIndex
CREATE INDEX "idx_booth_slips_status" ON "sponsor_booth_slips"("status");

-- AddForeignKey
ALTER TABLE "sponsor_booth_slips" ADD CONSTRAINT "sponsor_booth_slips_sponsor_id_fkey" FOREIGN KEY ("sponsor_id") REFERENCES "sponsors"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sponsor_booth_slips" ADD CONSTRAINT "sponsor_booth_slips_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("meeting_id") ON DELETE CASCADE ON UPDATE NO ACTION;

┌─────────────────────────────────────────────────────────┐
│  Update available 6.4.1 -> 8.0.0-rc.28                  │
│                                                         │
│  This is a major update - please follow the guide at    │
│  https://pris.ly/d/major-version-upgrade                │
│                                                         │
│  Run the following to update                            │
│    npm i --save-dev prisma@latest                       │
│    npm i @prisma/client@latest                          │
└─────────────────────────────────────────────────────────┘
