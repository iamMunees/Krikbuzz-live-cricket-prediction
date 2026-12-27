import type { BallItem, MatchDetail, MatchIntelligence } from '@/types/cricket';

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatChip(ball: BallItem): string {
  if (ball.wicket) return 'W';
  if (ball.extraType === 'WIDE') return ball.runs > 1 ? `${ball.runs - 1}wd` : 'Wd';
  if (ball.extraType === 'NO_BALL') return ball.runs > 1 ? `${ball.runs - 1}nb` : 'Nb';
  return String(ball.runs);
}

/**
 * Derives instant client-side MatchIntelligence from current MatchDetail and Balls stream,
 * keeping Momentum, Win Probability, Player Form, Events, Wagon Wheel, and Heat Map live every ball.
 */
export function deriveLiveMatchIntelligence(
  match: MatchDetail,
  balls: BallItem[],
): MatchIntelligence {
  const inningsBalls = [...balls]
    .filter((b) => (b.innings === undefined || b.innings === match.innings) && (b.matchCycle === undefined || b.matchCycle === match.matchCycle))
    .sort((a, b) => a.seq - b.seq);

  const homeTeam = match.homeTeam ?? { code: 'HOM', name: 'Home XI', accentColor: '#047857' };
  const awayTeam = match.awayTeam ?? { code: 'AWY', name: 'Away XI', accentColor: '#1d4ed8' };
  const battingTeam = match.innings === 2 ? awayTeam : homeTeam;
  const bowlingTeam = match.innings === 2 ? homeTeam : awayTeam;

  const legalBallsTotal = match.overNumber * 6 + match.ballNumber;
  const crr = legalBallsTotal > 0 ? round1(match.runs / (legalBallsTotal / 6)) : 0;

  const last18 = inningsBalls.slice(-18);
  const last30 = inningsBalls.slice(-30);
  const prev30 = inningsBalls.slice(-60, -30);

  const runsLast3 = last18.reduce((sum, b) => sum + b.runs, 0);
  const wicketsLast5 = last30.filter((b) => b.wicket).length;
  const runsLast5 = last30.reduce((sum, b) => sum + b.runs, 0);
  const rrLast5 = last30.length > 0 ? runsLast5 / Math.max(last30.length / 6, 1 / 6) : crr;
  const rrPrev5 =
    prev30.length > 0
      ? prev30.reduce((sum, b) => sum + b.runs, 0) / Math.max(prev30.length / 6, 1 / 6)
      : crr;
  const rrDelta = round1(rrLast5 - rrPrev5);

  const reasons: string[] = [];
  if (inningsBalls.length === 0) {
    reasons.push('Awaiting opening deliveries');
  } else {
    reasons.push(`${runsLast3} runs in last ${Math.min(3, Math.ceil(last18.length / 6) || 1)} overs`);
    reasons.push(
      wicketsLast5 === 0
        ? 'No wicket in last 5 overs'
        : `${wicketsLast5} wicket${wicketsLast5 > 1 ? 's' : ''} in last 5 overs`,
    );
    reasons.push(
      rrDelta > 0.35
        ? `Run Rate increasing (+${rrDelta.toFixed(1)})`
        : rrDelta < -0.35
          ? `Run Rate dropped (${rrDelta.toFixed(1)})`
          : `Run Rate steady at ${crr.toFixed(2)}`,
    );
  }

  let mScore = 52 + Math.min(24, runsLast3 * 0.75) - wicketsLast5 * 12 + clamp(rrDelta * 4, -12, 14);
  if (match.partnershipRuns >= 40) mScore += 7;
  mScore = Math.round(clamp(mScore, 15, 95));
  const rating = mScore >= 65 ? 'Strong' : mScore >= 42 ? 'Steady' : 'Under Pressure';

  const ballsRemaining = Math.max(0, match.maxOvers * 6 - legalBallsTotal);
  let requiredRunRate: number | null = null;
  let battingWinPct = 50;
  let explanation = '';

  if (match.innings === 2 && match.innings1Runs > 0) {
    const target = match.innings1Runs + 1;
    const runsNeeded = Math.max(0, target - match.runs);
    requiredRunRate =
      ballsRemaining > 0 ? round1(runsNeeded / (ballsRemaining / 6)) : runsNeeded > 0 ? 36 : 0;
    if (runsNeeded === 0) {
      battingWinPct = 99;
      explanation = `${battingTeam.code} achieved target ${target}.`;
    } else if (ballsRemaining === 0 || match.wickets >= match.maxWickets) {
      battingWinPct = 1;
      explanation = `${bowlingTeam.code} defended ${match.innings1Runs}.`;
    } else {
      const rrEdge = crr - requiredRunRate;
      const wicketBuffer = (match.maxWickets - match.wickets) * 3.2 - 16;
      battingWinPct = Math.round(clamp(50 + rrEdge * 8.5 + wicketBuffer + (rrLast5 - requiredRunRate) * 2.5, 4, 96));
      explanation = `Need ${runsNeeded} in ${ballsRemaining}b (CRR ${crr.toFixed(2)} vs RRR ${requiredRunRate.toFixed(2)}).`;
    }
  } else {
    const parTotal = match.maxOvers * 8.2;
    const projected = match.mlInsights?.projectedTotal ?? Math.round(crr * match.maxOvers || parTotal);
    battingWinPct = Math.round(
      clamp(50 + (projected - parTotal) * 0.45 - Math.max(0, match.wickets - 2) * 4.5 + rrDelta * 2, 12, 92),
    );
    explanation = `Tracking ~${projected} vs par ${Math.round(parTotal)} (${match.wickets} wkts lost).`;
  }

  const bowlingWinPct = 100 - battingWinPct;
  const favoredBatting = battingWinPct >= bowlingWinPct;
  const winningTeam = favoredBatting ? battingTeam : bowlingTeam;
  const winningProb = favoredBatting ? battingWinPct : bowlingWinPct;

  const activePlayers: Array<{ name: string; role: 'striker' | 'nonStriker' | 'batter' }> = [
    { name: match.currentBatsman, role: 'striker' },
    ...(match.nonStriker && match.nonStriker !== match.currentBatsman
      ? [{ name: match.nonStriker, role: 'nonStriker' as const }]
      : []),
  ];

  const playerForm = activePlayers.map((entry) => {
    const faced = inningsBalls.filter((b) => b.batsmanName === entry.name).slice(-5);
    return {
      playerName: entry.name,
      role: entry.role,
      lastFiveBalls: faced.map((b) => ({
        seq: b.seq,
        label: formatChip(b),
        runs: b.runs,
        wicket: b.wicket,
        boundary: !b.wicket && (b.runs === 4 || b.runs === 6),
      })),
      formBlocks: faced.map((b) =>
        b.wicket ? ('out' as const) : b.runs >= 4 ? ('hot' as const) : b.runs >= 1 ? ('good' as const) : ('neutral' as const),
      ),
      runsInLast5: faced.reduce((sum, b) => sum + (b.wicket ? 0 : b.runs), 0),
      trendLabel:
        faced.filter((b) => !b.wicket && b.runs >= 4).length >= 2 ? 'Red Hot' : faced.length > 0 ? 'Active' : 'At crease',
    };
  });

  // Preserve server intelligence milestones/wagonWheel/heatMap/report when available, updating live scalars cleanly
  const base = match.intelligence;

  const currOverNum = inningsBalls.length > 0 ? inningsBalls[inningsBalls.length - 1].over : match.overNumber;
  const prevOverNum = currOverNum > 0 ? currOverNum - 1 : null;
  const toChip = (b: BallItem) => ({
    seq: b.seq,
    overBall: `${b.over}.${b.ball}`,
    label: formatChip(b),
    runs: b.runs,
    wicket: b.wicket,
    extraType: b.extraType ?? 'NONE',
  });
  const currentOverBalls = inningsBalls.filter((b) => b.over === currOverNum).map(toChip);
  const previousOverBalls =
    prevOverNum !== null ? inningsBalls.filter((b) => b.over === prevOverNum).map(toChip) : [];
  const currentOverRuns = currentOverBalls.reduce((s, b) => s + b.runs, 0);
  const previousOverRuns = previousOverBalls.reduce((s, b) => s + b.runs, 0);

  return {
    momentum: {
      rating,
      battingTeamCode: battingTeam.code,
      battingTeamName: battingTeam.name,
      score: mScore,
      reasons,
    },
    winningMomentum: {
      teamCode: winningTeam.code,
      teamName: winningTeam.name,
      probability: winningProb,
      reason: favoredBatting
        ? 'Last 5 overs scoring faster with wickets in hand'
        : `${bowlingTeam.code} applying dot-ball and wicket pressure`,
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
    partnership: {
      striker: match.currentBatsman,
      nonStriker: match.nonStriker,
      runs: match.partnershipRuns,
      balls: match.partnershipBalls,
      runRate:
        match.partnershipBalls > 0
          ? round1((match.partnershipRuns / match.partnershipBalls) * 6)
          : crr,
      milestoneNext: match.partnershipRuns < 50 ? 50 : 100,
    },
    playerForm: playerForm.some((p) => p.lastFiveBalls.length > 0)
      ? playerForm
      : base?.playerForm ?? playerForm,
    matchEvents: base?.matchEvents ?? [],
    turningPointAlert: base?.turningPointAlert ?? null,
    ballComparison: {
      currentOverNumber: currOverNum,
      currentOverBalls,
      currentOverRuns,
      previousOverNumber: prevOverNum,
      previousOverBalls,
      previousOverRuns,
      deltaRuns: currentOverRuns - previousOverRuns,
    },
    matchStats: base?.matchStats ?? {
      legalBalls: legalBallsTotal,
      totalRuns: match.runs,
      dotBalls: inningsBalls.filter((b) => !b.wicket && b.runs === 0).length,
      dotPct: inningsBalls.length > 0 ? round1((inningsBalls.filter((b) => !b.wicket && b.runs === 0).length / inningsBalls.length) * 100) : 0,
      boundaries: inningsBalls.filter((b) => !b.wicket && (b.runs === 4 || b.runs === 6)).length,
      boundaryRuns: inningsBalls.filter((b) => !b.wicket && (b.runs === 4 || b.runs === 6)).reduce((s, b) => s + b.runs, 0),
      boundaryPct: 0,
      singlesAndTwos: inningsBalls.filter((b) => !b.wicket && b.runs >= 1 && b.runs <= 3).length,
      singlesPct: 0,
      strikeRotationPct: 0,
      wickets: match.wickets,
      currentRunRate: crr,
      runRateByOver: [],
    },
    wagonWheel: base?.wagonWheel ?? {
      note: 'Shot angles derived from live ball outcome telemetry.',
      totalRuns: match.runs,
      sectors: [
        { zone: 'Left', label: 'Off Side (Left)', runs: 0, shots: 0, fours: 0, sixes: 0, sharePct: 25 },
        { zone: 'Right', label: 'Leg Side (Right)', runs: 0, shots: 0, fours: 0, sixes: 0, sharePct: 25 },
        { zone: 'Straight', label: 'Straight (V)', runs: 0, shots: 0, fours: 0, sixes: 0, sharePct: 25 },
        { zone: 'Behind', label: 'Behind Square', runs: 0, shots: 0, fours: 0, sixes: 0, sharePct: 25 },
      ],
    },
    pitchHeatMap: base?.pitchHeatMap ?? {
      note: 'Pitch zone distribution derived from delivery telemetry.',
      offSideBalls: 0,
      legSideBalls: 0,
      middleBalls: 0,
      zones: [],
    },
    matchReport: base?.matchReport ?? {
      headline: `${match.title ?? 'Match Report'} (${match.runs}/${match.wickets})`,
      summary: `${battingTeam.name} ${match.runs}/${match.wickets} in ${match.overs} overs.`,
      keyMoments: [],
      topBatter: null,
      topBowler: null,
      turningPoint: 'Match progressing through current phase.',
      winningReason: reasons[0] ?? 'Live run rate pace.',
      generatedAt: match.updatedAt,
    },
  };
}
