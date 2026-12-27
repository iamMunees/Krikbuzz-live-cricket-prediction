-- AlterEnum
ALTER TYPE "MatchStatus" ADD VALUE 'UPCOMING';

-- AlterTable
CREATE SEQUENCE balls_seq_seq;
ALTER TABLE "Balls" ADD COLUMN     "dismissalType" TEXT,
ADD COLUMN     "extraType" TEXT NOT NULL DEFAULT 'NONE',
ADD COLUMN     "isLegalDelivery" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "sourceEventId" TEXT,
ADD COLUMN     "sourceTimestamp" TIMESTAMP(3),
ALTER COLUMN "seq" SET DEFAULT nextval('balls_seq_seq');
ALTER SEQUENCE balls_seq_seq OWNED BY "Balls"."seq";
SELECT setval('balls_seq_seq', COALESCE((SELECT MAX("seq") FROM "Balls"), 0) + 1, false);

-- AlterTable
ALTER TABLE "Chat" ADD COLUMN     "moderatedBy" TEXT,
ADD COLUMN     "reportedCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Matches" ADD COLUMN     "dataSource" TEXT NOT NULL DEFAULT 'SIMULATOR',
ADD COLUMN     "scheduledAt" TIMESTAMP(3),
ADD COLUMN     "simulatorPaused" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Users" ADD COLUMN     "mutedUntil" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "OutboxEvents" (
    "id" TEXT NOT NULL,
    "eventName" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutboxEvents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OutboxEvents_processedAt_createdAt_idx" ON "OutboxEvents"("processedAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Balls_matchId_sourceEventId_key" ON "Balls"("matchId", "sourceEventId");
