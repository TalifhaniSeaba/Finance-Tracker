"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";

import { login } from "../services/authServices";
import { validateLogin } from "../utils/validators";
import { supabase } from "../../../lib/supabase";

export default function LoginPage() {

    const router = useRouter();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");

    const [errors, setErrors] = useState({
        email: "",
        password: "",
    });

    const [serverError, setServerError] = useState("");

    const [loading, setLoading] = useState(false);
    const [mfaFactorId, setMfaFactorId] = useState("");
    const [mfaQrCode, setMfaQrCode] = useState("");
    const [mfaSecret, setMfaSecret] = useState("");
    const [mfaCode, setMfaCode] = useState("");
    const [mfaMode, setMfaMode] = useState<"verify" | "enroll" | null>(null);

    async function handleSubmit(
        e: FormEvent<HTMLFormElement>
    ) {
        e.preventDefault();

        setServerError("");

        const validation = validateLogin(
            email,
            password
        );

        setErrors({
            email: validation.email || "",
            password: validation.password || "",
        });

        if (
            validation.email ||
            validation.password
        ) {
            return;
        }

        try {

            setLoading(true);

            const data = await login({
                email,
                password,
            });

            if (data.session?.access_token) {

                if (data.user?.role === "admin") {
                    const { error: sessionError } = await supabase.auth.setSession({
                        access_token: data.session.access_token,
                        refresh_token: data.session.refresh_token,
                    });
                    if (sessionError) throw sessionError;
                    const { data: factorData, error: factorError } = await supabase.auth.mfa.listFactors();
                    if (factorError) throw factorError;
                    const factor = factorData.totp.find((item) => item.status === "verified") ?? factorData.totp[0];
                    if (factor) {
                        setMfaFactorId(factor.id);
                        setMfaMode("verify");
                        setServerError("");
                        return;
                    }
                    const { data: enrollment, error: enrollmentError } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "FINATS administrator" });
                    if (enrollmentError) throw enrollmentError;
                    setMfaFactorId(enrollment.id);
                    setMfaQrCode(enrollment.totp.qr_code);
                    setMfaSecret(enrollment.totp.secret);
                    setMfaMode("enroll");
                    setServerError("");
                    return;
                }

                localStorage.setItem(
                    "access_token",
                    data.session.access_token
                );

                router.push("/dashboard");
            }

        } catch (error: unknown) {

            const message =
                error instanceof Error
                    ? error.message
                    : "An unknown error occurred";

            setServerError(message);

        } finally {

            setLoading(false);

        }
    }

    async function verifyAdminMfa() {
        setServerError("");
        setLoading(true);
        try {
            const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: mfaFactorId, code: mfaCode.trim() });
            if (error) throw error;
            const { data } = await supabase.auth.getSession();
            if (!data.session?.access_token) throw new Error("Administrator session could not be confirmed.");
            localStorage.setItem("access_token", data.session.access_token);
            router.push("/admin");
        } catch {
            setServerError("The verification code was not accepted. Check your authenticator and try again.");
        } finally {
            setLoading(false);
        }
    }

    return (
        <main className="auth-layout">
            <aside className="auth-aside">
                <Link className="brand" href="/">
                    <span className="brand-mark" aria-hidden="true"><span /><span /><span /></span>
                    <span>FINATS</span>
                </Link>
                <div className="auth-aside__content">
                    <p className="eyebrow"><span className="eyebrow__dot" /> Your money, in focus</p>
                    <h2>Good to see you<br /><em>again.</em></h2>
                    <p>Pick up where you left off and keep making confident decisions with a clearer view of your money.</p>
                </div>
                <p className="auth-aside__footer">Track today. Plan tomorrow.</p>
            </aside>

            <section className="auth-page">
                <Link className="auth-mobile-brand brand" href="/">
                    <span className="brand-mark" aria-hidden="true"><span /><span /><span /></span>
                    <span>FINATS</span>
                </Link>
                <div className="auth-heading">
                    <p className="auth-kicker">Welcome back</p>
                    <h1>Log in to your account</h1>
                    <p>Enter your details to access your financial overview.</p>
                </div>

                {mfaMode ? <section className="admin-login-mfa" aria-live="polite">
                    <h2>{mfaMode === "enroll" ? "Set up administrator MFA" : "Verify administrator sign in"}</h2>
                    <p>{mfaMode === "enroll" ? "Scan this QR code with an authenticator app, then enter its six digit code." : "Enter the current six digit code from your authenticator app."}</p>
                    {mfaQrCode && <Image className="admin-login-mfa__qr" src={mfaQrCode} alt="Authenticator setup QR code" width={192} height={192} unoptimized />}
                    {mfaSecret && <p className="admin-login-mfa__secret">Manual setup key: <code>{mfaSecret}</code></p>}
                    <label className="auth-field" htmlFor="admin-mfa-code">Authenticator code</label>
                    <input id="admin-mfa-code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={mfaCode} onChange={(event) => setMfaCode(event.target.value.replace(/\D/g, ""))} />
                    {serverError && <p className="auth-error" role="alert">{serverError}</p>}
                    <button type="button" disabled={loading || mfaCode.length < 6} onClick={() => void verifyAdminMfa()}>{loading ? "Verifying…" : "Verify and continue"}</button>
                </section> : <form className="auth-form" onSubmit={handleSubmit}>

                <div className="auth-field">
                    <label htmlFor="login-email">Email</label>

                    <input
                        id="login-email"
                        type="email"
                        value={email}
                        onChange={(e) =>
                            setEmail(e.target.value)
                        }
                    />

                    {errors.email && (
                        <p>{errors.email}</p>
                    )}

                </div>

                <div className="auth-field">

                    <label htmlFor="login-password">Password</label>

                    <input
                        id="login-password"
                        type="password"
                        value={password}
                        onChange={(e) =>
                            setPassword(e.target.value)
                        }
                    />

                    {errors.password && (
                        <p>{errors.password}</p>
                    )}

                </div>

                {serverError && <p className="auth-error">{serverError}</p>}

                <button
                    type="submit"
                    disabled={loading}
                >

                    {loading
                        ? "Logging in..."
                        : "Login"}

                </button>

                </form>
                }

                <p className="auth-switch">
                    Don&apos;t have an account? <Link href="/signup">Create one</Link>
                </p>
                <Link className="auth-back" href="/">← Back to home</Link>
            </section>
        </main>
    );
}
