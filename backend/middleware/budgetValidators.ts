import { z } from 'zod';

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const uuid = z.string().uuid();

const envelope = z.object({
  category: z.string().min(1).max(60),
  kind: z.enum(['fixed', 'flexible']),
  limit: z.number().min(0).max(1e8),
});

export const scopeParams = z.object({ accountId: uuid, month });

export const saveBody = z
  .object({ income: z.number().min(0), envelopes: z.array(envelope).max(40) })
  .refine(b => b.envelopes.reduce((s, e) => s + e.limit, 0) <= b.income + 0.005, {
    message: 'Assigned amount exceeds income',
  });

export const autoBody = z.object({ income: z.number().min(0).optional() });

export const simBody = z.object({
  changes: z.array(z.object({ category: z.string(), cutPct: z.number().min(0).max(100) })).max(40),
});

export const moveBody = z
  .object({
    from: z.string(),
    to: z.string(),
    amount: z.number().positive(),
    reason: z.string().max(200).optional(),
  })
  .refine(b => b.from !== b.to, { message: 'Source and destination must differ' });