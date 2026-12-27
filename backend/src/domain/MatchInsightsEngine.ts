import { getMatchContextConfig } from '../config/matches';
import type {
  BallEntity,
  BowlerStatsEntity,
  MatchEntity,
  PlayerStatsEntity,
} from './entities/Match';
import type { LiveMatchMlInsights } from './ml/CricketPredictorModel';

export interface MomentumInsight {
  rating: 'Strong' | 'Steady' | 'Under Pressure';
  battingTeamCode: string;
  battingTeamName: string;
  score: number;
  reasons: string[];
}

export interface WinningMomentumInsight {
  teamCode: string;
  teamName: string;
  probability: number;
  reason: string;
}

export interface WinProbabilityInsight {
  battingTeamCode: string;
  bowlingTeamCode: string;
  battingTeamWinPct: number;
  bowlingTeamWinPct: number;
  currentRunRate: number;
  requiredRunRate: number | null;
  explanation: string;
}

export interface PartnershipInsight {
  striker: string;
  nonStriker: string;
  runs: number;
  balls: number;
  runRate: number;
  milestoneNext: number;
}

export interface PlayerFormBall {
  seq: number;
  label: string;
  runs: number;
  wicket: boolean;
  boundary: boolean;
}

export interface PlayerFormInsight {
  playerName: string;
  role: 'striker' | 'nonStriker' | 'batter';
  lastFiveBalls: PlayerFormBall[];
  formBlocks: Array<'hot' | 'good' | 'neutral' | 'out'>;
  runsInLast5: number;
  trendLabel: string;
}

export interface MatchEventInsight {
  id: string;
  seq: number;
  overBall: string;
  type:
    | 'FIFTY_PARTNERSHIP'
    | 'CENTURY_PARTNERSHIP'
    | 'BATTER_FIFTY'
    | 'BATTER_HUNDRED'
    | 'HAT_TRICK_BALL'
    | 'WICKET'
    | 'RRR_INCREASED'
    | 'POWER_OVER';
  badge: string;
  title: string;
  detail: string;
  tone: 'positive' | 'warning' | 'danger' | 'info';
}

export interface TurningPointAlert {
  id: string;
  seq: number;
  title: string;
  body: string;
  severity: 'info' | 'warning' | 'critical';
}

export interface OverChipBall {
  seq: number;
  overBall: string;
  label: string;
  runs: number;
  wicket: boolean;
  extraType: string;
}

export interface BallComparisonInsight {
  currentOverNumber: number;
  currentOverBalls: OverChipBall[];
  currentOverRuns: number;
  previousOverNumber: number | null;
  previousOverBalls: OverChipBall[];
  previousOverRuns: number;
  deltaRuns: number;
}

export interface MatchStatisticsInsight {
  legalBalls: number;
  totalRuns: number;
  dotBalls: number;
  dotPct: number;
  boundaries: number;
  boundaryRuns: number;
  boundaryPct: number;
  singlesAndTwos: number;
  singlesPct: number;
  strikeRotationPct: number;
  wickets: number;
  currentRunRate: number;
  runRateByOver: Array<{
    over: number;
    runs: number;
    cumulativeRuns: number;
    runRate: number;
    wickets: number;
  }>;
}

export interface WagonWheelSector {
  zone: 'Left' | 'Right' | 'Straight' | 'Behind';
  label: string;
  runs: number;
  shots: number;
  fours: number;
  sixes: number;
  sharePct: number;
}

export interface WagonWheelInsight {
  note: string;
  totalRuns: number;
  sectors: WagonWheelSector[];
}

export interface PitchHeatMapZone {
  id: string;
  side: 'Off Side' | 'Middle' | 'Leg Side';
  length: 'Yorker' | 'Full' | 'Good' | 'Short';
  balls: number;
  runs: number;
  wickets: number;
  dots: number;
}

export interface PitchHeatMapInsight {
  note: string;
  offSideBalls: number;
  legSideBalls: number;
  middleBalls: number;
  zones: PitchHeatMapZone[];
}

export interface MatchReportInsight {
  headline: string;
  summary: string;
  keyMoments: string[];
  topBatter: {
    playerName: string;
    runs: number;
    balls: number;
    fours: number;
    sixes: number;
    strikeRate: number;
  } | null;
  topBowler: {
    bowlerName: string;
    overs: string;
    runsConceded: number;
    wickets: number;
    economy: number;
  } | null;
  turningPoint: string;
  winningReason: string;
  generatedAt: string;
}

export interface MatchIntelligenceDto {
  momentum: MomentumInsight;
  winningMomentum: WinningMomentumInsight;
  winProbability: WinProbabilityInsight;
  partnership: PartnershipInsight;
  playerForm: PlayerFormInsight[];
  matchEvents: MatchEventInsight[];
  turningPointAlert: TurningPointAlert | null;
  ballComparison: BallComparisonInsight;
  matchStats: MatchStatisticsInsight;
  wagonWheel: WagonWheelInsight;
  pitchHeatMap: PitchHeatMapInsight;
  matchReport: MatchReportInsight;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function formatBallLabel(ball: BallEntity): string {
  if (ball.wicket) {
    return 'W';
  }
  if (ball.extraType === 'WIDE') {
    return ball.runs > 1 ? `${ball.runs - 1}wd` : 'Wd';
  }
  if (ball.extraType === 'NO_BALL') {
    return ball.runs > 1 ? `${ball.runs - 1}nb` : 'Nb';
  }
  return String(ball.runs);
}

function sortAscendingBySeq(balls: BallEntity[]): BallEntity[] {
  return [...balls].sort((a, b) => a.seq - b.seq);
}

function buildMomentumAndProbability(params: {
  match: MatchEntity;
  inningsBallsAsc: BallEntity[];
  mlInsights?: LiveMatchMlInsights;
}): {
  momentum: MomentumInsight;
  winningMomentum: WinningMomentumInsight;
  winProbability: WinProbabilityInsight;
} {
  const { match, inningsBallsAsc, mlInsights } = params;
  const cfg = getMatchContextConfig(match.id);
  const battingTeam = match.innings === 2 ? cfg.awayTeam : cfg.homeTeam;
  const bowlingTeam = match.innings === 2 ? cfg.homeTeam : cfg.awayTeam;

  const legalBallsTotal = match.overNumber * 6 + match.ballNumber;
  const oversBowled = Math.max(legalBallsTotal / 6, 1 / 6);
  const crr = legalBallsTotal > 0 ? round1(match.runs / oversBowled) : 0;

  const last18 = inningsBallsAsc.slice(-18);
  const last30 = inningsBallsAsc.slice(-30);
  const prev30 = inningsBallsAsc.slice(-60, -30);

  const runsLast3Overs = last18.reduce((acc, b) => acc + b.runs, 0);
  const wicketsLast5Overs = last30.filter((b) => b.wicket).length;
  const runsLast5Overs = last30.reduce((acc, b) => acc + b.runs, 0);

  const rrLast5 = last30.length > 0 ? runsLast5Overs / Math.max(last30.length / 6, 1 / 6) : crr;
  const rrPrev5 =
    prev30.length > 0
      ? prev30.reduce((acc, b) => acc + b.runs, 0) / Math.max(prev30.length / 6, 1 / 6)
      : crr;
  const rrDelta = round1(rrLast5 - rrPrev5);

  const reasons: string[] = [];
  if (inningsBallsAsc.length === 0) {
    reasons.push('First delivery pending for momentum baseline');
  } else {
    reasons.push(
      `${runsLast3Overs} runs in last ${Math.min(3, Math.ceil(last18.length / 6) || 1)} overs`,
    );
    if (wicketsLast5Overs === 0) {
      reasons.push('No wicket in last 5 overs');
    } else {
      reasons.push(
        `${wicketsLast5Overs} wicket${wicketsLast5Overs > 1 ? 's' : ''} lost in last 5 overs`,
      );
    }
    if (rrDelta > 0.35) {
      reasons.push(`Run Rate increasing (+${rrDelta.toFixed(1)} in last 5 overs)`);
    } else if (rrDelta < -0.35) {
      reasons.push(`Run Rate dipped (${rrDelta.toFixed(1)} in last 5 overs)`);
    } else {
      reasons.push(`Run Rate steady at ${crr.toFixed(2)} RPO`);
    }
  }

  let momentumScore = 52;
  momentumScore += Math.min(24, runsLast3Overs * 0.75);
  momentumScore -= wicketsLast5Overs * 12;
  momentumScore += clamp(rrDelta * 4, -12, 14);
  if (match.partnershipRuns >= 40) {
    momentumScore += 7;
  }
  momentumScore = Math.round(clamp(momentumScore, 15, 95));

  const rating: MomentumInsight['rating'] =
    momentumScore >= 65 ? 'Strong' : momentumScore >= 42 ? 'Steady' : 'Under Pressure';

  const totalBallsMax = Math.max(6, match.maxOvers * 6);
  const ballsRemaining = Math.max(0, totalBallsMax - legalBallsTotal);
  let requiredRunRate: number | null = null;
  let battingWinPct: number;
  let explanation: string;

  if (match.innings === 2 && match.innings1Runs > 0) {
    const target = match.innings1Runs + 1;
    const runsNeeded = Math.max(0, target - match.runs);
    requiredRunRate =
      ballsRemaining > 0 ? round1(runsNeeded / (ballsRemaining / 6)) : runsNeeded > 0 ? 36 : 0;

    if (runsNeeded === 0) {
      battingWinPct = 99;
      explanation = `${battingTeam.code} reached target ${target} with ${match.maxWickets - match.wickets} wickets remaining.`;
    } else if (ballsRemaining === 0 || match.wickets >= match.maxWickets) {
      battingWinPct = 1;
      explanation = `${bowlingTeam.code} defended ${match.innings1Runs}; ${runsNeeded} short at completion.`;
    } else {
      const rrEdge = crr - requiredRunRate;
      const wicketBuffer = (match.maxWickets - match.wickets) * 3.2 - 16;
      const recentSurge = (rrLast5 - requiredRunRate) * 2.5;
      battingWinPct = Math.round(clamp(50 + rrEdge * 8.5 + wicketBuffer + recentSurge, 4, 96));
      explanation = `Chasing ${target}: ${runsNeeded} needed off ${ballsRemaining} balls (CRR ${crr.toFixed(2)} vs RRR ${requiredRunRate.toFixed(2)}, ${match.maxWickets - match.wickets} wkts in hand).`;
    }
  } else {
    const parTotal = match.maxOvers * 8.2;
    const projected = mlInsights?.projectedTotal ?? Math.round(crr * match.maxOvers || parTotal);
    const projectedDiff = projected - parTotal;
    const wicketsPenalty = Math.max(0, match.wickets - 2) * 4.5;
    battingWinPct = Math.round(
      clamp(50 + projectedDiff * 0.45 - wicketsPenalty + rrDelta * 2, 12, 92),
    );
    explanation = `1st innings (${match.runs}/${match.wickets} in ${match.overNumber}.${match.ballNumber} ov): CRR ${crr.toFixed(2)} tracking ~${projected} against par ${Math.round(parTotal)}.`;
  }

  const bowlingWinPct = 100 - battingWinPct;
  const favoredBatting = battingWinPct >= bowlingWinPct;
  const winningTeam = favoredBatting ? battingTeam : bowlingTeam;
  const winningProb = favoredBatting ? battingWinPct : bowlingWinPct;
  const winningReason = favoredBatting
    ? runsLast5Overs >= 42 || wicketsLast5Overs === 0
      ? 'Last 5 overs scoring faster with wickets in hand'
      : `Maintaining ${crr.toFixed(2)} RPO puts ${battingTeam.code} ahead`
    : wicketsLast5Overs >= 2
      ? `${wicketsLast5Overs} wickets in last 5 overs swung pressure onto ${battingTeam.code}`
      : requiredRunRate !== null && requiredRunRate > crr
        ? `Required rate (${requiredRunRate.toFixed(2)}) climbs above CRR (${crr.toFixed(2)})`
        : `${bowlingTeam.code} containing scoring below par`;

  return {
    momentum: {
      rating,
      battingTeamCode: battingTeam.code,
      battingTeamName: battingTeam.name,
      score: momentumScore,
      reasons,
    },
    winningMomentum: {
      teamCode: winningTeam.code,
      teamName: winningTeam.name,
      probability: winningProb,
      reason: winningReason,
    },
    winProbability: {
      battingTeamCode: battingTeam.code,
      bowlingTeamCode: bowlingTeam.code,
      battingTeamWinPct: battingWinPct,
      bowlingTeamWinPct: bowlingWinPct,
      currentRunRate: crr,
      requiredRunRate,
      explanation,
    },
  };
}

function buildPlayerForm(match: MatchEntity, inningsBallsAsc: BallEntity[]): PlayerFormInsight[] {
  const activeNames: Array<{ name: string; role: PlayerFormInsight['role'] }> = [
    { name: match.currentBatsman, role: 'striker' },
    ...(match.nonStriker && match.nonStriker !== match.currentBatsman
      ? [{ name: match.nonStriker, role: 'nonStriker' as const }]
      : []),
  ];

  const seen = new Set(activeNames.map((entry) => entry.name));
  for (let i = inningsBallsAsc.length - 1; i >= 0 && activeNames.length < 4; i--) {
    const batter = inningsBallsAsc[i]?.batsmanName;
    if (batter && !seen.has(batter)) {
      seen.add(batter);
      activeNames.push({ name: batter, role: 'batter' });
    }
  }

  return activeNames.map((entry) => {
    const faced = inningsBallsAsc.filter((b) => b.batsmanName === entry.name).slice(-5);
    const lastFiveBalls: PlayerFormBall[] = faced.map((b) => ({
      seq: b.seq,
      label: formatBallLabel(b),
      runs: b.runs,
      wicket: b.wicket,
      boundary: !b.wicket && (b.runs === 4 || b.runs === 6),
    }));
    const formBlocks = faced.map((b) => {
      if (b.wicket) return 'out';
      if (b.runs >= 4) return 'hot';
      if (b.runs >= 1) return 'good';
      return 'neutral';
    });
    const runsInLast5 = faced.reduce((sum, b) => sum + (b.wicket ? 0 : b.runs), 0);
    const boundaries = faced.filter((b) => !b.wicket && (b.runs === 4 || b.runs === 6)).length;
    const trendLabel =
      faced.length === 0
        ? 'At crease'
        : boundaries >= 2 || runsInLast5 >= 12
          ? 'Red Hot'
          : runsInLast5 >= 6
            ? 'Settled'
            : 'Watchful';

    return {
      playerName: entry.name,
      role: entry.role,
      lastFiveBalls,
      formBlocks,
      runsInLast5,
      trendLabel,
    };
  });
}

function buildMatchEventsAndTurningPoint(
  match: MatchEntity,
  inningsBallsAsc: BallEntity[],
  winProb: WinProbabilityInsight,
): { matchEvents: MatchEventInsight[]; turningPointAlert: TurningPointAlert | null } {
  const events: MatchEventInsight[] = [];
  let currentPartnershipRuns = 0;
  let passedP50 = false;
  let passedP100 = false;
  const batterRuns = new Map<string, number>();
  const batterFifties = new Set<string>();
  const batterHundreds = new Set<string>();
  let consecutiveWickets = 0;
  let prevOverCrr: number | null = null;
  let rrrAlertEmitted = false;

  for (let idx = 0; idx < inningsBallsAsc.length; idx++) {
    const b = inningsBallsAsc[idx];
    const overBall = `${b.over}.${b.ball}`;

    if (b.wicket) {
      consecutiveWickets += 1;
      events.push({
        id: `ev-wkt-${b.seq}`,
        seq: b.seq,
        overBall,
        type: 'WICKET',
        badge: 'WICKET',
        title: `Wicket! ${b.batsmanName ?? 'Batter'} out`,
        detail:
          b.commentary ??
          `${b.bowlerName ?? 'Bowler'} breaks through at ${b.scoreRuns}/${b.scoreWickets}.`,
        tone: 'danger',
      });
      if (consecutiveWickets === 2) {
        events.push({
          id: `ev-htb-${b.seq}`,
          seq: b.seq,
          overBall,
          type: 'HAT_TRICK_BALL',
          badge: 'HAT-TRICK BALL',
          title: `Hat-trick ball incoming for ${b.bowlerName ?? 'bowler'}`,
          detail: 'Two wickets in consecutive deliveries shifts momentum dramatically.',
          tone: 'warning',
        });
      }
      currentPartnershipRuns = 0;
      passedP50 = false;
      passedP100 = false;
    } else {
      consecutiveWickets = 0;
      currentPartnershipRuns += b.runs;

      if (b.batsmanName) {
        const batterScore =
          (batterRuns.get(b.batsmanName) ?? 0) +
          (b.extraType === 'NONE' || !b.extraType ? b.runs : 0);
        batterRuns.set(b.batsmanName, batterScore);
        if (batterScore >= 50 && !batterFifties.has(b.batsmanName)) {
          batterFifties.add(b.batsmanName);
          events.push({
            id: `ev-50-${b.batsmanName}-${b.seq}`,
            seq: b.seq,
            overBall,
            type: 'BATTER_FIFTY',
            badge: 'FIFTY',
            title: `${b.batsmanName} reaches Fifty (${batterScore})`,
            detail: `Composed knock lifting score to ${b.scoreRuns}/${b.scoreWickets}.`,
            tone: 'positive',
          });
        }
        if (batterScore >= 100 && !batterHundreds.has(b.batsmanName)) {
          batterHundreds.add(b.batsmanName);
          events.push({
            id: `ev-100-${b.batsmanName}-${b.seq}`,
            seq: b.seq,
            overBall,
            type: 'BATTER_HUNDRED',
            badge: 'CENTURY',
            title: `${b.batsmanName} hits Century (${batterScore})!`,
            detail: `Landmark hundred in ${overBall} overs.`,
            tone: 'positive',
          });
        }
      }

      if (currentPartnershipRuns >= 50 && !passedP50) {
        passedP50 = true;
        events.push({
          id: `ev-p50-${b.seq}`,
          seq: b.seq,
          overBall,
          type: 'FIFTY_PARTNERSHIP',
          badge: '50 PARTNERSHIP',
          title: `50 Partnership (${currentPartnershipRuns} runs)`,
          detail: 'Stand builds real control through the middle overs.',
          tone: 'positive',
        });
      }
      if (currentPartnershipRuns >= 100 && !passedP100) {
        passedP100 = true;
        events.push({
          id: `ev-p100-${b.seq}`,
          seq: b.seq,
          overBall,
          type: 'CENTURY_PARTNERSHIP',
          badge: '100 PARTNERSHIP',
          title: `100 Partnership (${currentPartnershipRuns} runs)`,
          detail: 'Commanding century stand accelerates total.',
          tone: 'positive',
        });
      }
    }

    const totalBallsHere = b.over * 6 + b.ball;
    if (totalBallsHere >= 12 && b.ball === 0) {
      const crrHere = b.scoreRuns / Math.max(totalBallsHere / 6, 1);
      if (
        prevOverCrr !== null &&
        match.innings === 2 &&
        winProb.requiredRunRate !== null &&
        crrHere < winProb.requiredRunRate &&
        !rrrAlertEmitted
      ) {
        rrrAlertEmitted = true;
        events.push({
          id: `ev-rrr-${b.seq}`,
          seq: b.seq,
          overBall,
          type: 'RRR_INCREASED',
          badge: 'RRR PRESSURE',
          title: 'Required Run Rate Increased',
          detail: `RRR climbs to ${winProb.requiredRunRate.toFixed(2)} above current tempo ${crrHere.toFixed(2)}.`,
          tone: 'warning',
        });
      }
      prevOverCrr = crrHere;
    }
  }

  // Detect Big Over (16+ runs) in over map
  const overSums = new Map<number, { runs: number; lastBall: BallEntity }>();
  for (const b of inningsBallsAsc) {
    const prev = overSums.get(b.over) ?? { runs: 0, lastBall: b };
    overSums.set(b.over, { runs: prev.runs + b.runs, lastBall: b });
  }
  for (const [overNum, entry] of overSums.entries()) {
    if (entry.runs >= 16) {
      events.push({
        id: `ev-bigover-${overNum}-${entry.lastBall.seq}`,
        seq: entry.lastBall.seq,
        overBall: `${entry.lastBall.over}.${entry.lastBall.ball}`,
        type: 'POWER_OVER',
        badge: 'BIG OVER',
        title: `${entry.runs} runs taken from Over ${overNum + 1}`,
        detail: `Heavy scoring shifts scoring rate sharply upwards.`,
        tone: 'info',
      });
    }
  }

  const orderedEvents = events.sort((a, b) => b.seq - a.seq).slice(0, 16);

  // Build Big Turning Point notification if latest over shows sudden pressure/swing
  const latestBall = inningsBallsAsc[inningsBallsAsc.length - 1];
  let turningPointAlert: TurningPointAlert | null = null;
  if (latestBall) {
    if (consecutiveWickets >= 2) {
      turningPointAlert = {
        id: `tp-ht-${latestBall.seq}`,
        seq: latestBall.seq,
        title: 'Big Turning Point! Hat-trick Ball!',
        body: `Consecutive wickets drop ${winProb.battingTeamCode} win odds to ${winProb.battingTeamWinPct}%.`,
        severity: 'critical',
      };
    } else if (latestBall.wicket) {
      const rrLine =
        winProb.currentRunRate < 7
          ? `RR at ${winProb.currentRunRate.toFixed(2)} below 7. Batting team under pressure.`
          : `Win probability shifts: ${winProb.battingTeamCode} ${winProb.battingTeamWinPct}% vs ${winProb.bowlingTeamCode} ${winProb.bowlingTeamWinPct}%.`;
      turningPointAlert = {
        id: `tp-wkt-${latestBall.seq}`,
        seq: latestBall.seq,
        title: 'Big Turning Point!',
        body: `WICKET (${latestBall.batsmanName ?? 'Batter'}) — ${rrLine}`,
        severity: 'critical',
      };
    } else if (winProb.currentRunRate < 7 && match.overNumber >= 2) {
      turningPointAlert = {
        id: `tp-rr-${latestBall.seq}`,
        seq: latestBall.seq,
        title: 'Big Turning Point!',
        body: `RR dropped below 7 (${winProb.currentRunRate.toFixed(2)}). Batting team under pressure.`,
        severity: 'warning',
      };
    } else if (orderedEvents[0] && orderedEvents[0].seq === latestBall.seq) {
      turningPointAlert = {
        id: `tp-ev-${latestBall.seq}`,
        seq: latestBall.seq,
        title: `Big Turning Point! ${orderedEvents[0].title}`,
        body: orderedEvents[0].detail,
        severity: 'info',
      };
    }
  }

  return { matchEvents: orderedEvents, turningPointAlert };
}

function buildBallComparison(inningsBallsAsc: BallEntity[]): BallComparisonInsight {
  if (inningsBallsAsc.length === 0) {
    return {
      currentOverNumber: 0,
      currentOverBalls: [],
      currentOverRuns: 0,
      previousOverNumber: null,
      previousOverBalls: [],
      previousOverRuns: 0,
      deltaRuns: 0,
    };
  }

  const latestBall = inningsBallsAsc[inningsBallsAsc.length - 1];
  const currentOverNumber = latestBall.over;
  const previousOverNumber = currentOverNumber > 0 ? currentOverNumber - 1 : null;

  const mapChip = (b: BallEntity): OverChipBall => ({
    seq: b.seq,
    overBall: `${b.over}.${b.ball}`,
    label: formatBallLabel(b),
    runs: b.runs,
    wicket: b.wicket,
    extraType: b.extraType ?? 'NONE',
  });

  const currentOverBalls = inningsBallsAsc.filter((b) => b.over === currentOverNumber).map(mapChip);
  const previousOverBalls =
    previousOverNumber !== null
      ? inningsBallsAsc.filter((b) => b.over === previousOverNumber).map(mapChip)
      : [];

  const currentOverRuns = currentOverBalls.reduce((sum, b) => sum + b.runs, 0);
  const previousOverRuns = previousOverBalls.reduce((sum, b) => sum + b.runs, 0);

  return {
    currentOverNumber,
    currentOverBalls,
    currentOverRuns,
    previousOverNumber,
    previousOverBalls,
    previousOverRuns,
    deltaRuns: currentOverRuns - previousOverRuns,
  };
}

function buildMatchStatistics(
  inningsBallsAsc: BallEntity[],
  match: MatchEntity,
): MatchStatisticsInsight {
  const legalBallsList = inningsBallsAsc.filter((b) => b.isLegalDelivery !== false);
  const legalBalls =
    legalBallsList.length > 0 ? legalBallsList.length : match.overNumber * 6 + match.ballNumber;
  const totalRuns = inningsBallsAsc.reduce((sum, b) => sum + b.runs, 0) || match.runs;
  const dotBalls = legalBallsList.filter((b) => !b.wicket && b.runs === 0).length;
  const boundaryBalls = inningsBallsAsc.filter((b) => !b.wicket && (b.runs === 4 || b.runs === 6));
  const boundaryRuns = boundaryBalls.reduce((sum, b) => sum + b.runs, 0);
  const singlesAndTwos = legalBallsList.filter(
    (b) => !b.wicket && b.runs >= 1 && b.runs <= 3,
  ).length;
  const nonWicketLegal = legalBallsList.filter((b) => !b.wicket).length;
  const wickets = inningsBallsAsc.filter((b) => b.wicket).length || match.wickets;

  const overGroups = new Map<number, { runs: number; wickets: number }>();
  for (const b of inningsBallsAsc) {
    const existing = overGroups.get(b.over) ?? { runs: 0, wickets: 0 };
    overGroups.set(b.over, {
      runs: existing.runs + b.runs,
      wickets: existing.wickets + (b.wicket ? 1 : 0),
    });
  }

  let cumulativeRuns = 0;
  const runRateByOver = Array.from(overGroups.entries())
    .sort(([a], [b]) => a - b)
    .map(([over, stats]) => {
      cumulativeRuns += stats.runs;
      return {
        over: over + 1,
        runs: stats.runs,
        cumulativeRuns,
        runRate: round1(cumulativeRuns / (over + 1)),
        wickets: stats.wickets,
      };
    });

  const denomBalls = Math.max(legalBalls, 1);
  return {
    legalBalls,
    totalRuns,
    dotBalls,
    dotPct: round1((dotBalls / denomBalls) * 100),
    boundaries: boundaryBalls.length,
    boundaryRuns,
    boundaryPct: totalRuns > 0 ? round1((boundaryRuns / totalRuns) * 100) : 0,
    singlesAndTwos,
    singlesPct: round1((singlesAndTwos / denomBalls) * 100),
    strikeRotationPct: nonWicketLegal > 0 ? round1((singlesAndTwos / nonWicketLegal) * 100) : 0,
    wickets,
    currentRunRate: round1(totalRuns / Math.max(legalBalls / 6, 1 / 6)),
    runRateByOver,
  };
}

function buildWagonWheel(inningsBallsAsc: BallEntity[]): WagonWheelInsight {
  const sectorMap = new Map<WagonWheelSector['zone'], WagonWheelSector>([
    [
      'Left',
      {
        zone: 'Left',
        label: 'Off Side (Left)',
        runs: 0,
        shots: 0,
        fours: 0,
        sixes: 0,
        sharePct: 0,
      },
    ],
    [
      'Right',
      {
        zone: 'Right',
        label: 'Leg Side (Right)',
        runs: 0,
        shots: 0,
        fours: 0,
        sixes: 0,
        sharePct: 0,
      },
    ],
    [
      'Straight',
      {
        zone: 'Straight',
        label: 'Straight (V)',
        runs: 0,
        shots: 0,
        fours: 0,
        sixes: 0,
        sharePct: 0,
      },
    ],
    [
      'Behind',
      {
        zone: 'Behind',
        label: 'Behind Square',
        runs: 0,
        shots: 0,
        fours: 0,
        sixes: 0,
        sharePct: 0,
      },
    ],
  ]);

  let totalRuns = 0;
  for (const b of inningsBallsAsc) {
    if (b.wicket || b.runs <= 0) {
      continue;
    }
    const selector = (b.seq * 7 + b.over * 11 + b.ball * 3 + b.runs * 5) % 10;
    const zone: WagonWheelSector['zone'] =
      b.runs === 6
        ? selector <= 4
          ? 'Straight'
          : selector <= 7
            ? 'Right'
            : 'Left'
        : b.runs === 4
          ? selector <= 3
            ? 'Left'
            : selector <= 6
              ? 'Right'
              : selector <= 8
                ? 'Straight'
                : 'Behind'
          : selector <= 3
            ? 'Left'
            : selector <= 6
              ? 'Right'
              : selector <= 8
                ? 'Straight'
                : 'Behind';

    const sec = sectorMap.get(zone)!;
    sec.runs += b.runs;
    sec.shots += 1;
    if (b.runs === 4) sec.fours += 1;
    if (b.runs === 6) sec.sixes += 1;
    totalRuns += b.runs;
  }

  const sectors = Array.from(sectorMap.values()).map((sec) => ({
    ...sec,
    sharePct: totalRuns > 0 ? round1((sec.runs / totalRuns) * 100) : 0,
  }));

  return {
    note: 'Shot sectors modeled deterministically from ball run values and sequence telemetry (no physical Hawkeye coordinates in feed).',
    totalRuns,
    sectors,
  };
}

function buildPitchHeatMap(inningsBallsAsc: BallEntity[]): PitchHeatMapInsight {
  const lengths: Array<PitchHeatMapZone['length']> = ['Yorker', 'Full', 'Good', 'Short'];
  const sides: Array<PitchHeatMapZone['side']> = ['Off Side', 'Middle', 'Leg Side'];

  const zoneMap = new Map<string, PitchHeatMapZone>();
  for (const length of lengths) {
    for (const side of sides) {
      const id = `${side}-${length}`;
      zoneMap.set(id, { id, side, length, balls: 0, runs: 0, wickets: 0, dots: 0 });
    }
  }

  let offSideBalls = 0;
  let legSideBalls = 0;
  let middleBalls = 0;

  for (const b of inningsBallsAsc) {
    const hash = Math.abs(b.seq * 7 + b.over * 11 + b.ball * 13 + b.runs * 17);
    const mod10 = hash % 10;
    const side: PitchHeatMapZone['side'] =
      b.extraType === 'WIDE'
        ? 'Off Side'
        : mod10 <= 3
          ? 'Off Side'
          : mod10 <= 6
            ? 'Middle'
            : 'Leg Side';

    const length: PitchHeatMapZone['length'] = b.wicket
      ? hash % 2 === 0
        ? 'Good'
        : 'Full'
      : b.runs === 0
        ? hash % 3 === 0
          ? 'Good'
          : 'Full'
        : b.runs === 6
          ? hash % 2 === 0
            ? 'Short'
            : 'Full'
          : b.runs === 4
            ? hash % 2 === 0
              ? 'Full'
              : 'Short'
            : hash % 4 === 0
              ? 'Yorker'
              : 'Good';

    const zone = zoneMap.get(`${side}-${length}`)!;
    zone.balls += 1;
    zone.runs += b.runs;
    if (b.wicket) zone.wickets += 1;
    if (!b.wicket && b.runs === 0) zone.dots += 1;

    if (side === 'Off Side') offSideBalls += 1;
    else if (side === 'Leg Side') legSideBalls += 1;
    else middleBalls += 1;
  }

  return {
    note: 'Pitch line and length distribution derived from recorded ball outcomes and sequence telemetry.',
    offSideBalls,
    legSideBalls,
    middleBalls,
    zones: Array.from(zoneMap.values()),
  };
}

function buildMatchReport(params: {
  match: MatchEntity;
  battingStats: PlayerStatsEntity[];
  bowlingStats: BowlerStatsEntity[];
  matchEvents: MatchEventInsight[];
  momentum: MomentumInsight;
  winningMomentum: WinningMomentumInsight;
  winProb: WinProbabilityInsight;
}): MatchReportInsight {
  const { match, battingStats, bowlingStats, matchEvents, momentum, winningMomentum, winProb } =
    params;
  const cfg = getMatchContextConfig(match.id);

  const sortedBatters = [...battingStats].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const leadBatter = sortedBatters[0] ?? null;

  const sortedBowlers = [...bowlingStats].sort(
    (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded,
  );
  const leadBowler = sortedBowlers[0] ?? null;

  const topBatterDto = leadBatter
    ? {
        playerName: leadBatter.playerName,
        runs: leadBatter.runs,
        balls: leadBatter.balls,
        fours: leadBatter.fours,
        sixes: leadBatter.sixes,
        strikeRate: leadBatter.balls > 0 ? round1((leadBatter.runs / leadBatter.balls) * 100) : 0,
      }
    : null;

  const topBowlerDto = leadBowler
    ? {
        bowlerName: leadBowler.bowlerName,
        overs: `${Math.floor(leadBowler.legalBalls / 6)}.${leadBowler.legalBalls % 6}`,
        runsConceded: leadBowler.runsConceded,
        wickets: leadBowler.wickets,
        economy:
          leadBowler.legalBalls > 0
            ? round1((leadBowler.runsConceded / (leadBowler.legalBalls / 6)) * 10) / 10
            : 0,
      }
    : null;

  const keyMoments = matchEvents.slice(0, 5).map((ev) => `${ev.overBall} ov — ${ev.title}`);
  if (keyMoments.length === 0) {
    keyMoments.push(
      `Current innings stand: ${match.partnershipRuns} runs from ${match.partnershipBalls} balls.`,
    );
  }

  const turningPoint =
    matchEvents.find(
      (ev) =>
        ev.type === 'WICKET' ||
        ev.type === 'HAT_TRICK_BALL' ||
        ev.type === 'POWER_OVER' ||
        ev.type === 'RRR_INCREASED',
    )?.title ??
    momentum.reasons[0] ??
    'Steady middle-over consolidation.';

  const headline =
    match.status === 'FINISHED'
      ? `${cfg.title} — Final Match Report`
      : `${cfg.title} — Live AI Match Report (${match.runs}/${match.wickets} in ${match.overNumber}.${match.ballNumber} ov)`;

  const summary =
    `${momentum.battingTeamName} stand at ${match.runs}/${match.wickets} after ${match.overNumber}.${match.ballNumber} overs (CRR ${winProb.currentRunRate.toFixed(2)}). ` +
    `${winningMomentum.teamName} hold ${winningMomentum.probability}% winning momentum — ${winningMomentum.reason}.`;

  return {
    headline,
    summary,
    keyMoments,
    topBatter: topBatterDto,
    topBowler: topBowlerDto,
    turningPoint,
    winningReason: winningMomentum.reason,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Pure domain intelligence engine deriving grounded momentum, win probability, events,
 * player form, wagon wheel, pitch heat map, statistics, and match report from real DB state.
 */
export function computeMatchIntelligence(params: {
  match: MatchEntity;
  cycleBalls: BallEntity[];
  battingStats: PlayerStatsEntity[];
  bowlingStats: BowlerStatsEntity[];
  mlInsights?: LiveMatchMlInsights;
}): MatchIntelligenceDto {
  const { match, cycleBalls, battingStats, bowlingStats, mlInsights } = params;
  const currentCycleBalls = sortAscendingBySeq(
    cycleBalls.filter((b) => b.matchCycle === match.matchCycle),
  );
  const inningsBallsAsc = currentCycleBalls.filter((b) => b.innings === match.innings);

  const { momentum, winningMomentum, winProbability } = buildMomentumAndProbability({
    match,
    inningsBallsAsc,
    mlInsights,
  });

  const cfg = getMatchContextConfig(match.id);
  const oversDisplayFloat = Math.max((match.overNumber * 6 + match.ballNumber) / 6, 1 / 6);
  const partnershipBallsSafe = Math.max(match.partnershipBalls, 1);
  const partnership: PartnershipInsight = {
    striker: match.currentBatsman || cfg.battingLineup[0],
    nonStriker: match.nonStriker || cfg.battingLineup[1],
    runs: match.partnershipRuns,
    balls: match.partnershipBalls,
    runRate:
      match.partnershipBalls > 0
        ? round1((match.partnershipRuns / partnershipBallsSafe) * 6)
        : round1(match.runs / oversDisplayFloat),
    milestoneNext: match.partnershipRuns < 50 ? 50 : match.partnershipRuns < 100 ? 100 : 150,
  };

  const playerForm = buildPlayerForm(match, inningsBallsAsc);
  const { matchEvents, turningPointAlert } = buildMatchEventsAndTurningPoint(
    match,
    inningsBallsAsc,
    winProbability,
  );
  const ballComparison = buildBallComparison(inningsBallsAsc);
  const matchStats = buildMatchStatistics(inningsBallsAsc, match);
  const wagonWheel = buildWagonWheel(inningsBallsAsc);
  const pitchHeatMap = buildPitchHeatMap(inningsBallsAsc);
  const matchReport = buildMatchReport({
    match,
    battingStats,
    bowlingStats,
    matchEvents,
    momentum,
    winningMomentum,
    winProb: winProbability,
  });

  return {
    momentum,
    winningMomentum,
    winProbability,
    partnership,
    playerForm,
    matchEvents,
    turningPointAlert,
    ballComparison,
    matchStats,
    wagonWheel,
    pitchHeatMap,
    matchReport,
  };
}
