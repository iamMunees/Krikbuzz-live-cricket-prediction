export interface BallCreatedEvent {
  matchId: string;
  matchCycle: number;
  seq: number;
  innings: number;
  over: number;
  ball: number;
  runs: number;
  extras: number;
  extraType?: string;
  isLegalDelivery?: boolean;
  wicket: boolean;
  dismissalType?: string | null;
  batsmanName: string | null;
  bowlerName: string | null;
  scoreRuns: number;
  scoreWickets: number;
  isOverFirstBall: boolean;
  isOverComplete: boolean;
  sourceEventId?: string | null;
  dataSource?: string;
  timestamp: string;
}

export interface OverFinishedEvent {
  matchId: string;
  matchCycle: number;
  innings: number;
  overNumber: number;
  overRuns: number;
  totalRuns: number;
  totalWickets: number;
}

export interface InningsFinishedEvent {
  matchId: string;
  matchCycle: number;
  innings: number;
  runs: number;
  wickets: number;
  overs: string;
}

export interface MatchRestartedEvent {
  matchId: string;
  previousCycle: number;
  newCycle: number;
}

export interface CommentaryGeneratedEvent {
  matchId: string;
  seq: number;
  text: string;
}

export interface LeaderboardUpdatedEvent {
  matchId: string;
  matchCycle: number;
  top: Array<{
    userId: string;
    userName: string;
    totalPoints: number;
    correctPredictions: number;
  }>;
}

export interface ChatBroadcastEvent {
  id: string;
  matchId: string;
  user: string;
  text: string;
  createdAt: string;
}

export interface InningsSummaryGeneratedEvent {
  matchId: string;
  matchCycle: number;
  innings: number;
  highlights: string[];
  summaryText: string;
}

export interface PredictionDistributionUpdatedEvent {
  matchId: string;
  overNumber: number;
  total: number;
  counts: {
    '0-5': number;
    '6-10': number;
    '11+': number;
  };
  percentages: {
    '0-5': number;
    '6-10': number;
    '11+': number;
  };
}

export interface DomainEventMap {
  BallCreated: BallCreatedEvent;
  OverFinished: OverFinishedEvent;
  InningsFinished: InningsFinishedEvent;
  MatchRestarted: MatchRestartedEvent;
  CommentaryGenerated: CommentaryGeneratedEvent;
  LeaderboardUpdated: LeaderboardUpdatedEvent;
  ChatBroadcast: ChatBroadcastEvent;
  InningsSummaryGenerated: InningsSummaryGeneratedEvent;
  PredictionDistributionUpdated: PredictionDistributionUpdatedEvent;
}

export type DomainEventName = keyof DomainEventMap;
