import type { NextFunction, Request, Response } from 'express';
import { logger } from '../config/logger.js';
import { AppError } from '../lib/errors.js';

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const requestId = req.requestId || 'unknown';

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
        requestId,
      },
    });
    return;
  }

  // Handle PostgreSQL / PGlite constraint errors safely without leaking SQL internals.
  const pgErr = err as { code?: string; constraint?: string; message?: string };
  if (pgErr && typeof pgErr.code === 'string') {
    if (pgErr.code === '23505') {
      res.status(409).json({
        error: {
          code: 'DUPLICATE_RESOURCE',
          message: 'A conflicting record already exists.',
          requestId,
        },
      });
      return;
    }
    if (pgErr.code === '23503') {
      res.status(400).json({
        error: {
          code: 'INVALID_REFERENCE',
          message: 'Referenced resource does not exist.',
          requestId,
        },
      });
      return;
    }
    if (pgErr.code === '23514') {
      res.status(400).json({
        error: {
          code: 'CONSTRAINT_VIOLATION',
          message: 'Submitted values violate domain boundaries.',
          requestId,
        },
      });
      return;
    }
  }

  logger.error('unhandled_api_error', {
    requestId,
    path: req.originalUrl,
    error: err instanceof Error ? err.message : String(err),
  });

  res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred. Please retry or quote your requestId.',
      requestId,
    },
  });
}
