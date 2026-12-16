import type { Request, Response, RequestHandler } from 'express';
import * as svc from '../services/budgetServices';

type Params = { month: string };

type AuthedRequest = Request<Params> & { user?: { id: string } };

const ctx = (req: AuthedRequest) => {
  const userId = req.user?.id;
  if (!userId) throw Object.assign(new Error('Unauthorized'), { status: 401 });
  return { userId, month: req.params.month };
};

const wrap =
  (fn: (req: AuthedRequest, res: Response) => Promise<unknown>): RequestHandler<Params> =>
  (req, res, next) => {
    fn(req as AuthedRequest, res).catch(next);
  };

export const getBudget = wrap(async (req, res) => {
  const { userId, month } = ctx(req);
  res.json(await svc.getBudgetView(userId, month));
});

export const saveBudget = wrap(async (req, res) => {
  const { userId, month } = ctx(req);
  res.json(await svc.saveBudget(userId, month, req.body.income, req.body.envelopes));
});

export const autoAllocate = wrap(async (req, res) => {
  const { userId, month } = ctx(req);
  res.json(await svc.suggestAllocation(userId, month, req.body.income));
});

export const getForecast = wrap(async (req, res) => {
  const { userId, month } = ctx(req);
  res.json(await svc.getForecast(userId, month));
});

export const simulate = wrap(async (req, res) => {
  const { userId, month } = ctx(req);
  res.json(await svc.runSimulation(userId, month, req.body.changes));
});

export const getSuggestions = wrap(async (req, res) => {
  const { userId, month } = ctx(req);
  res.json(await svc.getSuggestions(userId, month));
});

export const moveFunds = wrap(async (req, res) => {
  const { userId, month } = ctx(req);
  const { from, to, amount, reason } = req.body;
  res.json(await svc.moveFunds(userId, month, from, to, amount, reason));
});