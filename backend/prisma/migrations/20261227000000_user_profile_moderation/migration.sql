ALTER TABLE "Users"
  ADD COLUMN "favoriteTeam" TEXT,
  ADD COLUMN "matchesWatched" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "ModerationEvents" (
  "id" TEXT NOT NULL,
  "matchId" TEXT NOT NULL DEFAULT 'demo',
  "userId" TEXT NOT NULL,
  "userName" TEXT,
  "message" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ModerationEvents_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ModerationEvents_createdAt_idx" ON "ModerationEvents"("createdAt" DESC);
CREATE INDEX "ModerationEvents_userId_createdAt_idx" ON "ModerationEvents"("userId", "createdAt" DESC);
