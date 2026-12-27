import type { UserEntity, UserRole } from '../../../domain/entities/User';
import type { AuthTokenResult } from '../../../application/services/AuthApplicationService';

export interface AuthUserDto {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface AuthResponseDto {
  token: string;
  refreshToken?: string;
  user: AuthUserDto;
}

/**
 * Maps internal UserEntity to a safe API DTO without passwordHash.
 */
export function toAuthUserDto(user: UserEntity): AuthUserDto {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

/**
 * Maps authentication output to the public AuthResponse DTO (optionally omitting refreshToken when HttpOnly cookie is active).
 */
export function toAuthResponseDto(
  result: AuthTokenResult,
  options?: { includeRefreshToken?: boolean },
): AuthResponseDto {
  const includeRefresh = options?.includeRefreshToken !== false;
  return {
    token: result.token,
    ...(includeRefresh ? { refreshToken: result.refreshToken } : {}),
    user: toAuthUserDto(result.user),
  };
}
