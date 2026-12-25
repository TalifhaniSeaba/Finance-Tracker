"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "../../../lib/supabase";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) setError("This reset link is invalid or expired. Request a new one and try again.");
      setReady(true);
    });
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    if (password.length < 8) return setError("Choose a password with at least 8 characters.");
    if (password !== confirm) return setError("The passwords do not match.");
    setSaving(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (updateError) return setError("Unable to update the password. Request a new reset link and try again.");
    await supabase.auth.signOut().catch(() => undefined);
    window.localStorage.removeItem("access_token");
    setMessage("Your password has been updated. Sign in with your new password.");
    window.setTimeout(() => router.replace("/login"), 1200);
  };

  return <main className="auth-layout"><aside className="auth-aside"><Link className="brand" href="/"><span className="brand-mark" aria-hidden="true"><span /><span /><span /></span><span>FINATS</span></Link><div className="auth-aside__content"><p className="eyebrow"><span className="eyebrow__dot" /> Account security</p><h2>Choose a new<br /><em>password.</em></h2><p>Use a password you do not use on other sites.</p></div></aside><section className="auth-page"><div className="auth-heading"><p className="auth-kicker">Password recovery</p><h1>Set a new password</h1><p>The reset link is valid for a limited time.</p></div>{!ready ? <p>Checking reset link…</p> : <form className="auth-form" onSubmit={(event) => void submit(event)}><div className="auth-field"><label htmlFor="reset-password">New password</label><input id="reset-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required /></div><div className="auth-field"><label htmlFor="reset-confirm">Confirm new password</label><input id="reset-confirm" type="password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} minLength={8} required /></div>{error && <p className="auth-error" role="alert">{error}</p>}{message && <p className="auth-success" role="status">{message}</p>}<button type="submit" disabled={saving || !ready}>{saving ? "Updating…" : "Update password"}</button></form>}<Link className="auth-back" href="/login">Back to sign in</Link></section></main>;
}
