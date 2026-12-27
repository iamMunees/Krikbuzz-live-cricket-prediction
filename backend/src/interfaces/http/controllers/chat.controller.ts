import type { Request, Response } from 'express';
import type { ChatApplicationService } from '../../../application/services/ChatApplicationService';
import { ForbiddenError, UnauthorizedError } from '../../../shared/errors/AppError';
import { toChatResponseDto } from '../dtos/ChatResponse';

/**
 * Thin HTTP controller for fan chat history, posting, reporting, and moderation.
 */
export function createChatController(chatService: ChatApplicationService) {
  return {
    getMessages: async (req: Request, res: Response): Promise<void> => {
      const matchId = typeof req.query.matchId === 'string' ? req.query.matchId : 'demo';
      const limitRaw = req.query.limit;
      const limit =
        typeof limitRaw === 'string' && !Number.isNaN(Number(limitRaw))
          ? Math.min(Math.max(1, Number(limitRaw)), 100)
          : 50;

      const messages = await chatService.getMessages(matchId, limit);
      res.status(200).json({
        success: true,
        matchId,
        messages: messages.map(toChatResponseDto),
      });
    },

    postMessage: async (req: Request, res: Response): Promise<void> => {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const saved = await chatService.sendMessage({
        userId: req.user.id,
        matchId: req.body.matchId,
        message: req.body.message,
      });

      res.status(201).json({
        success: true,
        message: toChatResponseDto(saved),
      });
    },

    reportMessage: async (req: Request, res: Response): Promise<void> => {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const messageId = typeof req.params.id === 'string' ? req.params.id : '';
      const updated = await chatService.reportMessage(messageId);
      res.status(200).json({
        success: true,
        message: toChatResponseDto(updated),
      });
    },

    moderateMessage: async (req: Request, res: Response): Promise<void> => {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }
      if (req.user.role !== 'admin') {
        throw new ForbiddenError('Admin role required to moderate chat messages');
      }

      const messageId = typeof req.params.id === 'string' ? req.params.id : '';
      const updated = await chatService.moderateMessage({
        id: messageId,
        moderatorId: req.user.id,
        moderationStatus: req.body.moderationStatus,
        muteUserMinutes: req.body.muteUserMinutes,
      });

      res.status(200).json({
        success: true,
        message: toChatResponseDto(updated),
      });
    },

    getModerationDashboard: async (req: Request, res: Response): Promise<void> => {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }
      if (req.user.role !== 'admin') {
        throw new ForbiddenError('Admin role required to inspect moderation dashboard');
      }

      const data = await chatService.getModerationDashboard();
      res.status(200).json({
        success: true,
        blockedMessages: data.blockedMessages,
        spamUsers: data.spamUsers,
        reportedMessages: data.reportedMessages.map(toChatResponseDto),
        bannedUsers: data.bannedUsers,
      });
    },

    banUser: async (req: Request, res: Response): Promise<void> => {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }
      if (req.user.role !== 'admin') {
        throw new ForbiddenError('Admin role required to ban or unban users');
      }

      const targetUserId = typeof req.params.userId === 'string' ? req.params.userId : '';
      const result = await chatService.banOrUnbanUser({
        targetUserId,
        moderatorId: req.user.id,
        banMinutes: req.body.banMinutes,
        unban: req.body.unban,
        reason: req.body.reason,
      });

      res.status(200).json({
        success: true,
        ...result,
      });
    },
  };
}
