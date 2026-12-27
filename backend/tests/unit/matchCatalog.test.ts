import { parseEnv } from '../../src/config/env';
import {
  buildMatchPlayersSeed,
  getConfiguredLiveMatchIds,
  getMatchCatalog,
  getMatchContextConfig,
  getUpcomingMatchConfigs,
} from '../../src/config/matches';
import { SimulatorApplicationService } from '../../src/application/services/SimulatorApplicationService';
import { EventBus } from '../../src/infrastructure/events/EventBus';
import { InMemoryMatchRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryMatchRepository';

describe('Configuration-driven Match Catalog & Team Players', () => {
  const baseEnv: NodeJS.ProcessEnv = {
    DATABASE_URL: 'postgresql://postgres:secret@localhost:5432/livecricket?schema=public',
    JWT_SECRET: 'super-secret-jwt-key',
  };

  it('builds default live and upcoming fixtures and respects team/venue env overrides', () => {
    const overridden = parseEnv({
      ...baseEnv,
      MATCH_HOME_CODE: 'RSA',
      MATCH_HOME_NAME: 'South Africa',
      MATCH_AWAY_CODE: 'WI',
      MATCH_AWAY_NAME: 'West Indies',
      MATCH_COMPETITION: 'Caribbean T20 Series',
      MATCH_VENUE: 'Kensington Oval, Barbados',
    });

    const primary = getMatchContextConfig('demo', overridden);
    expect(primary.shortTitle).toBe('RSA vs WI');
    expect(primary.competition).toBe('Caribbean T20 Series');
    expect(primary.venue).toBe('Kensington Oval, Barbados');
    expect(getConfiguredLiveMatchIds(overridden)).toContain('demo');
    expect(getUpcomingMatchConfigs(overridden).length).toBeGreaterThanOrEqual(2);
  });

  it('assigns opposing teams to batting vs bowling and seeds 22 players with team codes', async () => {
    const cfg = getMatchContextConfig('demo', parseEnv(baseEnv));
    const seededPlayers = buildMatchPlayersSeed(cfg);
    expect(seededPlayers).toHaveLength(22);
    expect(seededPlayers.filter((p) => p.teamCode === 'IND')).toHaveLength(11);
    expect(seededPlayers.filter((p) => p.teamCode === 'AUS')).toHaveLength(11);

    const repo = new InMemoryMatchRepository();
    const bus = new EventBus();
    const sim = new SimulatorApplicationService(repo, repo, bus, {
      maxOvers: 1,
      maxWickets: 10,
    });

    const match = await sim.ensureMatch('demo');
    expect(cfg.battingLineup).toContain(match.currentBatsman);
    expect(cfg.bowlingAttack).toContain(match.currentBowler);
    expect(cfg.innings2BowlingAttack).not.toContain(match.currentBowler);

    const persistedPlayers = await repo.getMatchPlayers('demo');
    expect(persistedPlayers).toHaveLength(22);

    // Complete Innings 1 (6 balls) -> Innings 2 switches to AUS batting vs IND bowling
    for (let i = 0; i < 6; i += 1) {
      await sim.simulateBall({ matchId: 'demo', forcedOutcome: 1 });
    }

    const innings2 = await repo.findById('demo');
    expect(innings2?.innings).toBe(2);
    expect(cfg.innings2BattingLineup).toContain(innings2?.currentBatsman);
    expect(cfg.innings2BowlingAttack).toContain(innings2?.currentBowler);
  });

  it('supports full MATCH_CATALOG_JSON configuration', () => {
    const catalogJson = JSON.stringify([
      {
        id: 'ashes-t20',
        title: 'England vs Australia · Ashes T20',
        competition: 'Ashes White-Ball Series',
        venue: "Lord's, London",
        format: 'T20I',
        scheduleState: 'LIVE',
        homeTeam: { code: 'ENG', name: 'England', accentColor: '#1e40af' },
        awayTeam: { code: 'AUS', name: 'Australia', accentColor: '#ca8a04' },
      },
      {
        id: 'bbl-final',
        title: 'Sydney Sixers vs Perth Scorchers',
        competition: 'Big Bash League',
        venue: 'SCG, Sydney',
        format: 'T20',
        scheduleState: 'UPCOMING',
        startTimeLabel: 'Tomorrow 19:15',
        homeTeam: { code: 'SIX', name: 'Sydney Sixers', accentColor: '#be185d' },
        awayTeam: { code: 'SCO', name: 'Perth Scorchers', accentColor: '#ea580c' },
      },
    ]);

    const parsed = parseEnv({ ...baseEnv, MATCH_CATALOG_JSON: catalogJson });
    const catalog = getMatchCatalog(parsed);
    expect(catalog).toHaveLength(2);
    expect(getConfiguredLiveMatchIds(parsed)).toEqual(['ashes-t20']);
    expect(getUpcomingMatchConfigs(parsed).map((m) => m.id)).toEqual(['bbl-final']);
  });
});
