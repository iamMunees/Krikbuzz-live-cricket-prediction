import { randomUUID } from 'node:crypto';
import type { RefreshTokenEntity, UserEntity } from '../../../domain/entities/User';
import type {
  CreateRefreshTokenInput,
  CreateUserInput,
  IUserCommandRepository,
  IUserQueryRepository,
} from '../../../domain/repositories/IUserRepository';

/**
 * In-memory CQRS User repository used by automated test suites without a live PostgreSQL server.
 */
export class InMemoryUserRepository implements IUserQueryRepository, IUserCommandRepository {
  private readonly users = new Map<string, UserEntity>();
  private readonly refreshTokens = new Map<string, RefreshTokenEntity>();

  async findByEmail(email: string): Promise<UserEntity | null> {
    const target = email.toLowerCase();
    for (const user of this.users.values()) {
      if (user.email === target) return user;
    }
    return null;
  }

  async findById(id: string): Promise<UserEntity | null> {
    return this.users.get(id) ?? null;
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenEntity | null> {
    return this.refreshTokens.get(tokenHash) ?? null;
  }

  async createUser(input: CreateUserInput): Promise<UserEntity> {
    const now = new Date();
    const user: UserEntity = {
      id: randomUUID(),
      name: input.name,
      email: input.email.toLowerCase(),
      passwordHash: input.passwordHash,
      role: input.role,
      mutedUntil: null,
      favoriteTeam: null,
      matchesWatched: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.users.set(user.id, user);
    return user;
  }

  async saveRefreshToken(input: CreateRefreshTokenInput): Promise<RefreshTokenEntity> {
    const entity: RefreshTokenEntity = {
      id: randomUUID(),
      userId: input.userId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
      createdAt: new Date(),
    };
    this.refreshTokens.set(entity.tokenHash, entity);
    return entity;
  }

  async consumeRefreshToken(tokenHash: string): Promise<RefreshTokenEntity | null> {
    const existing = this.refreshTokens.get(tokenHash);
    if (!existing || existing.revokedAt !== null || existing.expiresAt.getTime() <= Date.now()) {
      return null;
    }
    existing.revokedAt = new Date();
    return { ...existing };
  }

  async revokeRefreshToken(tokenHash: string): Promise<void> {
    const existing = this.refreshTokens.get(tokenHash);
    if (existing && !existing.revokedAt) {
      existing.revokedAt = new Date();
    }
  }

  async revokeAllUserRefreshTokens(userId: string): Promise<void> {
    for (const token of this.refreshTokens.values()) {
      if (token.userId === userId && !token.revokedAt) {
        token.revokedAt = new Date();
      }
    }
  }

  async setUserMutedUntil(userId: string, mutedUntil: Date | null): Promise<UserEntity | null> {
    const user = this.users.get(userId);
    if (!user) return null;
    user.mutedUntil = mutedUntil;
    user.updatedAt = new Date();
    return { ...user };
  }

  async updateUserProfile(
    userId: string,
    updates: {
      name?: string;
      favoriteTeam?: string | null;
      incrementMatchesWatched?: number;
    },
  ): Promise<UserEntity | null> {
    const user = this.users.get(userId);
    if (!user) return null;
    if (updates.name !== undefined) user.name = updates.name;
    if (updates.favoriteTeam !== undefined) user.favoriteTeam = updates.favoriteTeam;
    if (updates.incrementMatchesWatched && updates.incrementMatchesWatched > 0) {
      user.matchesWatched = (user.matchesWatched ?? 0) + updates.incrementMatchesWatched;
    }
    user.updatedAt = new Date();
    return { ...user };
  }

  listAllUsersSnapshot(): UserEntity[] {
    return Array.from(this.users.values()).map((u) => ({ ...u }));
  }
}
