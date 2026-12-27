import type { PrismaClient } from '@prisma/client';
import type { RefreshTokenEntity, UserEntity } from '../../domain/entities/User';
import type {
  CreateRefreshTokenInput,
  CreateUserInput,
  IUserCommandRepository,
} from '../../domain/repositories/IUserRepository';

/**
 * Prisma-backed CQRS Command repository for mutating users and refresh tokens.
 */
export class UserCommandRepository implements IUserCommandRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createUser(input: CreateUserInput): Promise<UserEntity> {
    return this.prisma.users.create({
      data: {
        name: input.name,
        email: input.email.toLowerCase(),
        passwordHash: input.passwordHash,
        role: input.role,
      },
    });
  }

  async saveRefreshToken(input: CreateRefreshTokenInput): Promise<RefreshTokenEntity> {
    return this.prisma.refreshTokens.create({ data: input });
  }

  async consumeRefreshToken(tokenHash: string): Promise<RefreshTokenEntity | null> {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.refreshTokens.updateMany({
        where: {
          tokenHash,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { revokedAt: now },
      });
      if (claimed.count !== 1) return null;
      return tx.refreshTokens.findUnique({ where: { tokenHash } });
    });
  }

  async revokeRefreshToken(tokenHash: string): Promise<void> {
    await this.prisma.refreshTokens.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAllUserRefreshTokens(userId: string): Promise<void> {
    await this.prisma.refreshTokens.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async setUserMutedUntil(userId: string, mutedUntil: Date | null): Promise<UserEntity | null> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.users.findUnique({ where: { id: userId } });
      if (!existing) return null;
      return tx.users.update({
        where: { id: userId },
        data: { mutedUntil },
      });
    });
  }

  async updateUserProfile(
    userId: string,
    updates: {
      name?: string;
      favoriteTeam?: string | null;
      incrementMatchesWatched?: number;
    },
  ): Promise<UserEntity | null> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.users.findUnique({ where: { id: userId } });
      if (!existing) return null;
      return tx.users.update({
        where: { id: userId },
        data: {
          ...(updates.name !== undefined ? { name: updates.name } : {}),
          ...(updates.favoriteTeam !== undefined ? { favoriteTeam: updates.favoriteTeam } : {}),
          ...(updates.incrementMatchesWatched && updates.incrementMatchesWatched > 0
            ? { matchesWatched: { increment: updates.incrementMatchesWatched } }
            : {}),
        },
      });
    });
  }
}
