-- CreateEnum
CREATE TYPE "Role" AS ENUM ('fan', 'admin');

-- CreateEnum
CREATE TYPE "MatchStatus" AS ENUM ('LIVE', 'INNINGS_BREAK', 'FINISHED');

-- CreateEnum
CREATE TYPE "PredictionBucket" AS ENUM ('0-5', '6-10', '11+');

-- CreateEnum
CREATE TYPE "PredictionStatus" AS ENUM ('OPEN', 'LOCKED', 'SCORED');

-- CreateEnum
CREATE TYPE "ModerationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "Users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'fan',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshTokens" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshTokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminAuditLogs" (
    "id" TEXT NOT NULL,
    "adminUserId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "details" JSONB,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminAuditLogs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Matches" (
    "id" TEXT NOT NULL,
    "status" "MatchStatus" NOT NULL DEFAULT 'LIVE',
    "matchCycle" INTEGER NOT NULL DEFAULT 1,
    "innings" INTEGER NOT NULL DEFAULT 1,
    "innings1Runs" INTEGER NOT NULL DEFAULT 0,
    "innings1Wickets" INTEGER NOT NULL DEFAULT 0,
    "runs" INTEGER NOT NULL DEFAULT 0,
    "wickets" INTEGER NOT NULL DEFAULT 0,
    "overNumber" INTEGER NOT NULL DEFAULT 0,
    "ballNumber" INTEGER NOT NULL DEFAULT 0,
    "currentBatsman" TEXT NOT NULL DEFAULT 'Virat Kohli',
    "nonStriker" TEXT NOT NULL DEFAULT 'Rohit Sharma',
    "currentBowler" TEXT NOT NULL DEFAULT 'Jasprit Bumrah',
    "partnershipRuns" INTEGER NOT NULL DEFAULT 0,
    "partnershipBalls" INTEGER NOT NULL DEFAULT 0,
    "maxOvers" INTEGER NOT NULL DEFAULT 20,
    "maxWickets" INTEGER NOT NULL DEFAULT 10,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Balls" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "matchCycle" INTEGER NOT NULL DEFAULT 1,
    "seq" INTEGER NOT NULL,
    "innings" INTEGER NOT NULL,
    "over" INTEGER NOT NULL,
    "ball" INTEGER NOT NULL,
    "runs" INTEGER NOT NULL,
    "extras" INTEGER NOT NULL DEFAULT 0,
    "wicket" BOOLEAN NOT NULL DEFAULT false,
    "batsmanName" TEXT,
    "bowlerName" TEXT,
    "scoreRuns" INTEGER NOT NULL,
    "scoreWickets" INTEGER NOT NULL,
    "commentary" TEXT,
    "aiVersion" TEXT,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Balls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlayerStats" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "matchCycle" INTEGER NOT NULL DEFAULT 1,
    "innings" INTEGER NOT NULL,
    "playerName" TEXT NOT NULL,
    "runs" INTEGER NOT NULL DEFAULT 0,
    "balls" INTEGER NOT NULL DEFAULT 0,
    "fours" INTEGER NOT NULL DEFAULT 0,
    "sixes" INTEGER NOT NULL DEFAULT 0,
    "isOut" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlayerStats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BowlerStats" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "matchCycle" INTEGER NOT NULL DEFAULT 1,
    "innings" INTEGER NOT NULL,
    "bowlerName" TEXT NOT NULL,
    "legalBalls" INTEGER NOT NULL DEFAULT 0,
    "runsConceded" INTEGER NOT NULL DEFAULT 0,
    "wickets" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BowlerStats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InningsSummaries" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "matchCycle" INTEGER NOT NULL,
    "innings" INTEGER NOT NULL,
    "highlights" JSONB NOT NULL,
    "summaryText" TEXT NOT NULL,
    "aiVersion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InningsSummaries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Predictions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "matchCycle" INTEGER NOT NULL DEFAULT 1,
    "innings" INTEGER NOT NULL,
    "overNumber" INTEGER NOT NULL,
    "bucket" "PredictionBucket" NOT NULL,
    "status" "PredictionStatus" NOT NULL DEFAULT 'OPEN',
    "points" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "scoredAt" TIMESTAMP(3),

    CONSTRAINT "Predictions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Leaderboard" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "matchCycle" INTEGER NOT NULL DEFAULT 1,
    "userId" TEXT NOT NULL,
    "totalPoints" INTEGER NOT NULL DEFAULT 0,
    "correctPredictions" INTEGER NOT NULL DEFAULT 0,
    "earliestPredictionAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Leaderboard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Chat" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "moderationStatus" "ModerationStatus" NOT NULL DEFAULT 'APPROVED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Chat_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Users_email_key" ON "Users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshTokens_tokenHash_key" ON "RefreshTokens"("tokenHash");

-- CreateIndex
CREATE INDEX "RefreshTokens_userId_idx" ON "RefreshTokens"("userId");

-- CreateIndex
CREATE INDEX "AdminAuditLogs_adminUserId_createdAt_idx" ON "AdminAuditLogs"("adminUserId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Balls_seq_key" ON "Balls"("seq");

-- CreateIndex
CREATE INDEX "Balls_matchId_seq_idx" ON "Balls"("matchId", "seq");

-- CreateIndex
CREATE INDEX "Balls_matchId_matchCycle_innings_over_idx" ON "Balls"("matchId", "matchCycle", "innings", "over");

-- CreateIndex
CREATE INDEX "PlayerStats_matchId_matchCycle_runs_idx" ON "PlayerStats"("matchId", "matchCycle", "runs" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "PlayerStats_matchId_matchCycle_innings_playerName_key" ON "PlayerStats"("matchId", "matchCycle", "innings", "playerName");

-- CreateIndex
CREATE UNIQUE INDEX "BowlerStats_matchId_matchCycle_innings_bowlerName_key" ON "BowlerStats"("matchId", "matchCycle", "innings", "bowlerName");

-- CreateIndex
CREATE UNIQUE INDEX "InningsSummaries_matchId_matchCycle_innings_key" ON "InningsSummaries"("matchId", "matchCycle", "innings");

-- CreateIndex
CREATE INDEX "Predictions_userId_matchCycle_idx" ON "Predictions"("userId", "matchCycle");

-- CreateIndex
CREATE INDEX "Predictions_matchId_matchCycle_innings_overNumber_status_idx" ON "Predictions"("matchId", "matchCycle", "innings", "overNumber", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Predictions_userId_matchId_matchCycle_innings_overNumber_key" ON "Predictions"("userId", "matchId", "matchCycle", "innings", "overNumber");

-- CreateIndex
CREATE INDEX "Leaderboard_matchId_matchCycle_totalPoints_correctPredictio_idx" ON "Leaderboard"("matchId", "matchCycle", "totalPoints" DESC, "correctPredictions" DESC, "earliestPredictionAt" ASC);

-- CreateIndex
CREATE UNIQUE INDEX "Leaderboard_matchId_matchCycle_userId_key" ON "Leaderboard"("matchId", "matchCycle", "userId");

-- CreateIndex
CREATE INDEX "Chat_matchId_createdAt_idx" ON "Chat"("matchId", "createdAt");

-- AddForeignKey
ALTER TABLE "RefreshTokens" ADD CONSTRAINT "RefreshTokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminAuditLogs" ADD CONSTRAINT "AdminAuditLogs_adminUserId_fkey" FOREIGN KEY ("adminUserId") REFERENCES "Users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Balls" ADD CONSTRAINT "Balls_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerStats" ADD CONSTRAINT "PlayerStats_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BowlerStats" ADD CONSTRAINT "BowlerStats_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InningsSummaries" ADD CONSTRAINT "InningsSummaries_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Predictions" ADD CONSTRAINT "Predictions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Predictions" ADD CONSTRAINT "Predictions_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Leaderboard" ADD CONSTRAINT "Leaderboard_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Leaderboard" ADD CONSTRAINT "Leaderboard_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Chat" ADD CONSTRAINT "Chat_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Chat" ADD CONSTRAINT "Chat_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
