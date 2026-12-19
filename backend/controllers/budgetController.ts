import type { Request, Response, RequestHandler } from 'express';
import * as svc from '../services/budgetServices';


type Params = { accountId: string; month: string };
type AuthedRequest = Request<Params> & { user?: { id: string } };

const unauthorized = () => Object.assign(new Error('Unauthorized'), { status: 401 });

const ctx = (req: AuthedRequest) => {
  const userId = req.user?.id;
  if (!userId) throw unauthorized();
  return { userId, accountId: req.params.accountId, month: req.params.month };
};

const wrap =
  (fn: (req: AuthedRequest, res: Response) => Promise<unknown>): RequestHandler<Params> =>
  (req, res, next) => {
    fn(req as AuthedRequest, res).catch(next);
  };

export const dataMonths: RequestHandler = (req, res, next) => {
  const userId = (req as Request & { user?: { id: string } }).user?.id;
  if (!userId) return next(unauthorized());
  svc.listDataMonths(userId).then(r => res.json(r)).catch(next);
};

export const getBudget = wrap(async (req, res) => {
  const { userId, accountId, month } = ctx(req);
  res.json(await svc.getBudgetView(userId, accountId, month));
});

export const saveBudget = wrap(async (req, res) => {
  const { userId, accountId, month } = ctx(req);
  res.json(await svc.saveBudget(userId, accountId, month, req.body.income, req.body.envelopes));
});

export const autoAllocate = wrap(async (req, res) => {
  const { userId, accountId, month } = ctx(req);
  res.json(await svc.suggestAllocation(userId, accountId, month, req.body.income));
});

export const getForecast = wrap(async (req, res) => {
  const { userId, accountId, month } = ctx(req);
  res.json(await svc.getForecast(userId, accountId, month));
});

export const simulate = wrap(async (req, res) => {
  const { userId, accountId, month } = ctx(req);
  res.json(await svc.runSimulation(userId, accountId, month, req.body.changes));
});

export const getSuggestions = wrap(async (req, res) => {
  const { userId, accountId, month } = ctx(req);
  res.json(await svc.getSuggestions(userId, accountId, month));
});

export const moveFunds = wrap(async (req, res) => {
  const { userId, accountId, month } = ctx(req);
  const { from, to, amount, reason } = req.body;
  res.json(await svc.moveFunds(userId, accountId, month, from, to, amount, reason));
});