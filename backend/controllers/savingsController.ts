import type { Request, Response } from "express";
import * as service from "../services/savinggoalsServices";

const userIdOf = (req: Request): string => {
  const id = (req as any).user?.id;
  if (!id) throw new service.ServiceError(401, "Not authenticated.");
  return id as string;
};

const param = (req: Request, name: string): string => {
  const value = req.params[name] as string | string[] | undefined;
  const single = Array.isArray(value) ? value[0] : value;
  if (!single) throw new service.ServiceError(400, `Missing ${name}.`);
  return single;
};

const handle =
  (fn: (req: Request) => Promise<unknown>, okStatus = 200) =>
  async (req: Request, res: Response) => {
    try {
      res.status(okStatus).json({ data: await fn(req) });
    } catch (err) {
      if (err instanceof service.ServiceError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error("[savings-goals]", err);
      res.status(500).json({ error: "Something went wrong. Please try again." });
    }
  };

export const savingsGoalsController = {
  listAccounts: handle((req) => service.listAccounts(userIdOf(req))),
  list: handle((req) => service.listGoals(userIdOf(req))),
  sync: handle((req) => service.syncAutoContributions(userIdOf(req))),
  get: handle((req) => service.getGoalDetail(userIdOf(req), param(req, "id"))),
  create: handle((req) => service.createGoal(userIdOf(req), req.body ?? {}), 201),
  update: handle((req) => service.updateGoal(userIdOf(req), param(req, "id"), req.body ?? {})),
  setStatus: handle((req) => service.setGoalStatus(userIdOf(req), param(req, "id"), String(req.body?.status))),
  remove: handle((req) => service.deleteGoal(userIdOf(req), param(req, "id"))),
  candidates: handle((req) => service.listLinkCandidates(userIdOf(req), param(req, "id"))),
  addContribution: handle(
    (req) => service.addContribution(userIdOf(req), param(req, "id"), req.body ?? {}),
    201,
  ),
  updateContribution: handle((req) =>
    service.updateContribution(userIdOf(req), param(req, "id"), param(req, "contributionId"), req.body ?? {}),
  ),
  removeContribution: handle((req) =>
    service.deleteContribution(userIdOf(req), param(req, "id"), param(req, "contributionId")),
  ),
};