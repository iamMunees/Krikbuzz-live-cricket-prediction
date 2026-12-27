import { createHash, randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt, { type SignOptions } from 'jsonwebtoken';
import type { RefreshTokenEntity, UserEntity } from '../../domain/entities/User';
import type {
  IUserCommandRepository,
  IUserQueryRepository,
} from '../../domain/repositories/IUserRepository';
import type { IJwtBlacklist } from '../../infrastructure/security/JwtBlacklistStore';
import { ConflictError, UnauthorizedError } from '../../shared/errors/AppError';

export interface AuthTokenResult {
  token: string;
  refreshToken: string;
  user: UserEntity;
}

export interface AuthServiceOptions {
  jwtSecret: string;
  jwtExpires: string;
  refreshTokenDays: number;
  bcryptRounds?: number;
}

function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Application use-case service handling user signup, login, refresh rotation, and logout revocation.
 */
export class AuthApplicationService {
  private readonly bcryptRounds: number;

  constructor(
    private readonly userQueryRepo: IUserQueryRepository,
    private readonly userCommandRepo: IUserCommandRepository,
    private readonly jwtBlacklist: IJwtBlacklist,
    private readonly options: AuthServiceOptions,
  ) {
    this.bcryptRounds = options.bcryptRounds ?? 10;
  }

  async signup(input: { name: string; email: string; password: string }): Promise<AuthTokenResult> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const existing = await this.userQueryRepo.findByEmail(normalizedEmail);
    if (existing) {
      throw new ConflictError('Email already exists');
    }

    const passwordHash = await bcrypt.hash(input.password, this.bcryptRounds);
    const user = await this.userCommandRepo.createUser({
      name: input.name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: 'fan',
    });

    return this.issueTokens(user);
  }

  async login(input: { email: string; password: string }): Promise<AuthTokenResult> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const user = await this.userQueryRepo.findByEmail(normalizedEmail);
    if (!user) {
      throw new UnauthorizedError('Invalid credentials');
    }

    const passwordValid = await bcrypt.compare(input.password, user.passwordHash);
    if (!passwordValid) {
      throw new UnauthorizedError('Invalid credentials');
    }

    return this.issueTokens(user);
  }

  async refresh(rawRefreshToken: string): Promise<AuthTokenResult> {
    const tokenHash = hashToken(rawRefreshToken);

    let claimed: RefreshTokenEntity | null;
    if (this.userCommandRepo.consumeRefreshToken) {
      claimed = await this.userCommandRepo.consumeRefreshToken(tokenHash);
      if (!claimed) {
        const stored = await this.userQueryRepo.findRefreshTokenByHash(tokenHash);
        if (stored && stored.revokedAt !== null) {
          // Refresh token reuse detected: revoke all active sessions for this user.
          await this.userCommandRepo.revokeAllUserRefreshTokens(stored.userId);
        }
        throw new UnauthorizedError('Invalid or expired refresh token');
      }
    } else {
      const stored = await this.userQueryRepo.findRefreshTokenByHash(tokenHash);
      if (!stored || stored.revokedAt !== null || stored.expiresAt.getTime() <= Date.now()) {
        if (stored && stored.revokedAt !== null) {
          await this.userCommandRepo.revokeAllUserRefreshTokens(stored.userId);
        }
        throw new UnauthorizedError('Invalid or expired refresh token');
      }
      await this.userCommandRepo.revokeRefreshToken(tokenHash);
      claimed = stored;
    }

    const user = await this.userQueryRepo.findById(claimed.userId);
    if (!user) {
      throw new UnauthorizedError('Invalid or expired refresh token');
    }

    return this.issueTokens(user);
  }

  async logout(params: {
    accessJti?: string;
    accessExp?: number;
    refreshToken?: string;
  }): Promise<void> {
    if (params.accessJti && params.accessExp) {
      const remainingSeconds = Math.max(1, Math.ceil(params.accessExp - Date.now() / 1000));
      await this.jwtBlacklist.revoke(params.accessJti, remainingSeconds);
    }

    if (params.refreshToken) {
      await this.userCommandRepo.revokeRefreshToken(hashToken(params.refreshToken));
    }
  }

  private async issueTokens(user: UserEntity): Promise<AuthTokenResult> {
    const token = jwt.sign({ email: user.email, role: user.role }, this.options.jwtSecret, {
      subject: user.id,
      expiresIn: this.options.jwtExpires as SignOptions['expiresIn'],
      jwtid: randomUUID(),
    });

    const refreshToken = randomBytes(48).toString('hex');
    const expiresAt = new Date(Date.now() + this.options.refreshTokenDays * 24 * 60 * 60 * 1000);

    await this.userCommandRepo.saveRefreshToken({
      userId: user.id,
      tokenHash: hashToken(refreshToken),
      expiresAt,
    });

    return { token, refreshToken, user };
  }
}
