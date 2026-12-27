export type UserRole = 'fan' | 'admin';

export interface UserEntity {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  mutedUntil?: Date | null;
  favoriteTeam?: string | null;
  matchesWatched?: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface RefreshTokenEntity {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: UserRole;
  jti?: string;
  exp?: number;
}
