import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { AuthenticatedUser, UserRole } from '../../../domain/entities/User';
import type { IJwtBlacklist } from '../../../infrastructure/security/JwtBlacklistStore';
import { ForbiddenError, UnauthorizedError } from '../../../shared/errors/AppError';

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthenticatedUser;
  }
}

interface VerifiedJwtClaims {
  sub?: string;
  email?: string;
  role?: UserRole;
  jti?: string;
  exp?: number;
}

/**
 * Authenticates Bearer JWT tokens, checks optional revocation blacklist, and populates req.user.
 */
export function authenticate(params: { jwtSecret: string; jwtBlacklist?: IJwtBlacklist }) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      next(new UnauthorizedError('Missing or invalid Authorization header'));
      return;
    }

    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      next(new UnauthorizedError('Missing Bearer token'));
      return;
    }

    let decoded: VerifiedJwtClaims;
    try {
      decoded = jwt.verify(token, params.jwtSecret) as VerifiedJwtClaims;
    } catch {
      next(new UnauthorizedError('Invalid or expired token'));
      return;
    }

    if (!decoded.sub || !decoded.email || !decoded.role) {
      next(new UnauthorizedError('Malformed token payload'));
      return;
    }

    if (decoded.jti && params.jwtBlacklist) {
      const revoked = await params.jwtBlacklist.isRevoked(decoded.jti);
      if (revoked) {
        next(new UnauthorizedError('Token has been revoked'));
        return;
      }
    }

    req.user = {
      id: decoded.sub,
      email: decoded.email,
      role: decoded.role,
      jti: decoded.jti,
      exp: decoded.exp,
    };

    next();
  };
}

/**
 * Enforces role-based authorization independently of authentication.
 */
export function authorize(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(new ForbiddenError('Insufficient permissions'));
      return;
    }

    next();
  };
}
