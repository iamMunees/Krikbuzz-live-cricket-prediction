import { randomUUID } from 'node:crypto';
import type { ChatMessageEntity } from '../../../domain/entities/Chat';
import type {
  CreateChatInput,
  IChatCommandRepository,
  IChatQueryRepository,
  ModerateChatInput,
  ModerationEventEntity,
  MutedUserSummary,
  RecordModerationEventInput,
} from '../../../domain/repositories/IChatRepository';
import type { IUserQueryRepository } from '../../../domain/repositories/IUserRepository';

/**
 * In-memory CQRS Chat repository for unit & integration tests.
 */
export class InMemoryChatRepository implements IChatQueryRepository, IChatCommandRepository {
  private readonly messages: ChatMessageEntity[] = [];
  private readonly moderationEvents: ModerationEventEntity[] = [];

  constructor(private readonly userQueryRepo?: IUserQueryRepository) {}

  async getRecentMessages(matchId: string, limit = 50): Promise<ChatMessageEntity[]> {
    return this.messages
      .filter((m) => m.matchId === matchId && m.moderationStatus === 'APPROVED')
      .slice(-limit)
      .map((m) => ({ ...m }));
  }

  async findById(id: string): Promise<ChatMessageEntity | null> {
    const found = this.messages.find((m) => m.id === id);
    return found ? { ...found } : null;
  }

  async createMessage(input: CreateChatInput): Promise<ChatMessageEntity> {
    const user = this.userQueryRepo ? await this.userQueryRepo.findById(input.userId) : null;
    const entity: ChatMessageEntity = {
      id: `chat_${randomUUID()}`,
      matchId: input.matchId,
      userId: input.userId,
      userName: user?.name ?? 'Fan',
      message: input.message,
      moderationStatus: input.moderationStatus,
      reportedCount: 0,
      moderatedBy: null,
      createdAt: new Date(),
    };
    this.messages.push(entity);
    return { ...entity };
  }

  async reportMessage(id: string): Promise<ChatMessageEntity | null> {
    const found = this.messages.find((m) => m.id === id);
    if (!found) return null;
    found.reportedCount = (found.reportedCount ?? 0) + 1;
    return { ...found };
  }

  async moderateMessage(input: ModerateChatInput): Promise<ChatMessageEntity | null> {
    const found = this.messages.find((m) => m.id === input.id);
    if (!found) return null;
    found.moderationStatus = input.moderationStatus;
    found.moderatedBy = input.moderatedBy;
    return { ...found };
  }

  async countMessagesByUser(userId: string): Promise<number> {
    return this.messages.filter((m) => m.userId === userId && m.moderationStatus === 'APPROVED')
      .length;
  }

  async listReportedMessages(limit = 50): Promise<ChatMessageEntity[]> {
    return this.messages
      .filter((m) => (m.reportedCount ?? 0) > 0 || m.moderationStatus === 'REJECTED')
      .slice(-limit)
      .reverse()
      .map((m) => ({ ...m }));
  }

  async listModerationEvents(limit = 80): Promise<ModerationEventEntity[]> {
    return [...this.moderationEvents]
      .reverse()
      .slice(0, limit)
      .map((ev) => ({ ...ev }));
  }

  async listMutedUsers(): Promise<MutedUserSummary[]> {
    const maybeRepo = this.userQueryRepo as
      | (IUserQueryRepository & {
          listAllUsersSnapshot?: () => Array<{
            id: string;
            name: string;
            email: string;
            mutedUntil?: Date | null;
          }>;
        })
      | undefined;
    if (!maybeRepo?.listAllUsersSnapshot) return [];
    const nowMs = Date.now();
    return maybeRepo
      .listAllUsersSnapshot()
      .filter((u) => u.mutedUntil && u.mutedUntil.getTime() > nowMs)
      .map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        mutedUntil: u.mutedUntil ?? null,
      }));
  }

  async recordModerationEvent(input: RecordModerationEventInput): Promise<ModerationEventEntity> {
    const event: ModerationEventEntity = {
      id: `mod_${randomUUID()}`,
      matchId: input.matchId,
      userId: input.userId,
      userName: input.userName ?? null,
      message: input.message,
      reason: input.reason,
      eventType: input.eventType,
      createdAt: new Date(),
    };
    this.moderationEvents.push(event);
    return { ...event };
  }
}
