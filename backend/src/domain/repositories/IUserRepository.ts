import type { RefreshTokenEntity, UserEntity, UserRole } from '../entities/User';

export interface CreateUserInput {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
}

export interface CreateRefreshTokenInput {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface IUserQueryRepository {
  findByEmail(email: string): Promise<UserEntity | null>;
  findById(id: string): Promise<UserEntity | null>;
  findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenEntity | null>;
}

export interface IUserCommandRepository {
  createUser(input: CreateUserInput): Promise<UserEntity>;
  saveRefreshToken(input: CreateRefreshTokenInput): Promise<RefreshTokenEntity>;
  consumeRefreshToken?(tokenHash: string): Promise<RefreshTokenEntity | null>;
  revokeRefreshToken(tokenHash: string): Promise<void>;
  revokeAllUserRefreshTokens(userId: string): Promise<void>;
  setUserMutedUntil?(userId: string, mutedUntil: Date | null): Promise<UserEntity | null>;
  updateUserProfile?(
    userId: string,
    updates: {
      name?: string;
      favoriteTeam?: string | null;
      incrementMatchesWatched?: number;
    },
  ): Promise<UserEntity | null>;
}
