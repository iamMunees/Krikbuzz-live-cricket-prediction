import type { ChatMessageEntity, ModerationStatus } from '../../../domain/entities/Chat';

export interface ChatResponseDto {
  id: string;
  matchId: string;
  userId: string;
  user: string;
  text: string;
  moderationStatus: ModerationStatus;
  reportedCount?: number;
  createdAt: string;
}

/**
 * Maps internal ChatMessageEntity to public ChatResponseDto.
 */
export function toChatResponseDto(entity: ChatMessageEntity): ChatResponseDto {
  return {
    id: entity.id,
    matchId: entity.matchId,
    userId: entity.userId,
    user: entity.userName ?? 'Fan',
    text: entity.message,
    moderationStatus: entity.moderationStatus,
    ...(typeof entity.reportedCount === 'number' ? { reportedCount: entity.reportedCount } : {}),
    createdAt: entity.createdAt.toISOString(),
  };
}
