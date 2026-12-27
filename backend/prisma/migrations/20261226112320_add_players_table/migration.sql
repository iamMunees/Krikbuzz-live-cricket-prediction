-- CreateTable
CREATE TABLE "Players" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "teamCode" TEXT NOT NULL,
    "teamName" TEXT NOT NULL,
    "playerName" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "battingOrder" INTEGER,
    "isCaptain" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Players_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Players_matchId_teamCode_idx" ON "Players"("matchId", "teamCode");

-- CreateIndex
CREATE UNIQUE INDEX "Players_matchId_teamCode_playerName_key" ON "Players"("matchId", "teamCode", "playerName");

-- AddForeignKey
ALTER TABLE "Players" ADD CONSTRAINT "Players_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
