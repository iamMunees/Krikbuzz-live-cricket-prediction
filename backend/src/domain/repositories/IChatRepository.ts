import type { ChatMessageEntity, ModerationStatus } from '../entities/Chat';

export interface CreateChatInput {
  matchId: string;
  userId: string;
  message: string;
  moderationStatus: ModerationStatus;
}

export interface ModerateChatInput {
  id: string;
  moderationStatus: ModerationStatus;
  moderatedBy: string;
}

export type ModerationEventType = 'BLOCKED_MESSAGE' | 'SPAM_RATE_LIMIT' | 'USER_BAN' | 'USER_UNBAN';

export interface ModerationEventEntity {
  id: string;
  matchId: string;
  userId: string;
  userName?: string | null;
  message: string;
  reason: string;
  eventType: ModerationEventType;
  createdAt: Date;
}

export interface RecordModerationEventInput {
  matchId: string;
  userId: string;
  userName?: string | null;
  message: string;
  reason: string;
  eventType: ModerationEventType;
}

export interface MutedUserSummary {
  id: string;
  name: string;
  email: string;
  mutedUntil: Date | null;
}

export interface IChatQueryRepository {
  getRecentMessages(matchId: string, limit?: number): Promise<ChatMessageEntity[]>;
  findById?(id: string): Promise<ChatMessageEntity | null>;
  countMessagesByUser?(userId: string): Promise<number>;
  listReportedMessages?(limit?: number): Promise<ChatMessageEntity[]>;
  listModerationEvents?(limit?: number): Promise<ModerationEventEntity[]>;
  listMutedUsers?(): Promise<MutedUserSummary[]>;
}

export interface IChatCommandRepository {
  createMessage(input: CreateChatInput): Promise<ChatMessageEntity>;
  reportMessage?(id: string): Promise<ChatMessageEntity | null>;
  moderateMessage?(input: ModerateChatInput): Promise<ChatMessageEntity | null>;
  recordModerationEvent?(input: RecordModerationEventInput): Promise<ModerationEventEntity>;
}
