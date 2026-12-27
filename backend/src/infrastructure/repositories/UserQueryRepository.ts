import type { PrismaClient } from '@prisma/client';
import type { RefreshTokenEntity, UserEntity } from '../../domain/entities/User';
import type { IUserQueryRepository } from '../../domain/repositories/IUserRepository';

/**
 * Prisma-backed CQRS Query repository for reading users and refresh tokens.
 */
export class UserQueryRepository implements IUserQueryRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findByEmail(email: string): Promise<UserEntity | null> {
    return this.prisma.users.findUnique({ where: { email: email.toLowerCase() } });
  }

  async findById(id: string): Promise<UserEntity | null> {
    return this.prisma.users.findUnique({ where: { id } });
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenEntity | null> {
    return this.prisma.refreshTokens.findUnique({ where: { tokenHash } });
  }
}
