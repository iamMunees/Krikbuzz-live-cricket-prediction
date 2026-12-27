export type ModerationStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface ChatMessageEntity {
  id: string;
  matchId: string;
  userId: string;
  userName?: string;
  message: string;
  moderationStatus: ModerationStatus;
  reportedCount?: number;
  moderatedBy?: string | null;
  createdAt: Date;
}
