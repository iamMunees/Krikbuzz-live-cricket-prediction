import type { PrismaClient } from '@prisma/client';
import type { ChatMessageEntity } from '../../domain/entities/Chat';
import type {
  CreateChatInput,
  IChatCommandRepository,
  IChatQueryRepository,
  ModerateChatInput,
  ModerationEventEntity,
  ModerationEventType,
  MutedUserSummary,
  RecordModerationEventInput,
} from '../../domain/repositories/IChatRepository';

function mapChatRow(row: {
  id: string;
  matchId: string;
  userId: string;
  message: string;
  moderationStatus: ChatMessageEntity['moderationStatus'];
  reportedCount: number;
  moderatedBy: string | null;
  createdAt: Date;
  user?: { name: string } | null;
}): ChatMessageEntity {
  return {
    id: row.id,
    matchId: row.matchId,
    userId: row.userId,
    userName: row.user?.name,
    message: row.message,
    moderationStatus: row.moderationStatus,
    reportedCount: row.reportedCount,
    moderatedBy: row.moderatedBy,
    createdAt: row.createdAt,
  };
}

/**
 * Prisma-backed CQRS Query repository for match chat history.
 */
export class ChatQueryRepository implements IChatQueryRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async getRecentMessages(matchId: string, limit = 50): Promise<ChatMessageEntity[]> {
    const rows = await this.prisma.chat.findMany({
      where: { matchId, moderationStatus: 'APPROVED' },
      include: { user: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return rows.reverse().map(mapChatRow);
  }

  async findById(id: string): Promise<ChatMessageEntity | null> {
    const row = await this.prisma.chat.findUnique({
      where: { id },
      include: { user: { select: { name: true } } },
    });
    return row ? mapChatRow(row) : null;
  }

  async countMessagesByUser(userId: string): Promise<number> {
    return this.prisma.chat.count({
      where: { userId, moderationStatus: 'APPROVED' },
    });
  }

  async listReportedMessages(limit = 50): Promise<ChatMessageEntity[]> {
    const rows = await this.prisma.chat.findMany({
      where: {
        OR: [{ reportedCount: { gt: 0 } }, { moderationStatus: 'REJECTED' }],
      },
      include: { user: { select: { name: true } } },
      orderBy: [{ reportedCount: 'desc' }, { createdAt: 'desc' }],
      take: limit,
    });
    return rows.map(mapChatRow);
  }

  async listModerationEvents(limit = 80): Promise<ModerationEventEntity[]> {
    const rows = await this.prisma.moderationEvents.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map((row) => ({
      id: row.id,
      matchId: row.matchId,
      userId: row.userId,
      userName: row.userName,
      message: row.message,
      reason: row.reason,
      eventType: row.eventType as ModerationEventType,
      createdAt: row.createdAt,
    }));
  }

  async listMutedUsers(): Promise<MutedUserSummary[]> {
    const now = new Date();
    const rows = await this.prisma.users.findMany({
      where: { mutedUntil: { gt: now } },
      select: { id: true, name: true, email: true, mutedUntil: true },
      orderBy: { mutedUntil: 'desc' },
      take: 50,
    });
    return rows;
  }
}

/**
 * Prisma-backed CQRS Command repository for persisting and moderating chat messages.
 */
export class ChatCommandRepository implements IChatCommandRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createMessage(input: CreateChatInput): Promise<ChatMessageEntity> {
    const row = await this.prisma.chat.create({
      data: {
        matchId: input.matchId,
        userId: input.userId,
        message: input.message,
        moderationStatus: input.moderationStatus,
      },
      include: { user: { select: { name: true } } },
    });

    return mapChatRow(row);
  }

  async reportMessage(id: string): Promise<ChatMessageEntity | null> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.chat.findUnique({ where: { id } });
      if (!existing) return null;
      const updated = await tx.chat.update({
        where: { id },
        data: { reportedCount: { increment: 1 } },
        include: { user: { select: { name: true } } },
      });
      return mapChatRow(updated);
    });
  }

  async moderateMessage(input: ModerateChatInput): Promise<ChatMessageEntity | null> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.chat.findUnique({ where: { id: input.id } });
      if (!existing) return null;
      const updated = await tx.chat.update({
        where: { id: input.id },
        data: {
          moderationStatus: input.moderationStatus,
          moderatedBy: input.moderatedBy,
        },
        include: { user: { select: { name: true } } },
      });
      return mapChatRow(updated);
    });
  }

  async recordModerationEvent(input: RecordModerationEventInput): Promise<ModerationEventEntity> {
    const row = await this.prisma.moderationEvents.create({
      data: {
        matchId: input.matchId,
        userId: input.userId,
        userName: input.userName ?? null,
        message: input.message,
        reason: input.reason,
        eventType: input.eventType,
      },
    });
    return {
      id: row.id,
      matchId: row.matchId,
      userId: row.userId,
      userName: row.userName,
      message: row.message,
      reason: row.reason,
      eventType: row.eventType as ModerationEventType,
      createdAt: row.createdAt,
    };
  }
}
