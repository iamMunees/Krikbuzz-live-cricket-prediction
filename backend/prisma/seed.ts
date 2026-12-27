import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';
import { Pool } from 'pg';
import { buildMatchPlayersSeed, getMatchCatalog } from '../src/config/matches';

/**
 * Seeds the default administrator account (`admin@test.com` / `Password@123`) idempotently.
 */
async function seed(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL_UNPOOLED?.trim() || process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL (or DATABASE_URL_UNPOOLED) is required to run seed');
  }

  const isProduction = process.env.NODE_ENV === 'production';
  const allowAdminInProd = process.env.SEED_ALLOW_ADMIN === 'true';
  const email = (process.env.ADMIN_SEED_EMAIL ?? 'admin@test.com').toLowerCase();
  const password = process.env.ADMIN_SEED_PASSWORD ?? 'Password@123';

  if (isProduction && (!allowAdminInProd || password === 'Password@123' || password.length < 12)) {
    throw new Error(
      'Refusing to seed sample/weak admin credentials in production. Set SEED_ALLOW_ADMIN=true with strong ADMIN_SEED_PASSWORD.',
    );
  }

  const pool = new Pool({ connectionString: databaseUrl });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  try {
    const passwordHash = await bcrypt.hash(password, 10);
    await prisma.users.upsert({
      where: { email },
      update: { role: 'admin', passwordHash },
      create: {
        name: 'System Admin',
        email,
        passwordHash,
        role: 'admin',
      },
    });
    console.log(`Seeded admin account: ${email}`);

    for (const fixture of getMatchCatalog()) {
      await prisma.matches.upsert({
        where: { id: fixture.id },
        update: {},
        create: {
          id: fixture.id,
          status: fixture.scheduleState,
          dataSource: 'SIMULATOR',
          scheduledAt: fixture.scheduledAtIso ? new Date(fixture.scheduledAtIso) : null,
          matchCycle: 1,
          innings: 1,
          innings1Runs: 0,
          innings1Wickets: 0,
          runs: 0,
          wickets: 0,
          overNumber: 0,
          ballNumber: 0,
          currentBatsman: fixture.battingLineup[0],
          nonStriker: fixture.battingLineup[1],
          currentBowler: fixture.bowlingAttack[0],
          partnershipRuns: 0,
          partnershipBalls: 0,
          maxOvers: fixture.maxOvers ?? 20,
          maxWickets: fixture.maxWickets ?? 10,
        },
      });

      const players = buildMatchPlayersSeed(fixture);
      for (const player of players) {
        await prisma.players.upsert({
          where: {
            matchId_teamCode_playerName: {
              matchId: fixture.id,
              teamCode: player.teamCode,
              playerName: player.playerName,
            },
          },
          create: {
            matchId: fixture.id,
            teamCode: player.teamCode,
            teamName: player.teamName,
            playerName: player.playerName,
            role: player.role,
            battingOrder: player.battingOrder,
            isCaptain: Boolean(player.isCaptain),
          },
          update: {
            teamName: player.teamName,
            role: player.role,
            battingOrder: player.battingOrder,
            isCaptain: Boolean(player.isCaptain),
          },
        });
      }
      console.log(`Seeded ${players.length} players for match: ${fixture.id}`);
    }
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
