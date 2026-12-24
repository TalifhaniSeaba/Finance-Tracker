import type { Request } from "express";
import { supabase } from "../src/config/supabase";
import type { Response, NextFunction } from "express";
import type { AuthRequest } from "../middleware/authenticate";

type AuditResult = "success" | "failure" | "denied";

export async function writeAuditLog(input: {
  actorId?: string | null;
  targetUserId?: string | null;
  action: string;
  result: AuditResult;
  request?: Request;
  metadata?: Record<string, string | number | boolean | null>;
}) {
  const { error } = await supabase.from("admin_audit_logs").insert({
    actor_id: input.actorId ?? null,
    target_user_id: input.targetUserId ?? null,
    action: input.action,
    result: input.result,
    request_id: input.request?.header("x-request-id")?.slice(0, 128) ?? null,
    metadata: input.metadata ?? {},
  });
  if (error) {
    // The request can continue, but the failure is visible to operators.
    console.error("Audit event could not be recorded.");
  }
}

export function auditUserRequest(req: AuthRequest, res: Response, next: NextFunction) {
  const userId = req.user?.id;
  res.once("finish", () => {
    if (!userId) return;
    const safePath = `${req.baseUrl}${req.path}`
      .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, ":id")
      .replace(/\d+/g, ":n")
      .slice(0, 180);
    void writeAuditLog({
      actorId: userId,
      targetUserId: userId,
      action: `api_request_${req.method.toLowerCase()}`,
      result: res.statusCode < 400 ? "success" : "failure",
      request: req,
      metadata: { path: safePath, statusCode: res.statusCode },
    });
  });
  next();
}
