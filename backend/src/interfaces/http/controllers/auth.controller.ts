import type { Request, Response } from 'express';
import type { AuthApplicationService } from '../../../application/services/AuthApplicationService';
import {
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
} from '../../../shared/errors/AppError';
import { toAuthResponseDto } from '../dtos/AuthResponse';

export const REFRESH_COOKIE_NAME = 'lc_refresh_token';

export interface AuthControllerOptions {
  corsOrigin?: string;
  isProduction?: boolean;
  refreshTokenDays?: number;
}

function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key !== name) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      return part.slice(eq + 1).trim();
    }
  }
  return null;
}

function assertCookieCsrfSafe(req: Request, corsOrigin: string): void {
  const origin = req.headers.origin;
  if (origin && corsOrigin !== '*') {
    const allowed = corsOrigin.split(',').map((o) => o.trim());
    if (!allowed.includes(origin)) {
      throw new ForbiddenError('Cross-origin cookie request rejected');
    }
  }
  if (req.headers['x-requested-with'] !== 'LiveCricket') {
    throw new ForbiddenError('Missing CSRF header for cookie authentication');
  }
}

/**
 * Thin HTTP controller delegating authentication requests and setting HttpOnly refresh cookies cleanly.
 */
export function createAuthController(
  authService: AuthApplicationService,
  options: AuthControllerOptions = {},
) {
  const isProd = options.isProduction ?? process.env.NODE_ENV === 'production';
  const refreshDays = options.refreshTokenDays ?? 7;
  const corsOrigin = options.corsOrigin ?? '*';

  const setRefreshCookie = (res: Response, refreshToken: string) => {
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
      maxAge: refreshDays * 24 * 60 * 60 * 1000,
    });
  };

  const clearRefreshCookie = (res: Response) => {
    res.clearCookie(REFRESH_COOKIE_NAME, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
    });
  };

  return {
    signup: async (req: Request, res: Response): Promise<void> => {
      const result = await authService.signup(req.body);
      setRefreshCookie(res, result.refreshToken);
      const includeRefreshToken = req.headers['x-cookie-auth'] !== '1';
      res.status(201).json(toAuthResponseDto(result, { includeRefreshToken }));
    },

    login: async (req: Request, res: Response): Promise<void> => {
      const result = await authService.login(req.body);
      setRefreshCookie(res, result.refreshToken);
      const includeRefreshToken = req.headers['x-cookie-auth'] !== '1';
      res.status(200).json(toAuthResponseDto(result, { includeRefreshToken }));
    },

    refresh: async (req: Request, res: Response): Promise<void> => {
      const bodyToken =
        typeof req.body?.refreshToken === 'string' && req.body.refreshToken.trim()
          ? req.body.refreshToken.trim()
          : null;
      const cookieToken = bodyToken
        ? null
        : parseCookieValue(req.headers.cookie, REFRESH_COOKIE_NAME);

      if (!bodyToken && cookieToken) {
        assertCookieCsrfSafe(req, corsOrigin);
      }

      const rawToken = bodyToken ?? cookieToken;
      if (!rawToken) {
        if (req.headers['x-cookie-auth'] === '1') {
          throw new UnauthorizedError('Refresh session cookie not found');
        }
        throw new ValidationError('Refresh token is required');
      }

      const result = await authService.refresh(rawToken);
      setRefreshCookie(res, result.refreshToken);
      const includeRefreshToken = req.headers['x-cookie-auth'] !== '1';
      res.status(200).json(toAuthResponseDto(result, { includeRefreshToken }));
    },

    logout: async (req: Request, res: Response): Promise<void> => {
      const bodyToken =
        typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : undefined;
      const cookieToken = parseCookieValue(req.headers.cookie, REFRESH_COOKIE_NAME) ?? undefined;
      clearRefreshCookie(res);
      await authService.logout({
        accessJti: req.user?.jti,
        accessExp: req.user?.exp,
        refreshToken: bodyToken ?? cookieToken,
      });
      res.status(200).json({ success: true, message: 'Logged out' });
    },
  };
}
