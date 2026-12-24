"use client";

import { useCallback, useEffect, useState } from "react";
import DashboardNavbar from "../components/DashboardNavbar";
import { apiFetch } from "../lib/api";

type AdminUser = {
  id: string; email: string; firstName: string; lastName: string; status: "active" | "suspended";
  createdAt: string; lastSignInAt: string | null; accountCount: number; statementImportCount: number; role: "admin" | "user";
};
type AuditEvent = { id: string; occurred_at: string; actor_id: string | null; action: string; result: string; metadata: Record<string, unknown> };
type SupportNote = { id: string; author_id: string; body: string; created_at: string };

const dateLabel = (value?: string | null) => value ? new Date(value).toLocaleString() : "Never";

export default function AdminPage() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [selected, setSelected] = useState<AdminUser | null>(null);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotal, setAuditTotal] = useState(0);
  const [notes, setNotes] = useState<SupportNote[]>([]);
  const [query, setQuery] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [resultFilter, setResultFilter] = useState("");
  const [fromFilter, setFromFilter] = useState("");
  const [toFilter, setToFilter] = useState("");
  const [actorFilter, setActorFilter] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [status, setStatus] = useState("Checking service status…");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const loadUsers = useCallback(async (search = query, requestedPage = page) => {
    const result = await apiFetch<{ users: AdminUser[]; hasMore: boolean }>(`/api/admin/users?search=${encodeURIComponent(search)}&page=${requestedPage}`);
    setUsers(result.users);
    setHasMore(result.hasMore);
  }, [page, query]);

  const loadDetails = useCallback(async (user: AdminUser, action = actionFilter, result = resultFilter, from = fromFilter, to = toFilter, actor = actorFilter, requestedPage = auditPage) => {
    const params = new URLSearchParams();
    if (action) params.set("action", action);
    if (result) params.set("result", result);
    if (from) params.set("from", new Date(`${from}T00:00:00`).toISOString());
    if (to) params.set("to", new Date(`${to}T23:59:59`).toISOString());
    if (actor) params.set("actor", actor.trim());
    params.set("page", String(requestedPage));
    const [audit, support] = await Promise.all([
      apiFetch<{ events: AuditEvent[]; total: number; pageSize: number }>(`/api/admin/users/${user.id}/audit?${params.toString()}`),
      apiFetch<{ notes: SupportNote[] }>(`/api/admin/users/${user.id}/notes`),
    ]);
    setEvents(audit.events);
    setAuditTotal(audit.total);
    setNotes(support.notes);
  }, [actionFilter, resultFilter, fromFilter, toFilter, actorFilter, auditPage]);

  useEffect(() => {
    Promise.all([
      apiFetch<{ users: AdminUser[]; hasMore: boolean }>("/api/admin/users").then((result) => { setUsers(result.users); setHasMore(result.hasMore); }),
      apiFetch<{ status: string; database: string; uptimeSeconds: number }>("/api/admin/status").then((health) => setStatus(`${health.status === "operational" ? "Operational" : "Degraded"} · database ${health.database} · uptime ${Math.floor(health.uptimeSeconds / 60)} min`)),
    ]).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Unable to load the admin console."));
  }, []);

  const chooseUser = async (user: AdminUser) => {
    setSelected(user);
    setAuditPage(1);
    setError("");
    try { await loadDetails(user, actionFilter, resultFilter, fromFilter, toFilter, actorFilter, 1); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load user activity."); }
  };

  const runAction = async (kind: "status" | "sessions" | "reset") => {
    if (!selected) return;
    const reason = window.prompt("Enter a support reason (at least 8 characters):")?.trim();
    if (!reason || reason.length < 8) return;
    setBusy(true);
    setError("");
    try {
      if (kind === "status") {
        const nextStatus: AdminUser["status"] = selected.status === "active" ? "suspended" : "active";
        await apiFetch(`/api/admin/users/${selected.id}/status`, { method: "PATCH", body: JSON.stringify({ status: nextStatus, reason }) });
        const updated = { ...selected, status: nextStatus };
        setSelected(updated);
        await loadUsers(query, page);
        await loadDetails(updated);
      } else {
        const path = kind === "sessions" ? "revoke-sessions" : "password-reset";
        await apiFetch(`/api/admin/users/${selected.id}/${path}`, { method: "POST", body: JSON.stringify({ reason }) });
        await loadDetails(selected);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The action could not be completed.");
    } finally {
      setBusy(false);
    }
  };

  const saveNote = async () => {
    if (!selected || !noteBody.trim()) return;
    setBusy(true);
    try {
      await apiFetch(`/api/admin/users/${selected.id}/notes`, { method: "POST", body: JSON.stringify({ body: noteBody.trim() }) });
      setNoteBody("");
      await loadDetails(selected);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save note.");
    } finally {
      setBusy(false);
    }
  };

  const searchUsers = async (value: string) => {
    setQuery(value);
    setPage(1);
    try { await loadUsers(value, 1); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to search users."); }
  };

  const changePage = async (next: number) => {
    setPage(next);
    try { await loadUsers(query, next); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load this page."); }
  };

  return <div className="dashboard-shell"><DashboardNavbar /><div className="dashboard-main"><main className="dashboard-content"><div className="admin-page">
      <header className="admin-heading">
        <div><p className="dashboard-kicker">Access restricted · MFA required</p><h1>Admin console</h1><p>Account access, audit activity, and support notes. Financial records are not shown.</p></div>
        <div className="admin-health"><span className="admin-health__dot" />{status}</div>
      </header>
      {error && <div className="admin-error" role="alert">{error}</div>}
      <div className="admin-layout">
        <section className="admin-card admin-directory">
          <div className="admin-section-heading"><div><h2>Users</h2><p>{users.length} accounts on this page</p></div></div>
          <label className="admin-search"><span>Search email, name, or ID</span><div className="admin-search-row"><input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void searchUsers(searchInput); }} placeholder="Search users" /><button type="button" className="admin-button admin-button--quiet" onClick={() => void searchUsers(searchInput)}>Search</button></div></label>
          <div className="admin-user-list">
            {users.map((user) => <button type="button" className={`admin-user-row ${selected?.id === user.id ? "is-selected" : ""}`} key={user.id} onClick={() => void chooseUser(user)}>
              <span className="admin-user-avatar">{(user.firstName || user.email || "U").slice(0, 1).toUpperCase()}</span>
              <span className="admin-user-summary"><b>{[user.firstName, user.lastName].filter(Boolean).join(" ") || user.email || "Unnamed user"}</b><small>{user.email}</small></span>
              <span className={`admin-status admin-status--${user.status}`}>{user.status}</span>
            </button>)}
            {!users.length && <p className="admin-empty">No users match this search.</p>}
          </div>
          <div className="admin-pagination"><button type="button" className="admin-button admin-button--quiet" disabled={page <= 1} onClick={() => void changePage(page - 1)}>Previous</button><span>Page {page}</span><button type="button" className="admin-button admin-button--quiet" disabled={!hasMore} onClick={() => void changePage(page + 1)}>Next</button></div>
        </section>

        <section className="admin-card admin-details">
          {!selected ? <div className="admin-empty-state"><span>◎</span><h2>Select a user</h2><p>Choose an account to inspect its access status and audit trail.</p></div> : <>
            <div className="admin-section-heading admin-selected-heading"><div><p className="dashboard-kicker">{selected.role === "admin" ? "Administrator" : "User account"}</p><h2>{[selected.firstName, selected.lastName].filter(Boolean).join(" ") || selected.email}</h2><p>{selected.email}</p></div><span className={`admin-status admin-status--${selected.status}`}>{selected.status}</span></div>
            <div className="admin-user-facts">
              <div><small>User ID</small><span>{selected.id}</span></div><div><small>Joined</small><span>{dateLabel(selected.createdAt)}</span></div><div><small>Last sign in</small><span>{dateLabel(selected.lastSignInAt)}</span></div><div><small>Accounts</small><span>{selected.accountCount}</span></div><div><small>Statement imports</small><span>{selected.statementImportCount}</span></div>
            </div>
            <div className="admin-actions">
              <button type="button" className="admin-button admin-button--quiet" disabled={busy} onClick={() => void runAction("sessions")}>Revoke sessions</button>
              <button type="button" className="admin-button admin-button--quiet" disabled={busy} onClick={() => void runAction("reset")}>Send password reset</button>
              <button type="button" className={`admin-button ${selected.status === "active" ? "admin-button--danger" : "admin-button--primary"}`} disabled={busy} onClick={() => void runAction("status")}>{selected.status === "active" ? "Suspend account" : "Reactivate account"}</button>
            </div>
            <section className="admin-subsection">
              <div className="admin-section-heading"><div><h3>Audit trail</h3><p>Recent security and account events · newest first</p></div></div>
              <div className="admin-filters admin-filters--audit"><label><span>Action</span><input value={actionFilter} onChange={(event) => setActionFilter(event.target.value)} placeholder="Exact action" /></label><label><span>Result</span><select value={resultFilter} onChange={(event) => setResultFilter(event.target.value)}><option value="">All results</option><option value="success">Success</option><option value="failure">Failure</option><option value="denied">Denied</option></select></label><label><span>From</span><input type="date" value={fromFilter} onChange={(event) => setFromFilter(event.target.value)} /></label><label><span>To</span><input type="date" value={toFilter} onChange={(event) => setToFilter(event.target.value)} /></label><label><span>Actor user ID</span><input value={actorFilter} onChange={(event) => setActorFilter(event.target.value)} placeholder="Optional" /></label><button type="button" className="admin-button admin-button--quiet" onClick={() => { setAuditPage(1); void loadDetails(selected, actionFilter, resultFilter, fromFilter, toFilter, actorFilter, 1); }}>Apply</button></div>
              <div className="admin-audit-list">{events.map((event) => <article className="admin-audit-event" key={event.id}><span className={`admin-audit-result admin-audit-result--${event.result}`} /><div><b>{event.action.replaceAll("_", " ")}</b><small>{dateLabel(event.occurred_at)} · {event.result} · actor {event.actor_id ?? "system"}</small></div></article>)}{!events.length && <p className="admin-empty">No matching events.</p>}</div>
              <div className="admin-pagination"><button type="button" className="admin-button admin-button--quiet" disabled={auditPage <= 1} onClick={() => { const next = auditPage - 1; setAuditPage(next); void loadDetails(selected, actionFilter, resultFilter, fromFilter, toFilter, actorFilter, next); }}>Previous</button><span>{auditTotal} events · page {auditPage}</span><button type="button" className="admin-button admin-button--quiet" disabled={auditPage * 50 >= auditTotal} onClick={() => { const next = auditPage + 1; setAuditPage(next); void loadDetails(selected, actionFilter, resultFilter, fromFilter, toFilter, actorFilter, next); }}>Next</button></div>
            </section>
            <section className="admin-subsection">
              <div className="admin-section-heading"><div><h3>Internal support notes</h3><p>Visible to administrators only. Notes are append-only.</p></div></div>
              <div className="admin-note-compose"><textarea aria-label="Support note" maxLength={2000} value={noteBody} onChange={(event) => setNoteBody(event.target.value)} placeholder="Add a concise support note" /><button type="button" className="admin-button admin-button--primary" disabled={busy || !noteBody.trim()} onClick={() => void saveNote()}>Add note</button></div>
              <div className="admin-notes">{notes.map((note) => <article className="admin-note" key={note.id}><p>{note.body}</p><small>{dateLabel(note.created_at)} · {note.author_id}</small></article>)}{!notes.length && <p className="admin-empty">No support notes.</p>}</div>
            </section>
          </>}
        </section>
      </div>
    </div></main></div></div>;
}
