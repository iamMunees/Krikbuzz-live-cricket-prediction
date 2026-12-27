import { z } from 'zod';
import { BATTING_LINEUP, BOWLING_ATTACK } from '../domain/MatchEngine';
import type { UpsertMatchPlayerInput } from '../domain/repositories/IMatchRepository';
import { getEnv, type EnvConfig } from './env';

export interface SquadPlayerConfig {
  playerName: string;
  role: 'Batter' | 'Bowler' | 'All-Rounder' | 'Wicketkeeper';
  isCaptain?: boolean;
}

export interface TeamIdentityConfig {
  code: string;
  name: string;
  accentColor: string;
  battingLineup?: readonly string[];
  bowlingAttack?: readonly string[];
  squad?: readonly SquadPlayerConfig[];
}

export interface MatchCatalogEntry {
  id: string;
  title: string;
  shortTitle: string;
  competition: string;
  venue: string;
  format: string;
  scheduleState: 'LIVE' | 'UPCOMING';
  scheduledAtIso?: string;
  scheduledStartOffsetMinutes?: number;
  startTimeLabel?: string;
  homeTeam: TeamIdentityConfig;
  awayTeam: TeamIdentityConfig;
  battingLineup: readonly string[];
  bowlingAttack: readonly string[];
  innings2BattingLineup: readonly string[];
  innings2BowlingAttack: readonly string[];
  maxOvers?: number;
  maxWickets?: number;
}

const squadPlayerSchema = z.object({
  playerName: z.string().trim().min(1),
  role: z.enum(['Batter', 'Bowler', 'All-Rounder', 'Wicketkeeper']).default('Batter'),
  isCaptain: z.boolean().optional(),
});

const teamSchema = z.object({
  code: z.string().trim().min(2).max(6),
  name: z.string().trim().min(2).max(60),
  accentColor: z.string().trim().min(4).max(20).default('#047857'),
  battingLineup: z.array(z.string().trim().min(1)).min(2).optional(),
  bowlingAttack: z.array(z.string().trim().min(1)).min(1).optional(),
  squad: z.array(squadPlayerSchema).optional(),
});

const catalogEntrySchema = z.object({
  id: z.string().trim().min(1),
  title: z.string().trim().min(1),
  shortTitle: z.string().trim().min(1).optional(),
  competition: z.string().trim().min(1),
  venue: z.string().trim().min(1),
  format: z.string().trim().min(1).default('T20'),
  scheduleState: z.enum(['LIVE', 'UPCOMING']).default('LIVE'),
  scheduledAtIso: z.string().datetime().optional(),
  scheduledStartOffsetMinutes: z.number().int().min(5).max(10080).optional(),
  startTimeLabel: z.string().trim().optional(),
  homeTeam: teamSchema,
  awayTeam: teamSchema,
  battingLineup: z
    .array(z.string().trim().min(1))
    .min(2)
    .default([...BATTING_LINEUP]),
  bowlingAttack: z
    .array(z.string().trim().min(1))
    .min(1)
    .default([...BOWLING_ATTACK]),
  innings2BattingLineup: z.array(z.string().trim().min(1)).min(2).optional(),
  innings2BowlingAttack: z.array(z.string().trim().min(1)).min(1).optional(),
  maxOvers: z.number().int().min(1).max(50).optional(),
  maxWickets: z.number().int().min(1).max(10).optional(),
});

const INDIA_SQUAD: readonly SquadPlayerConfig[] = [
  { playerName: 'Virat Kohli', role: 'Batter' },
  { playerName: 'Rohit Sharma', role: 'Batter', isCaptain: true },
  { playerName: 'Shubman Gill', role: 'Batter' },
  { playerName: 'Suryakumar Yadav', role: 'Batter' },
  { playerName: 'KL Rahul', role: 'Wicketkeeper' },
  { playerName: 'Hardik Pandya', role: 'All-Rounder' },
  { playerName: 'Ravindra Jadeja', role: 'All-Rounder' },
  { playerName: 'Axar Patel', role: 'All-Rounder' },
  { playerName: 'Kuldeep Yadav', role: 'Bowler' },
  { playerName: 'Mohammed Siraj', role: 'Bowler' },
  { playerName: 'Jasprit Bumrah', role: 'Bowler' },
];
const INDIA_BOWLERS = [
  'Jasprit Bumrah',
  'Mohammed Siraj',
  'Kuldeep Yadav',
  'Axar Patel',
  'Hardik Pandya',
] as const;

const AUSTRALIA_SQUAD: readonly SquadPlayerConfig[] = [
  { playerName: 'Travis Head', role: 'Batter' },
  { playerName: 'Mitchell Marsh', role: 'All-Rounder', isCaptain: true },
  { playerName: 'Steve Smith', role: 'Batter' },
  { playerName: 'Glenn Maxwell', role: 'All-Rounder' },
  { playerName: 'Marcus Stoinis', role: 'All-Rounder' },
  { playerName: 'Tim David', role: 'Batter' },
  { playerName: 'Josh Inglis', role: 'Wicketkeeper' },
  { playerName: 'Pat Cummins', role: 'Bowler' },
  { playerName: 'Mitchell Starc', role: 'Bowler' },
  { playerName: 'Adam Zampa', role: 'Bowler' },
  { playerName: 'Josh Hazlewood', role: 'Bowler' },
];
const AUSTRALIA_BOWLERS = [
  'Mitchell Starc',
  'Pat Cummins',
  'Josh Hazlewood',
  'Adam Zampa',
  'Glenn Maxwell',
] as const;

const MI_SQUAD: readonly SquadPlayerConfig[] = [
  { playerName: 'Rohit Sharma', role: 'Batter' },
  { playerName: 'Ishan Kishan', role: 'Wicketkeeper' },
  { playerName: 'Suryakumar Yadav', role: 'Batter' },
  { playerName: 'Tilak Varma', role: 'Batter' },
  { playerName: 'Hardik Pandya', role: 'All-Rounder', isCaptain: true },
  { playerName: 'Tim David', role: 'Batter' },
  { playerName: 'Nehal Wadhera', role: 'Batter' },
  { playerName: 'Piyush Chawla', role: 'Bowler' },
  { playerName: 'Gerald Coetzee', role: 'Bowler' },
  { playerName: 'Jasprit Bumrah', role: 'Bowler' },
  { playerName: 'Akash Madhwal', role: 'Bowler' },
];
const MI_BOWLERS = [
  'Jasprit Bumrah',
  'Gerald Coetzee',
  'Hardik Pandya',
  'Piyush Chawla',
  'Akash Madhwal',
] as const;

const CSK_SQUAD: readonly SquadPlayerConfig[] = [
  { playerName: 'Ruturaj Gaikwad', role: 'Batter', isCaptain: true },
  { playerName: 'Rachin Ravindra', role: 'All-Rounder' },
  { playerName: 'Ajinkya Rahane', role: 'Batter' },
  { playerName: 'Daryl Mitchell', role: 'All-Rounder' },
  { playerName: 'Shivam Dube', role: 'All-Rounder' },
  { playerName: 'Ravindra Jadeja', role: 'All-Rounder' },
  { playerName: 'MS Dhoni', role: 'Wicketkeeper' },
  { playerName: 'Shardul Thakur', role: 'Bowler' },
  { playerName: 'Deepak Chahar', role: 'Bowler' },
  { playerName: 'Tushar Deshpande', role: 'Bowler' },
  { playerName: 'Matheesha Pathirana', role: 'Bowler' },
];
const CSK_BOWLERS = [
  'Deepak Chahar',
  'Tushar Deshpande',
  'Ravindra Jadeja',
  'Shardul Thakur',
  'Matheesha Pathirana',
] as const;

const ENG_SQUAD: readonly SquadPlayerConfig[] = [
  { playerName: 'Phil Salt', role: 'Batter' },
  { playerName: 'Jos Buttler', role: 'Wicketkeeper', isCaptain: true },
  { playerName: 'Will Jacks', role: 'All-Rounder' },
  { playerName: 'Jonny Bairstow', role: 'Batter' },
  { playerName: 'Harry Brook', role: 'Batter' },
  { playerName: 'Liam Livingstone', role: 'All-Rounder' },
  { playerName: 'Sam Curran', role: 'All-Rounder' },
  { playerName: 'Chris Jordan', role: 'Bowler' },
  { playerName: 'Jofra Archer', role: 'Bowler' },
  { playerName: 'Adil Rashid', role: 'Bowler' },
  { playerName: 'Reece Topley', role: 'Bowler' },
];
const ENG_BOWLERS = [
  'Jofra Archer',
  'Reece Topley',
  'Sam Curran',
  'Adil Rashid',
  'Chris Jordan',
] as const;

const SA_SQUAD: readonly SquadPlayerConfig[] = [
  { playerName: 'Quinton de Kock', role: 'Wicketkeeper' },
  { playerName: 'Reeza Hendricks', role: 'Batter' },
  { playerName: 'Aiden Markram', role: 'All-Rounder', isCaptain: true },
  { playerName: 'Heinrich Klaasen', role: 'Batter' },
  { playerName: 'David Miller', role: 'Batter' },
  { playerName: 'Tristan Stubbs', role: 'Batter' },
  { playerName: 'Marco Jansen', role: 'All-Rounder' },
  { playerName: 'Keshav Maharaj', role: 'Bowler' },
  { playerName: 'Kagiso Rabada', role: 'Bowler' },
  { playerName: 'Anrich Nortje', role: 'Bowler' },
  { playerName: 'Tabraiz Shamsi', role: 'Bowler' },
];
const SA_BOWLERS = [
  'Kagiso Rabada',
  'Anrich Nortje',
  'Marco Jansen',
  'Keshav Maharaj',
  'Tabraiz Shamsi',
] as const;

const NZ_SQUAD: readonly SquadPlayerConfig[] = [
  { playerName: 'Finn Allen', role: 'Batter' },
  { playerName: 'Devon Conway', role: 'Wicketkeeper' },
  { playerName: 'Kane Williamson', role: 'Batter', isCaptain: true },
  { playerName: 'Daryl Mitchell', role: 'All-Rounder' },
  { playerName: 'Glenn Phillips', role: 'All-Rounder' },
  { playerName: 'Mark Chapman', role: 'Batter' },
  { playerName: 'Mitchell Santner', role: 'All-Rounder' },
  { playerName: 'Tim Southee', role: 'Bowler' },
  { playerName: 'Ish Sodhi', role: 'Bowler' },
  { playerName: 'Lockie Ferguson', role: 'Bowler' },
  { playerName: 'Trent Boult', role: 'Bowler' },
];
const NZ_BOWLERS = [
  'Trent Boult',
  'Tim Southee',
  'Lockie Ferguson',
  'Mitchell Santner',
  'Ish Sodhi',
] as const;

const PAK_SQUAD: readonly SquadPlayerConfig[] = [
  { playerName: 'Mohammad Rizwan', role: 'Wicketkeeper' },
  { playerName: 'Babar Azam', role: 'Batter', isCaptain: true },
  { playerName: 'Saim Ayub', role: 'Batter' },
  { playerName: 'Fakhar Zaman', role: 'Batter' },
  { playerName: 'Usman Khan', role: 'Batter' },
  { playerName: 'Iftikhar Ahmed', role: 'All-Rounder' },
  { playerName: 'Shadab Khan', role: 'All-Rounder' },
  { playerName: 'Imad Wasim', role: 'All-Rounder' },
  { playerName: 'Shaheen Afridi', role: 'Bowler' },
  { playerName: 'Naseem Shah', role: 'Bowler' },
  { playerName: 'Haris Rauf', role: 'Bowler' },
];
const PAK_BOWLERS = [
  'Shaheen Afridi',
  'Naseem Shah',
  'Haris Rauf',
  'Shadab Khan',
  'Imad Wasim',
] as const;

function buildDefaultPrimaryMatch(env?: Partial<EnvConfig>): MatchCatalogEntry {
  const id = env?.DEFAULT_MATCH_ID ?? 'demo';
  const homeCode = env?.MATCH_HOME_CODE ?? 'IND';
  const homeName = env?.MATCH_HOME_NAME ?? 'India';
  const awayCode = env?.MATCH_AWAY_CODE ?? 'AUS';
  const awayName = env?.MATCH_AWAY_NAME ?? 'Australia';
  const shortTitle = `${homeCode} vs ${awayCode}`;

  const homeLineup = INDIA_SQUAD.map((p) => p.playerName);
  const awayLineup = AUSTRALIA_SQUAD.map((p) => p.playerName);

  return {
    id,
    title: env?.MATCH_TITLE ?? `${homeName} vs ${awayName} · 1st T20I`,
    shortTitle,
    competition: env?.MATCH_COMPETITION ?? 'T20 International Series',
    venue: env?.MATCH_VENUE ?? 'Wankhede Stadium, Mumbai',
    format: env?.MATCH_FORMAT ?? 'T20I',
    scheduleState: 'LIVE',
    homeTeam: {
      code: homeCode,
      name: homeName,
      accentColor: '#047857',
      battingLineup: homeLineup,
      bowlingAttack: INDIA_BOWLERS,
      squad: INDIA_SQUAD,
    },
    awayTeam: {
      code: awayCode,
      name: awayName,
      accentColor: '#1d4ed8',
      battingLineup: awayLineup,
      bowlingAttack: AUSTRALIA_BOWLERS,
      squad: AUSTRALIA_SQUAD,
    },
    battingLineup: homeLineup,
    bowlingAttack: AUSTRALIA_BOWLERS,
    innings2BattingLineup: awayLineup,
    innings2BowlingAttack: INDIA_BOWLERS,
  };
}

const DEFAULT_SECONDARY_FIXTURES: readonly MatchCatalogEntry[] = [
  {
    id: 'ipl-mi-csk',
    title: 'Mumbai Indians vs Chennai Super Kings · Match 14',
    shortTitle: 'MI vs CSK',
    competition: 'Premier T20 League',
    venue: 'M. A. Chidambaram Stadium, Chennai',
    format: 'T20',
    scheduleState: 'LIVE',
    homeTeam: {
      code: 'MI',
      name: 'Mumbai Indians',
      accentColor: '#1d4ed8',
      battingLineup: MI_SQUAD.map((p) => p.playerName),
      bowlingAttack: MI_BOWLERS,
      squad: MI_SQUAD,
    },
    awayTeam: {
      code: 'CSK',
      name: 'Chennai Super Kings',
      accentColor: '#b45309',
      battingLineup: CSK_SQUAD.map((p) => p.playerName),
      bowlingAttack: CSK_BOWLERS,
      squad: CSK_SQUAD,
    },
    battingLineup: MI_SQUAD.map((p) => p.playerName),
    bowlingAttack: CSK_BOWLERS,
    innings2BattingLineup: CSK_SQUAD.map((p) => p.playerName),
    innings2BowlingAttack: MI_BOWLERS,
  },
  {
    id: 'eng-vs-sa',
    title: 'England vs South Africa · 2nd T20I',
    shortTitle: 'ENG vs SA',
    competition: 'T20 International Series',
    venue: 'Edgbaston, Birmingham',
    format: 'T20I',
    scheduleState: 'UPCOMING',
    scheduledAtIso: '2026-12-26T14:00:00.000Z',
    scheduledStartOffsetMinutes: 135,
    startTimeLabel: '14:00 UTC',
    homeTeam: {
      code: 'ENG',
      name: 'England',
      accentColor: '#1e40af',
      battingLineup: ENG_SQUAD.map((p) => p.playerName),
      bowlingAttack: ENG_BOWLERS,
      squad: ENG_SQUAD,
    },
    awayTeam: {
      code: 'SA',
      name: 'South Africa',
      accentColor: '#047857',
      battingLineup: SA_SQUAD.map((p) => p.playerName),
      bowlingAttack: SA_BOWLERS,
      squad: SA_SQUAD,
    },
    battingLineup: ENG_SQUAD.map((p) => p.playerName),
    bowlingAttack: SA_BOWLERS,
    innings2BattingLineup: SA_SQUAD.map((p) => p.playerName),
    innings2BowlingAttack: ENG_BOWLERS,
  },
  {
    id: 'nz-vs-pak',
    title: 'New Zealand vs Pakistan · 3rd T20I',
    shortTitle: 'NZ vs PAK',
    competition: 'Trans-Tasman & Asia T20 Tour',
    venue: 'Eden Park, Auckland',
    format: 'T20I',
    scheduleState: 'UPCOMING',
    scheduledAtIso: '2026-12-26T17:30:00.000Z',
    scheduledStartOffsetMinutes: 330,
    startTimeLabel: '17:30 UTC',
    homeTeam: {
      code: 'NZ',
      name: 'New Zealand',
      accentColor: '#0f172a',
      battingLineup: NZ_SQUAD.map((p) => p.playerName),
      bowlingAttack: NZ_BOWLERS,
      squad: NZ_SQUAD,
    },
    awayTeam: {
      code: 'PAK',
      name: 'Pakistan',
      accentColor: '#065f46',
      battingLineup: PAK_SQUAD.map((p) => p.playerName),
      bowlingAttack: PAK_BOWLERS,
      squad: PAK_SQUAD,
    },
    battingLineup: NZ_SQUAD.map((p) => p.playerName),
    bowlingAttack: PAK_BOWLERS,
    innings2BattingLineup: PAK_SQUAD.map((p) => p.playerName),
    innings2BowlingAttack: NZ_BOWLERS,
  },
];

function safeGetEnv(): Partial<EnvConfig> | undefined {
  try {
    return getEnv();
  } catch {
    return undefined;
  }
}

/**
 * Resolves the configuration-driven match catalog from env overrides and built-in fixtures.
 */
export function getMatchCatalog(envOverride?: Partial<EnvConfig>): MatchCatalogEntry[] {
  const env = envOverride ?? safeGetEnv();

  if (env?.MATCH_CATALOG_JSON) {
    try {
      const parsed = JSON.parse(env.MATCH_CATALOG_JSON) as unknown;
      const list = z.array(catalogEntrySchema).min(1).safeParse(parsed);
      if (list.success) {
        return list.data.map((entry) => ({
          ...entry,
          shortTitle: entry.shortTitle ?? `${entry.homeTeam.code} vs ${entry.awayTeam.code}`,
          innings2BattingLineup:
            entry.innings2BattingLineup ?? entry.awayTeam.battingLineup ?? entry.battingLineup,
          innings2BowlingAttack:
            entry.innings2BowlingAttack ?? entry.homeTeam.bowlingAttack ?? entry.bowlingAttack,
        }));
      }
    } catch {
      // Fall back to structured defaults when MATCH_CATALOG_JSON is malformed.
    }
  }

  return [buildDefaultPrimaryMatch(env), ...DEFAULT_SECONDARY_FIXTURES];
}

/**
 * Looks up metadata for a specific match ID, falling back to generic metadata for ad-hoc IDs.
 */
export function getMatchContextConfig(
  matchId: string,
  envOverride?: Partial<EnvConfig>,
): MatchCatalogEntry {
  const catalog = getMatchCatalog(envOverride);
  const found = catalog.find((entry) => entry.id === matchId);
  if (found) return found;

  const fallback = catalog[0] ?? buildDefaultPrimaryMatch(envOverride);
  return {
    ...fallback,
    id: matchId,
  };
}

/**
 * Builds normalized team player records for persistence in the `Players` table.
 */
export function buildMatchPlayersSeed(cfg: MatchCatalogEntry): UpsertMatchPlayerInput[] {
  const deriveTeamPlayers = (
    team: TeamIdentityConfig,
    fallbackLineup: readonly string[],
    fallbackBowlers: readonly string[],
  ): UpsertMatchPlayerInput[] => {
    if (team.squad && team.squad.length > 0) {
      return team.squad.map((p, idx) => ({
        teamCode: team.code,
        teamName: team.name,
        playerName: p.playerName,
        role: p.role,
        battingOrder: idx + 1,
        isCaptain: Boolean(p.isCaptain),
      }));
    }

    const bowlerSet = new Set(team.bowlingAttack ?? fallbackBowlers);
    const lineup = team.battingLineup ?? fallbackLineup;
    const seen = new Set<string>();
    const list: UpsertMatchPlayerInput[] = [];

    lineup.forEach((name, idx) => {
      if (seen.has(name)) return;
      seen.add(name);
      list.push({
        teamCode: team.code,
        teamName: team.name,
        playerName: name,
        role: bowlerSet.has(name) ? (idx < 7 ? 'All-Rounder' : 'Bowler') : 'Batter',
        battingOrder: idx + 1,
        isCaptain: idx === 0,
      });
    });

    for (const bowler of bowlerSet) {
      if (seen.has(bowler)) continue;
      seen.add(bowler);
      list.push({
        teamCode: team.code,
        teamName: team.name,
        playerName: bowler,
        role: 'Bowler',
        battingOrder: list.length + 1,
        isCaptain: false,
      });
    }

    return list;
  };

  return [
    ...deriveTeamPlayers(cfg.homeTeam, cfg.battingLineup, cfg.innings2BowlingAttack),
    ...deriveTeamPlayers(cfg.awayTeam, cfg.innings2BattingLineup, cfg.bowlingAttack),
  ];
}

/**
 * Returns configured live match IDs that should be initialized and ticked by the simulator.
 */
export function getConfiguredLiveMatchIds(envOverride?: Partial<EnvConfig>): string[] {
  return getMatchCatalog(envOverride)
    .filter((entry) => entry.scheduleState === 'LIVE')
    .map((entry) => entry.id);
}

/**
 * Returns configured upcoming scheduled fixtures.
 */
export function getUpcomingMatchConfigs(envOverride?: Partial<EnvConfig>): MatchCatalogEntry[] {
  return getMatchCatalog(envOverride).filter((entry) => entry.scheduleState === 'UPCOMING');
}
