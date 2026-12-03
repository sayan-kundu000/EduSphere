import type { NextFunction, Request, Response } from 'express';
import { ZodError, type ZodSchema } from 'zod';
import { Errors } from '../lib/errors.js';

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      req.body = schema.parse(req.body);
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        return next(
          Errors.badRequest(
            'Request payload validation failed.',
            err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
          )
        );
      }
      next(err);
    }
  };
}
