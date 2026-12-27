import { z } from 'zod';

export const createChatSchema = z.object({
  matchId: z.string().trim().min(1).default('demo'),
  message: z
    .string({ message: 'Message is required' })
    .trim()
    .min(1, 'Message cannot be empty')
    .max(250, 'Message must be at most 250 characters'),
});

export const moderateChatSchema = z.object({
  moderationStatus: z.enum(['APPROVED', 'REJECTED']),
  muteUserMinutes: z.number().int().min(1).max(10080).optional(),
});

export const banUserSchema = z.object({
  banMinutes: z.number().int().min(1).max(43200).optional(),
  unban: z.boolean().optional(),
  reason: z.string().trim().max(200).optional(),
});
