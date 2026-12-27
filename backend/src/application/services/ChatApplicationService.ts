import { ChatModerator } from '../../domain/ChatModerator';
import type { ChatMessageEntity, ModerationStatus } from '../../domain/entities/Chat';
import type {
  IChatCommandRepository,
  IChatQueryRepository,
} from '../../domain/repositories/IChatRepository';
import type { IMatchQueryRepository } from '../../domain/repositories/IMatchRepository';
import type {
  IUserCommandRepository,
  IUserQueryRepository,
} from '../../domain/repositories/IUserRepository';
import type { EventBus } from '../../infrastructure/events/EventBus';
import type { SlidingWindowRateLimiter } from '../../infrastructure/security/SlidingWindowRateLimiter';
import {
  ForbiddenError,
  NotFoundError,
  TooManyRequestsError,
  UnprocessableEntityError,
} from '../../shared/errors/AppError';

export interface ChatServiceOptions {
  chatEnabled?: boolean;
  aiEnabled?: boolean;
}

/**
 * Orchestrates fan chat validation, mute enforcement, sliding-window rate limits, moderation, persistence, and post-commit broadcast.
 */
export class ChatApplicationService {
  constructor(
    private readonly matchQueryRepo: IMatchQueryRepository,
    private readonly userQueryRepo: IUserQueryRepository,
    private readonly chatQueryRepo: IChatQueryRepository,
    private readonly chatCommandRepo: IChatCommandRepository,
    private readonly rateLimiter: SlidingWindowRateLimiter,
    private readonly moderator: ChatModerator,
    private readonly eventBus: EventBus,
    private readonly options: ChatServiceOptions = {},
    private readonly userCommandRepo?: IUserCommandRepository,
  ) {}

  async getMessages(matchId: string, limit = 50): Promise<ChatMessageEntity[]> {
    const match = await this.matchQueryRepo.findById(matchId);
    if (!match) {
      throw new NotFoundError(`Match ${matchId} not found`);
    }
    return this.chatQueryRepo.getRecentMessages(matchId, limit);
  }

  async sendMessage(input: {
    userId: string;
    matchId: string;
    message: string;
  }): Promise<ChatMessageEntity> {
    if (this.options.chatEnabled === false) {
      throw new ForbiddenError('Fan chat is currently disabled');
    }

    const match = await this.matchQueryRepo.findById(input.matchId);
    if (!match) {
      throw new NotFoundError(`Match ${input.matchId} not found`);
    }

    const user = await this.userQueryRepo.findById(input.userId);
    if (user?.mutedUntil && user.mutedUntil.getTime() > Date.now()) {
      throw new ForbiddenError(`You are muted until ${user.mutedUntil.toISOString()}`);
    }

    const rateResult = await this.rateLimiter.consume(`chat:${input.userId}`);
    if (!rateResult.allowed) {
      if (this.chatCommandRepo.recordModerationEvent) {
        try {
          await this.chatCommandRepo.recordModerationEvent({
            matchId: input.matchId,
            userId: input.userId,
            userName: user?.name ?? null,
            message: input.message.trim().slice(0, 250),
            reason: 'Rate limit exceeded (max 5 messages / 10s)',
            eventType: 'SPAM_RATE_LIMIT',
          });
        } catch {
          // Never block or alter the 429 response path.
        }
      }
      throw new TooManyRequestsError('Rate limit exceeded: max 5 messages per 10 seconds');
    }

    // Moderate BEFORE touching the database so rejected messages never pollute Chat storage.
    const decision = await this.moderator.moderate(input.message, this.options.aiEnabled ?? true);
    if (!decision.allowed) {
      if (this.chatCommandRepo.recordModerationEvent) {
        try {
          await this.chatCommandRepo.recordModerationEvent({
            matchId: input.matchId,
            userId: input.userId,
            userName: user?.name ?? null,
            message: input.message.trim().slice(0, 250),
            reason: `Blocked via ${decision.source}`,
            eventType: 'BLOCKED_MESSAGE',
          });
        } catch {
          // Never invoke createMessage or mask the 422 response path.
        }
      }
      throw new UnprocessableEntityError('Message rejected by moderation');
    }

    const saved = await this.chatCommandRepo.createMessage({
      matchId: input.matchId,
      userId: input.userId,
      message: input.message.trim(),
      moderationStatus: 'APPROVED',
    });

    const userName = saved.userName ?? user?.name ?? 'Fan';

    // Broadcast ONLY after DB persistence succeeds (TC-14).
    await this.eventBus.publish('ChatBroadcast', {
      id: saved.id,
      matchId: saved.matchId,
      user: userName,
      text: saved.message,
      createdAt: saved.createdAt.toISOString(),
    });

    return { ...saved, userName };
  }

  async reportMessage(id: string): Promise<ChatMessageEntity> {
    if (!this.chatCommandRepo.reportMessage) {
      throw new ForbiddenError('Chat reporting is not supported');
    }
    const updated = await this.chatCommandRepo.reportMessage(id);
    if (!updated) {
      throw new NotFoundError(`Chat message ${id} not found`);
    }
    return updated;
  }

  async moderateMessage(input: {
    id: string;
    moderatorId: string;
    moderationStatus: ModerationStatus;
    muteUserMinutes?: number;
  }): Promise<ChatMessageEntity> {
    if (!this.chatCommandRepo.moderateMessage) {
      throw new ForbiddenError('Chat moderation is not supported');
    }
    const updated = await this.chatCommandRepo.moderateMessage({
      id: input.id,
      moderationStatus: input.moderationStatus,
      moderatedBy: input.moderatorId,
    });
    if (!updated) {
      throw new NotFoundError(`Chat message ${input.id} not found`);
    }

    if (input.muteUserMinutes && this.userCommandRepo?.setUserMutedUntil) {
      const mutedUntil = new Date(Date.now() + input.muteUserMinutes * 60_000);
      await this.userCommandRepo.setUserMutedUntil(updated.userId, mutedUntil);
      await this.chatCommandRepo.recordModerationEvent?.({
        matchId: updated.matchId,
        userId: updated.userId,
        userName: updated.userName ?? null,
        message: updated.message,
        reason: `Muted ${input.muteUserMinutes} min by moderator`,
        eventType: 'USER_BAN',
      });
    }

    return updated;
  }

  async getModerationDashboard(): Promise<{
    blockedMessages: Array<{
      id: string;
      matchId: string;
      userId: string;
      userName: string | null;
      message: string;
      reason: string;
      eventType: string;
      createdAt: string;
    }>;
    spamUsers: Array<{
      userId: string;
      userName: string;
      incidents: number;
      lastReason: string;
      lastSeenAt: string;
    }>;
    reportedMessages: ChatMessageEntity[];
    bannedUsers: Array<{
      id: string;
      name: string;
      email: string;
      mutedUntil: string | null;
    }>;
  }> {
    const [events, reportedMessages, mutedUsers] = await Promise.all([
      this.chatQueryRepo.listModerationEvents
        ? this.chatQueryRepo.listModerationEvents(80)
        : Promise.resolve([]),
      this.chatQueryRepo.listReportedMessages
        ? this.chatQueryRepo.listReportedMessages(50)
        : Promise.resolve([]),
      this.chatQueryRepo.listMutedUsers ? this.chatQueryRepo.listMutedUsers() : Promise.resolve([]),
    ]);

    const spamMap = new Map<
      string,
      {
        userId: string;
        userName: string;
        incidents: number;
        lastReason: string;
        lastSeenAt: string;
      }
    >();

    for (const ev of events) {
      if (ev.eventType !== 'SPAM_RATE_LIMIT' && ev.eventType !== 'BLOCKED_MESSAGE') continue;
      const existing = spamMap.get(ev.userId);
      const ts = ev.createdAt.toISOString();
      if (!existing) {
        spamMap.set(ev.userId, {
          userId: ev.userId,
          userName: ev.userName ?? ev.userId.slice(0, 8),
          incidents: 1,
          lastReason: ev.reason,
          lastSeenAt: ts,
        });
      } else {
        existing.incidents += 1;
      }
    }

    return {
      blockedMessages: events
        .filter((ev) => ev.eventType === 'BLOCKED_MESSAGE' || ev.eventType === 'SPAM_RATE_LIMIT')
        .map((ev) => ({
          id: ev.id,
          matchId: ev.matchId,
          userId: ev.userId,
          userName: ev.userName ?? null,
          message: ev.message,
          reason: ev.reason,
          eventType: ev.eventType,
          createdAt: ev.createdAt.toISOString(),
        })),
      spamUsers: Array.from(spamMap.values()).sort((a, b) => b.incidents - a.incidents),
      reportedMessages,
      bannedUsers: mutedUsers.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        mutedUntil: u.mutedUntil ? u.mutedUntil.toISOString() : null,
      })),
    };
  }

  async banOrUnbanUser(input: {
    targetUserId: string;
    moderatorId: string;
    banMinutes?: number;
    unban?: boolean;
    reason?: string;
  }): Promise<{ userId: string; mutedUntil: string | null }> {
    if (!this.userCommandRepo?.setUserMutedUntil) {
      throw new ForbiddenError('User moderation controls unavailable');
    }
    const mutedUntil = input.unban
      ? null
      : new Date(Date.now() + (input.banMinutes ?? 1440) * 60_000);
    const updated = await this.userCommandRepo.setUserMutedUntil(input.targetUserId, mutedUntil);
    if (!updated) {
      throw new NotFoundError(`User ${input.targetUserId} not found`);
    }

    await this.chatCommandRepo.recordModerationEvent?.({
      matchId: 'demo',
      userId: updated.id,
      userName: updated.name,
      message: input.unban
        ? 'Moderator lifted ban/mute'
        : `User restricted for ${input.banMinutes ?? 1440} min`,
      reason: input.reason ?? (input.unban ? 'Moderator unban' : 'Banned by moderator'),
      eventType: input.unban ? 'USER_UNBAN' : 'USER_BAN',
    });

    return {
      userId: updated.id,
      mutedUntil: updated.mutedUntil ? updated.mutedUntil.toISOString() : null,
    };
  }
}
