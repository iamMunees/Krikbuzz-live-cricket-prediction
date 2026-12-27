import type { PrismaClient } from '@prisma/client';
import type { IBallCommandRepository } from '../../domain/repositories/IMatchRepository';

/**
 * Prisma-backed CQRS Command repository for updating persisted ball commentary.
 */
export class BallCommandRepository implements IBallCommandRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async updateCommentary(seq: number, commentary: string, aiVersion?: string): Promise<void> {
    await this.prisma.balls.update({
      where: { seq },
      data: {
        commentary,
        aiVersion: aiVersion ?? null,
      },
    });
  }
}
