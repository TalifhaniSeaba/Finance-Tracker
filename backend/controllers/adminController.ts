import type { Request, Response } from "express";
import { supabase, supabaseAuth } from "../src/config/supabase";
import type { AuthRequest } from "../middleware/authenticate";
import { writeAuditLog } from "../services/auditLog";
import { disconnectUserSockets } from "../src/socket";

const pageSize = 50;
const maxPage = 10_000;

function parsePage(value: unknown) {
  const page = Number(value ?? 1);
  return Number.isInteger(page) && page >= 1 ? Math.min(page, maxPage) : 1;
}

function validUserId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function safeReason(value: unknown) {
  return typeof value === "string" ? value.trim().slice(0, 500) : "";
}

export async function listUsers(req: AuthRequest, res: Response) {
  let page = parsePage(req.query.page);
  const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase().slice(0, 120) : "";
  let directoryPage;
  if (search) {
    const matches = [];
    for (let scanPage = 1; scanPage <= maxPage; scanPage += 1) {
      const { data, error } = await supabase.auth.admin.listUsers({ page: scanPage, perPage: pageSize });
      if (error) return res.status(502).json({ error: "Unable to load users." });
      const ids = data.users.map((user) => user.id);
      const { data: profileRows, error: profileError } = ids.length
        ? await supabase.from("profiles").select("id, first_name, last_name").in("id", ids)
        : { data: [], error: null };
      if (profileError) return res.status(502).json({ error: "Unable to search user profiles." });
      const nameById = new Map((profileRows ?? []).map((profile) => [profile.id, `${profile.first_name ?? ""} ${profile.last_name ?? ""}`]));
      matches.push(...data.users.filter((user) => `${user.email ?? ""} ${user.id} ${nameById.get(user.id) ?? ""}`.toLowerCase().includes(search)));
      if (data.users.length < pageSize) break;
    }
    const filtered = matches.slice((page - 1) * pageSize, page * pageSize);
    directoryPage = { users: filtered, hasMore: matches.length > page * pageSize };
  } else {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: pageSize });
    if (error) return res.status(502).json({ error: "Unable to load users." });
    directoryPage = { users: data.users, hasMore: data.users.length === pageSize };
  }
  const pageUsers = directoryPage.users;

  const ids = pageUsers.map((user) => user.id);
  const [profiles, accounts, imports] = ids.length ? await Promise.all([
    supabase.from("profiles").select("id, first_name, last_name").in("id", ids),
    supabase.from("bank_accounts").select("user_id").in("user_id", ids),
    supabase.from("statement_imports").select("user_id").in("user_id", ids),
  ]) : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }];
  if (profiles.error || accounts.error || imports.error) return res.status(502).json({ error: "Unable to load user directory." });

  const profileMap = new Map((profiles.data ?? []).map((row) => [row.id, row]));
  const accountCounts = new Map<string, number>();
  const importCounts = new Map<string, number>();
  for (const row of accounts.data ?? []) accountCounts.set(row.user_id, (accountCounts.get(row.user_id) ?? 0) + 1);
  for (const row of imports.data ?? []) importCounts.set(row.user_id, (importCounts.get(row.user_id) ?? 0) + 1);
  const controls = ids.length
    ? await supabase.from("admin_user_controls").select("user_id, is_suspended").in("user_id", ids)
    : { data: [], error: null };
  if (controls.error) return res.status(502).json({ error: "Unable to load account access status." });
  const suspended = new Set((controls.data ?? []).filter((row) => row.is_suspended).map((row) => row.user_id));

  const users = pageUsers.map((user) => {
    const profile = profileMap.get(user.id);
    return {
      id: user.id,
      email: user.email ?? "",
      firstName: profile?.first_name ?? "",
      lastName: profile?.last_name ?? "",
      status: suspended.has(user.id) ? "suspended" : "active",
      createdAt: user.created_at,
      lastSignInAt: user.last_sign_in_at ?? null,
      accountCount: accountCounts.get(user.id) ?? 0,
      statementImportCount: importCounts.get(user.id) ?? 0,
      role: user.app_metadata?.role === "admin" ? "admin" : "user",
    };
  });

  await writeAuditLog({ actorId: req.user?.id, action: "admin_user_directory_viewed", result: "success", request: req, metadata: { page, resultCount: users.length } });
  return res.json({ users, page, pageSize, hasMore: directoryPage.hasMore });
}

export async function listUserAudit(req: AuthRequest, res: Response) {
  const targetUserId = req.params.userId;
  if (!validUserId(targetUserId)) return res.status(400).json({ error: "A valid user ID is required." });
  const page = parsePage(req.query.page);
  const from = typeof req.query.from === "string" ? req.query.from : "";
  const to = typeof req.query.to === "string" ? req.query.to : "";
  const action = typeof req.query.action === "string" ? req.query.action.slice(0, 80) : "";
  const result = typeof req.query.result === "string" ? req.query.result : "";
  const actor = typeof req.query.actor === "string" ? req.query.actor : "";
  let query = supabase.from("admin_audit_logs").select("id, occurred_at, actor_id, target_user_id, action, result, request_id, metadata", { count: "exact" }).eq("target_user_id", targetUserId).order("occurred_at", { ascending: false });
  if (from && !Number.isNaN(Date.parse(from))) query = query.gte("occurred_at", new Date(from).toISOString());
  if (to && !Number.isNaN(Date.parse(to))) query = query.lte("occurred_at", new Date(to).toISOString());
  if (action) query = query.eq("action", action);
  if (["success", "failure", "denied"].includes(result)) query = query.eq("result", result);
  if (validUserId(actor)) query = query.eq("actor_id", actor);
  const { data, error, count } = await query.range((page - 1) * pageSize, page * pageSize - 1);
  if (error) return res.status(502).json({ error: "Unable to load the audit trail." });
  await writeAuditLog({ actorId: req.user?.id, targetUserId, action: "admin_user_audit_viewed", result: "success", request: req, metadata: { page, action: action || null } });
  return res.json({ events: data ?? [], page, pageSize, total: count ?? 0 });
}

export async function changeUserStatus(req: AuthRequest, res: Response) {
  const targetUserId = req.params.userId;
  const status = req.body?.status;
  const reason = safeReason(req.body?.reason);
  if (!validUserId(targetUserId) || !["active", "suspended"].includes(status) || reason.length < 8) {
    return res.status(400).json({ error: "Choose a valid account status and provide a reason of at least 8 characters." });
  }
  if (targetUserId === req.user?.id) return res.status(400).json({ error: "You cannot change your own account status." });

  const suspended = status === "suspended";
  const currentControl = await supabase.from("admin_user_controls").select("revoked_before").eq("user_id", targetUserId).maybeSingle();
  if (currentControl.error) return res.status(502).json({ error: "Unable to read account access status." });
  const { error: controlError } = await supabase.from("admin_user_controls").upsert({
    user_id: targetUserId,
    is_suspended: suspended,
    revoked_before: currentControl.data?.revoked_before ?? null,
    updated_at: new Date().toISOString(),
    updated_by: req.user?.id,
  }, { onConflict: "user_id" });
  if (controlError) return res.status(502).json({ error: "Unable to update account access." });
  const { error: authError } = await supabase.auth.admin.updateUserById(targetUserId, { ban_duration: suspended ? "876000h" : "none" });
  if (authError) {
    await writeAuditLog({ actorId: req.user?.id, targetUserId, action: suspended ? "admin_user_suspended" : "admin_user_reactivated", result: "failure", request: req, metadata: { reason } });
    return res.status(502).json({ error: "Unable to update sign-in access." });
  }
  if (suspended) disconnectUserSockets(targetUserId);
  await writeAuditLog({ actorId: req.user?.id, targetUserId, action: suspended ? "admin_user_suspended" : "admin_user_reactivated", result: "success", request: req, metadata: { reason } });
  return res.json({ status });
}

export async function revokeUserSessions(req: AuthRequest, res: Response) {
  const targetUserId = req.params.userId;
  const reason = safeReason(req.body?.reason);
  if (!validUserId(targetUserId) || reason.length < 8) return res.status(400).json({ error: "Provide a valid user ID and a reason of at least 8 characters." });
  const currentControl = await supabase.from("admin_user_controls").select("is_suspended").eq("user_id", targetUserId).maybeSingle();
  if (currentControl.error) return res.status(502).json({ error: "Unable to read account access status." });
  const revokedBefore = new Date().toISOString();
  const { error } = await supabase.from("admin_user_controls").upsert({ user_id: targetUserId, is_suspended: currentControl.data?.is_suspended ?? false, revoked_before: revokedBefore, updated_at: revokedBefore, updated_by: req.user?.id }, { onConflict: "user_id" });
  if (error) return res.status(502).json({ error: "Unable to revoke sessions." });
  disconnectUserSockets(targetUserId);
  await writeAuditLog({ actorId: req.user?.id, targetUserId, action: "admin_user_sessions_revoked", result: "success", request: req, metadata: { reason } });
  return res.json({ revokedBefore });
}

export async function sendPasswordReset(req: AuthRequest, res: Response) {
  const targetUserId = req.params.userId;
  const reason = safeReason(req.body?.reason);
  if (!validUserId(targetUserId) || reason.length < 8) return res.status(400).json({ error: "Provide a valid user ID and a reason of at least 8 characters." });
  const { data, error } = await supabase.auth.admin.getUserById(targetUserId);
  if (error || !data.user?.email) return res.status(404).json({ error: "User not found." });
  const redirectTo = process.env.PASSWORD_RESET_REDIRECT_URL;
  if (!redirectTo) return res.status(503).json({ error: "Password reset delivery is not configured." });
  const { error: resetError } = await supabaseAuth.auth.resetPasswordForEmail(data.user.email, { redirectTo });
  if (resetError) return res.status(502).json({ error: "Unable to send the password reset email." });
  await writeAuditLog({ actorId: req.user?.id, targetUserId, action: "admin_password_reset_requested", result: "success", request: req, metadata: { reason } });
  return res.json({ sent: true });
}

export async function listSupportNotes(req: AuthRequest, res: Response) {
  if (!validUserId(req.params.userId)) return res.status(400).json({ error: "A valid user ID is required." });
  const { data, error } = await supabase.from("admin_support_notes").select("id, user_id, author_id, body, created_at").eq("user_id", req.params.userId).order("created_at", { ascending: false }).limit(100);
  if (error) return res.status(502).json({ error: "Unable to load support notes." });
  await writeAuditLog({ actorId: req.user?.id, targetUserId: req.params.userId, action: "admin_support_notes_viewed", result: "success", request: req });
  return res.json({ notes: data ?? [] });
}

export async function addSupportNote(req: AuthRequest, res: Response) {
  const targetUserId = req.params.userId;
  const body = typeof req.body?.body === "string" ? req.body.body.trim() : "";
  if (!validUserId(targetUserId) || body.length < 1 || body.length > 2000) return res.status(400).json({ error: "A note of 1 to 2000 characters is required." });
  const { data, error } = await supabase.from("admin_support_notes").insert({ user_id: targetUserId, author_id: req.user?.id, body }).select("id, user_id, author_id, body, created_at").single();
  if (error) return res.status(502).json({ error: "Unable to save support note." });
  await writeAuditLog({ actorId: req.user?.id, targetUserId, action: "admin_support_note_added", result: "success", request: req });
  return res.status(201).json({ note: data });
}

export async function operationalStatus(req: AuthRequest, res: Response) {
  await writeAuditLog({ actorId: req.user?.id, action: "admin_service_status_viewed", result: "success", request: req });
  const { error } = await supabase.from("admin_audit_logs").select("id").limit(1);
  return res.json({ status: error ? "degraded" : "operational", database: error ? "unavailable" : "available", checkedAt: new Date().toISOString(), uptimeSeconds: Math.floor(process.uptime()) });
}
