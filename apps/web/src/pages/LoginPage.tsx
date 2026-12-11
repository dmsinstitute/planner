import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";

type Props = {
  onLogin: () => Promise<void>;
  onGoogleLogin?: () => void;
  onEmailAuth?: (
    email: string,
    password: string,
    mode: "signin" | "register",
  ) => Promise<void>;
  googleError?: string | null;
  emailError?: string | null;
  /** When true, omit the outer centered shell (embedded on public home). */
  embedded?: boolean;
};

export default function LoginPage({
  onLogin,
  onGoogleLogin,
  onEmailAuth,
  googleError,
  emailError,
  embedded = false,
}: Props) {
  const [googleConfigured, setGoogleConfigured] = useState<boolean | null>(
    null,
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/auth/google/status")
      .then((r) => r.json())
      .then((body: { configured?: boolean }) => {
        if (!cancelled) setGoogleConfigured(Boolean(body.configured));
      })
      .catch(() => {
        if (!cancelled) setGoogleConfigured(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function submitEmail(mode: "signin" | "register") {
    if (!onEmailAuth) return;
    setBusy(true);
    try {
      await onEmailAuth(email, password, mode);
    } finally {
      setBusy(false);
    }
  }

  const card = (
    <div className="login-card">
      <h1>Sign in</h1>
      {onGoogleLogin && (
        <button
          className="btn"
          type="button"
          onClick={onGoogleLogin}
          style={{ marginBottom: "0.75rem" }}
          disabled={googleConfigured === false}
        >
          Continue with Google
        </button>
      )}
      {onEmailAuth && (
        <form
          className="login-email"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void submitEmail("signin");
          }}
        >
          <input
            className="input"
            type="email"
            autoComplete="email"
            placeholder="Email"
            aria-label="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <input
            className="input"
            type="password"
            autoComplete="current-password"
            placeholder="Password (8+ characters)"
            aria-label="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={8}
            required
          />
          <div className="login-email-actions">
            <button
              className="btn"
              type="submit"
              disabled={busy || !email.trim() || password.length < 8}
            >
              {busy ? "Working…" : "Sign in"}
            </button>
            <button
              className="btn secondary"
              type="button"
              disabled={busy || !email.trim() || password.length < 8}
              onClick={() => void submitEmail("register")}
            >
              Create account
            </button>
          </div>
        </form>
      )}
      <button className="btn ghost" type="button" onClick={() => void onLogin()}>
        Back to Planner
      </button>
      {(googleError || emailError) && (
        <p className="hint" style={{ color: "var(--danger, #c44)" }}>
          {emailError ?? (googleError ? `Google sign-in failed: ${googleError}` : null)}
        </p>
      )}
      {googleConfigured === false && (
        <p className="hint">
          Google OAuth is not configured on this server. Use email, or set{" "}
          <code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code>, and{" "}
          <code>GOOGLE_REDIRECT_URI</code> in <code>apps/api/.env</code>.
        </p>
      )}
      <p className="login-legal">
        <Link to="/privacy/">Privacy</Link>
        <span aria-hidden="true"> · </span>
        <Link to="/terms/">Terms</Link>
      </p>
    </div>
  );

  if (embedded) return card;

  return <div className="login-page">{card}</div>;
}
