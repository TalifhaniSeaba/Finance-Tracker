"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import DashboardNavbar from "../components/DashboardNavbar";
import { getCurrentUser, updateProfile } from "../services/authServices";
import { supabase } from "../../../lib/supabase";

type ThemeChoice = "system" | "light" | "dark";
const SETTINGS_KEY = "finats:settings";

export default function SettingsPage() {
  const router = useRouter();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [theme, setTheme] = useState<ThemeChoice>("system");
  const [notifications, setNotifications] = useState(true);
  const [goalReminders, setGoalReminders] = useState(true);
  const [hideBalances, setHideBalances] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    getCurrentUser()
      .then(({ user }) => {
        setFirstName(user.first_name ?? "");
        setLastName(user.last_name ?? "");
        setEmail(user.email);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Unable to load account details."));

    const timeout = window.setTimeout(() => {
      try {
        const stored = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) ?? "{}") as {
          theme?: ThemeChoice; notifications?: boolean; goalReminders?: boolean; hideBalances?: boolean;
        };
        setTheme(stored.theme ?? "system");
        setNotifications(stored.notifications ?? true);
        setGoalReminders(stored.goalReminders ?? true);
        setHideBalances(stored.hideBalances ?? false);
        document.documentElement.dataset.theme = stored.theme ?? "system";
      } catch { /* use defaults */ }
    }, 0);
    return () => window.clearTimeout(timeout);
  }, []);

  const save = async () => {
    setSaving(true);
    setMessage("");
    setError("");
    try {
      await updateProfile({ first_name: firstName, last_name: lastName });
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ theme, notifications, goalReminders, hideBalances }));
      document.documentElement.dataset.theme = theme;
      setMessage("Settings saved.");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Unable to save settings.");
    } finally {
      setSaving(false);
    }
  };

  const resetPassword = async () => {
    if (!email) return;
    setError("");
    setMessage("");
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/login`,
    });
    setMessage(resetError ? "Unable to send the password reset email." : "Password reset email sent.");
  };

  const logout = async () => {
    await supabase.auth.signOut().catch(() => undefined);
    try { window.localStorage.removeItem("access_token"); } catch { /* storage blocked */ }
    router.replace("/login");
  };

  return (
    <div className="dashboard-shell">
      <DashboardNavbar />
      <main className="dashboard-main">
        <section className="settings-page">
          <header className="settings-header">
            <div><p className="dashboard-kicker">Account</p><h1>Settings</h1></div>
            <button className="button button--primary" type="button" disabled={saving} onClick={save}>{saving ? "Saving..." : "Save changes"}</button>
          </header>

          {message && <p className="settings-notice settings-notice--success" role="status">{message}</p>}
          {error && <p className="settings-notice settings-notice--error" role="alert">{error}</p>}

          <div className="settings-layout">
            <aside className="settings-nav" aria-label="Settings sections">
              <a href="#profile">Profile</a><a href="#appearance">Appearance</a>
              <a href="#notifications">Notifications</a><a href="#privacy">Privacy</a><a href="#security">Security</a>
            </aside>

            <div className="settings-content">
              <section id="profile" className="settings-card">
                <h2>Profile</h2>
                <p>Information associated with your FINATS account.</p>
                <div className="settings-grid">
                  <label>First name<input value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="given-name" /></label>
                  <label>Last name<input value={lastName} onChange={(e) => setLastName(e.target.value)} autoComplete="family-name" /></label>
                  <label>Email<input value={email} readOnly autoComplete="email" /></label>
                </div>
              </section>

              <section id="appearance" className="settings-card">
                <h2>Appearance</h2><p>Choose how FINATS looks on this device.</p>
                <div className="settings-options" role="radiogroup" aria-label="Theme">
                  {(["system", "light", "dark"] as ThemeChoice[]).map((choice) => (
                    <button key={choice} type="button" role="radio" aria-checked={theme === choice} className={theme === choice ? "is-selected" : ""}
                      onClick={() => { setTheme(choice); document.documentElement.dataset.theme = choice; }}>
                      {choice[0].toUpperCase() + choice.slice(1)}
                    </button>
                  ))}
                </div>
              </section>

              <section id="notifications" className="settings-card">
                <h2>Notifications</h2><p>Control optional reminders and account updates.</p>
                <label className="settings-toggle"><span><b>Account notifications</b><small>Budget, import, and security updates</small></span>
                  <input type="checkbox" checked={notifications} onChange={(e) => setNotifications(e.target.checked)} /></label>
                <label className="settings-toggle"><span><b>Savings reminders</b><small>Goal milestones and contribution reminders</small></span>
                  <input type="checkbox" checked={goalReminders} onChange={(e) => setGoalReminders(e.target.checked)} /></label>
              </section>

              <section id="privacy" className="settings-card">
                <h2>Privacy</h2><p>Manage how account information appears on this device.</p>
                <label className="settings-toggle"><span><b>Hide balances by default</b><small>Mask monetary figures until you choose to reveal them</small></span>
                  <input type="checkbox" checked={hideBalances} onChange={(e) => setHideBalances(e.target.checked)} /></label>
              </section>

              <section id="security" className="settings-card">
                <h2>Security</h2><p>Keep your account and current session secure.</p>
                <div className="settings-actions">
                  <button className="button" type="button" onClick={resetPassword}>Send password reset email</button>
                  <button className="button button--danger" type="button" onClick={logout}>Log out</button>
                </div>
              </section>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
