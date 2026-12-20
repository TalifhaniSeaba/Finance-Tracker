import type { RequestHandler } from 'express';
import type { ZodSchema } from 'zod';

export const validate =
  (schema: ZodSchema, part: 'body' | 'params' = 'body'): RequestHandler =>
  (req, res, next) => {
    const r = schema.safeParse(req[part]);
    if (!r.success) return res.status(400).json({ error: 'Validation failed', details: r.error.flatten() });
    Object.defineProperty(req, part, { value: r.data, writable: true, configurable: true });
    next();
  };