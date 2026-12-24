import { Request, Response, NextFunction } from "express";
import { supabase, supabaseAuth } from "../src/config/supabase";
import { writeAuditLog } from "../services/auditLog";
import type { User } from "@supabase/supabase-js";


export interface AuthRequest extends Request {
  user?: User;
}

export const verifyToken = async (token: string): Promise<User | null> => {
  const { data, error } = await supabaseAuth.auth.getUser(token);
  if (error || !data.user) return null;
  const claimsResult = await supabaseAuth.auth.getClaims(token);
  if (claimsResult.error) return null;
  const { data: control, error: controlError } = await supabase.from("admin_user_controls").select("is_suspended, revoked_before").eq("user_id", data.user.id).maybeSingle();
  if (controlError) return null;
  if (control?.is_suspended || isRevoked(control?.revoked_before, claimsResult.data?.claims?.iat)) return null;
  return data.user;
};

function isRevoked(revokedBefore: string | null | undefined, issuedAt: unknown) {
  if (!revokedBefore || typeof issuedAt !== "number") return false;
  return issuedAt * 1000 <= new Date(revokedBefore).getTime();
}

export const authenticate = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader) {
      return res.status(401).json({
        error: "Authentication required.",
      });
    }

    const token = authHeader.replace("Bearer ", "").trim();
    if (!token) {
      return res.status(401).json({
        error: "Authentication required.",
      });
    }

    const { data, error } = await supabaseAuth.auth.getUser(token);

    if (error || !data.user) {
      return res.status(401).json({
        error: "Invalid or expired session.",
      });
    }

    const [claimsResult, controlResult] = await Promise.all([
      supabaseAuth.auth.getClaims(token),
      supabase.from("admin_user_controls").select("is_suspended, revoked_before").eq("user_id", data.user.id).maybeSingle(),
    ]);
    if (claimsResult.error || controlResult.error) {
      return res.status(503).json({ error: "Unable to verify your account access." });
    }
    if (controlResult.data?.is_suspended || isRevoked(controlResult.data?.revoked_before, claimsResult.data?.claims?.iat)) {
      return res.status(401).json({ error: "This session is no longer active. Please sign in again." });
    }

    req.user = data.user;

    next();
  } catch (err: unknown) {
    console.error("Authentication error:", err);
    return res.status(500).json({
      error: "Unable to verify your session. Please try again.",
    });
  }
};

/** Admin access requires a trusted app_metadata role and an MFA aal2 claim. */
export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  const user = req.user;
  if (!user || user.app_metadata?.role !== "admin") {
    await writeAuditLog({ actorId: user?.id, action: "admin_access_denied", result: "denied", request: req, metadata: { path: req.path } });
    return res.status(403).json({ error: "Administrator access required." });
  }

  const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!token) return res.status(401).json({ error: "Authentication required." });

  try {
    const { data, error } = await supabaseAuth.auth.getClaims(token);
    if (error || data?.claims?.aal !== "aal2") {
      await writeAuditLog({ actorId: user.id, action: "admin_mfa_required", result: "denied", request: req });
      return res.status(403).json({ error: "Administrator multi-factor authentication is required." });
    }
    next();
  } catch (error) {
    console.error("Admin authorization check failed.");
    return res.status(503).json({ error: "Unable to verify administrator access." });
  }
};
