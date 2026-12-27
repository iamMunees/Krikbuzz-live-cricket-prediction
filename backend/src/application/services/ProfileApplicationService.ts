import { getMatchCatalog } from '../../config/matches';
import type { PredictionEntity } from '../../domain/entities/Prediction';
import type { IChatQueryRepository } from '../../domain/repositories/IChatRepository';
import type { IPredictionQueryRepository } from '../../domain/repositories/IPredictionRepository';
import type {
  IUserCommandRepository,
  IUserQueryRepository,
} from '../../domain/repositories/IUserRepository';
import { NotFoundError } from '../../shared/errors/AppError';

export interface AchievementBadgeDto {
  id: string;
  title: string;
  description: string;
  icon: string;
  unlocked: boolean;
  progress: number;
  target: number;
}

export interface UserProfileResponseDto {
  profile: {
    id: string;
    name: string;
    email: string;
    role: string;
    favoriteTeam: string | null;
    matchesWatched: number;
    totalPoints: number;
    totalPredictions: number;
    scoredPredictions: number;
    correctPredictions: number;
    predictionAccuracy: number;
    chatMessagesCount: number;
    currentStreak: number;
    memberSince: string;
  };
  achievements: AchievementBadgeDto[];
  recentPredictions: Array<{
    id: string;
    matchId: string;
    innings: number;
    overNumber: number;
    bucket: string;
    status: string;
    points: number;
    createdAt: string;
  }>;
  availableTeams: Array<{ code: string; name: string }>;
}

function computeCorrectStreak(predictionsDesc: PredictionEntity[]): number {
  let streak = 0;
  for (const pred of predictionsDesc) {
    if (pred.status !== 'SCORED') continue;
    if (pred.points > 0) {
      streak += 1;
    } else {
      break;
    }
  }
  return streak;
}

/**
 * Computes fan profile analytics, team preferences, prediction accuracy, and Achievements (#15, #19).
 */
export class ProfileApplicationService {
  constructor(
    private readonly userQueryRepo: IUserQueryRepository,
    private readonly userCommandRepo: IUserCommandRepository,
    private readonly predictionQueryRepo: IPredictionQueryRepository,
    private readonly chatQueryRepo: IChatQueryRepository,
  ) {}

  async getMyProfile(userId: string): Promise<UserProfileResponseDto> {
    const user = await this.userQueryRepo.findById(userId);
    if (!user) {
      throw new NotFoundError('User profile not found');
    }

    const [predictions, chatMessagesCount] = await Promise.all([
      this.predictionQueryRepo.listAllByUser
        ? this.predictionQueryRepo.listAllByUser(userId, 300)
        : Promise.resolve([]),
      this.chatQueryRepo.countMessagesByUser
        ? this.chatQueryRepo.countMessagesByUser(userId)
        : Promise.resolve(0),
    ]);

    const scoredPredictionsList = predictions.filter((p) => p.status === 'SCORED');
    const correctPredictions = scoredPredictionsList.filter((p) => p.points > 0).length;
    const totalPoints = predictions.reduce((sum, p) => sum + (p.points ?? 0), 0);
    const predictionAccuracy =
      scoredPredictionsList.length > 0
        ? Math.round((correctPredictions / scoredPredictionsList.length) * 1000) / 10
        : 0;
    const distinctMatchesPredicted = new Set(predictions.map((p) => p.matchId)).size;
    const matchesWatched = Math.max(user.matchesWatched ?? 0, distinctMatchesPredicted, 1);
    const currentStreak = computeCorrectStreak(predictions);

    const achievements: AchievementBadgeDto[] = [
      {
        id: 'prediction-master',
        title: 'Prediction Master',
        description: 'Score 100+ points or land 10 correct over calls',
        icon: 'trophy',
        unlocked: totalPoints >= 100 || correctPredictions >= 10,
        progress: Math.min(100, Math.max(totalPoints, correctPredictions * 10)),
        target: 100,
      },
      {
        id: 'chat-champion',
        title: 'Chat Champion',
        description: 'Post 10 approved live match messages in fan chat',
        icon: 'flame',
        unlocked: chatMessagesCount >= 10,
        progress: Math.min(10, chatMessagesCount),
        target: 10,
      },
      {
        id: 'five-correct-predictions',
        title: '5 Correct Predictions',
        description: 'Nail 5 over outcome predictions',
        icon: 'target',
        unlocked: correctPredictions >= 5,
        progress: Math.min(5, correctPredictions),
        target: 5,
      },
      {
        id: 'hundred-points',
        title: '100 Points',
        description: 'Accumulate 100 prediction points across matches',
        icon: 'hundred',
        unlocked: totalPoints >= 100,
        progress: Math.min(100, totalPoints),
        target: 100,
      },
      {
        id: 'hot-streak-3',
        title: 'Hat-Trick Streak',
        description: 'Predict 3 consecutive overs correctly',
        icon: 'bolt',
        unlocked: currentStreak >= 3,
        progress: Math.min(3, currentStreak),
        target: 3,
      },
    ];

    const teamMap = new Map<string, string>();
    for (const entry of getMatchCatalog()) {
      teamMap.set(entry.homeTeam.code, entry.homeTeam.name);
      teamMap.set(entry.awayTeam.code, entry.awayTeam.name);
    }

    return {
      profile: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        favoriteTeam: user.favoriteTeam ?? null,
        matchesWatched,
        totalPoints,
        totalPredictions: predictions.length,
        scoredPredictions: scoredPredictionsList.length,
        correctPredictions,
        predictionAccuracy,
        chatMessagesCount,
        currentStreak,
        memberSince: user.createdAt.toISOString(),
      },
      achievements,
      recentPredictions: predictions.slice(0, 20).map((p) => ({
        id: p.id,
        matchId: p.matchId,
        innings: p.innings,
        overNumber: p.overNumber,
        bucket: p.bucket,
        status: p.status,
        points: p.points,
        createdAt: p.createdAt.toISOString(),
      })),
      availableTeams: Array.from(teamMap.entries()).map(([code, name]) => ({ code, name })),
    };
  }

  async updateMyProfile(
    userId: string,
    input: {
      name?: string;
      favoriteTeam?: string | null;
      incrementMatchesWatched?: number;
    },
  ): Promise<UserProfileResponseDto> {
    if (!this.userCommandRepo.updateUserProfile) {
      return this.getMyProfile(userId);
    }
    const updated = await this.userCommandRepo.updateUserProfile(userId, input);
    if (!updated) {
      throw new NotFoundError('User profile not found');
    }
    return this.getMyProfile(userId);
  }
}
