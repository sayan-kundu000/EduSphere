import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { eq } from 'drizzle-orm';
import { env } from '../config/env.js';
import { getDb } from '../db/index.js';
import { users, type UserRole } from '../db/schema.js';
import { Errors } from '../lib/errors.js';

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  fullName: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

interface AccessTokenClaims {
  sub: string;
  email: string;
  role: UserRole;
  fullName: string;
  type: 'access';
}

export async function verifyBearerUser(authHeader?: string): Promise<AuthUser | undefined> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return undefined;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return undefined;

  let decoded: AccessTokenClaims;
  try {
    decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenClaims;
  } catch {
    throw Errors.unauthorized('Invalid or expired access token.');
  }

  if (decoded.type !== 'access' || !decoded.sub) {
    throw Errors.unauthorized('Invalid token type.');
  }

  const db = await getDb();
  const [user] = await db
    .select({
      id: users.id,
      email: users.email,
      role: users.role,
      fullName: users.fullName,
      isActive: users.isActive,
    })
    .from(users)
    .where(eq(users.id, decoded.sub));

  if (!user || !user.isActive) {
    throw Errors.unauthorized('User account is inactive or missing.');
  }

  return {
    id: user.id,
    email: user.email,
    role: user.role,
    fullName: user.fullName,
  };
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await verifyBearerUser(req.header('Authorization'));
    if (!user) {
      return next(Errors.unauthorized('Bearer authentication token is required.'));
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export async function optionalAuthenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const header = req.header('Authorization');
    if (header) {
      req.user = await verifyBearerUser(header);
    }
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRoles(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(Errors.unauthorized());
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(Errors.forbidden(`Role '${req.user.role}' is not permitted to access this resource.`));
    }
    next();
  };
}
