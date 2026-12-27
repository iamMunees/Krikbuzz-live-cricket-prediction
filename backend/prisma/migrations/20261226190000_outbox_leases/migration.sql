ALTER TABLE "OutboxEvents"
  ADD COLUMN "lockedBy" TEXT,
  ADD COLUMN "lockedUntil" TIMESTAMP(3);

DROP INDEX IF EXISTS "OutboxEvents_processedAt_createdAt_idx";
CREATE INDEX "OutboxEvents_processedAt_lockedUntil_createdAt_idx"
  ON "OutboxEvents"("processedAt", "lockedUntil", "createdAt");
