import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { Router } from 'express';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { metricsState } from '../../config/metrics.js';
import { getDb, withTx } from '../../db/index.js';
import { auditLogs, refreshTokens, users, type UserRole } from '../../db/schema.js';
import { Errors } from '../../lib/errors.js';
import { authenticate } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';

export const authRouter = Router();

const RegisterSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(8).max(128),
  fullName: z.string().min(2).max(120),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const RefreshSchema = z.object({
  refreshToken: z.string().min(20),
});

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function issueAccessToken(user: { id: string; email: string; role: UserRole; fullName: string }): string {
  const opts: SignOptions = { expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'] };
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      fullName: user.fullName,
      type: 'access',
    },
    env.JWT_ACCESS_SECRET,
    opts
  );
}

async function issueTokenPair(user: { id: string; email: string; role: UserRole; fullName: string }) {
  const accessToken = issueAccessToken(user);
  const rawRefresh = crypto.randomBytes(40).toString('hex');
  const tokenHash = hashToken(rawRefresh);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const db = await getDb();
  const tokenId = crypto.randomUUID();
  await db.insert(refreshTokens).values({
    id: tokenId,
    userId: user.id,
    tokenHash,
    expiresAt,
  });

  return { accessToken, refreshToken: rawRefresh, tokenId };
}

authRouter.post('/register', validateBody(RegisterSchema), async (req, res, next) => {
  try {
    const email = req.body.email.trim().toLowerCase();
    const db = await getDb();
    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (existing.length > 0) {
      return next(Errors.conflict('An account with this email already exists.'));
    }

    const passwordHash = await bcrypt.hash(req.body.password, 10);
    const userId = crypto.randomUUID();
    // Security rule: public registration ALWAYS assigns 'learner' role; privileged roles require admin provisioning.
    const newUser = {
      id: userId,
      email,
      passwordHash,
      fullName: req.body.fullName.trim(),
      role: 'learner' as UserRole,
    };

    await db.insert(users).values(newUser);
    await db.insert(auditLogs).values({
      id: crypto.randomUUID(),
      actorId: userId,
      actorRole: 'learner',
      action: 'auth.register',
      resourceType: 'user',
      resourceId: userId,
      requestId: req.requestId,
    });

    const tokens = await issueTokenPair(newUser);
    res.status(201).json({
      data: {
        user: { id: newUser.id, email: newUser.email, fullName: newUser.fullName, role: newUser.role },
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', validateBody(LoginSchema), async (req, res, next) => {
  try {
    const email = req.body.email.trim().toLowerCase();
    const db = await getDb();
    const [user] = await db.select().from(users).where(eq(users.email, email));
    if (!user || !user.isActive) {
      return next(Errors.unauthorized('Invalid email or password.'));
    }

    const valid = await bcrypt.compare(req.body.password, user.passwordHash);
    if (!valid) {
      return next(Errors.unauthorized('Invalid email or password.'));
    }

    metricsState.authLoginsTotal += 1;
    const tokens = await issueTokenPair(user);
    await db.insert(auditLogs).values({
      id: crypto.randomUUID(),
      actorId: user.id,
      actorRole: user.role,
      action: 'auth.login',
      resourceType: 'user',
      resourceId: user.id,
      requestId: req.requestId,
    });

    res.json({
      data: {
        user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role },
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', validateBody(RefreshSchema), async (req, res, next) => {
  try {
    const incomingHash = hashToken(req.body.refreshToken);
    const rotated = await withTx(async (tx) => {
      const [record] = await tx
        .select()
        .from(refreshTokens)
        .where(eq(refreshTokens.tokenHash, incomingHash));

      if (!record) {
        throw Errors.unauthorized('Refresh token not recognized.');
      }
      if (record.revokedAt) {
        // Token replay detected: revoke all active refresh tokens for this user.
        await tx
          .update(refreshTokens)
          .set({ revokedAt: new Date() })
          .where(and(eq(refreshTokens.userId, record.userId), isNull(refreshTokens.revokedAt)));
        throw Errors.unauthorized('Refresh token has been revoked.');
      }
      if (record.expiresAt < new Date()) {
        throw Errors.unauthorized('Refresh token has expired.');
      }

      const [user] = await tx.select().from(users).where(eq(users.id, record.userId));
      if (!user || !user.isActive) {
        throw Errors.unauthorized('User account is unavailable.');
      }

      const newRaw = crypto.randomBytes(40).toString('hex');
      const newId = crypto.randomUUID();
      await tx.insert(refreshTokens).values({
        id: newId,
        userId: user.id,
        tokenHash: hashToken(newRaw),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      });
      await tx
        .update(refreshTokens)
        .set({ revokedAt: new Date(), replacedById: newId })
        .where(eq(refreshTokens.id, record.id));

      return {
        user,
        accessToken: issueAccessToken(user),
        refreshToken: newRaw,
      };
    });

    res.json({
      data: {
        user: {
          id: rotated.user.id,
          email: rotated.user.email,
          fullName: rotated.user.fullName,
          role: rotated.user.role,
        },
        accessToken: rotated.accessToken,
        refreshToken: rotated.refreshToken,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', validateBody(RefreshSchema), async (req, res, next) => {
  try {
    const db = await getDb();
    const tokenHash = hashToken(req.body.refreshToken);
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.tokenHash, tokenHash), isNull(refreshTokens.revokedAt)));

    res.json({ data: { loggedOut: true } });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', authenticate, async (req, res) => {
  res.json({ data: { user: req.user } });
});
