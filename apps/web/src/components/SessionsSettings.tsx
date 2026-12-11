/** Settings → Account: signed-in sessions and personal API tokens (MCP / scripts). */
import { type FormEvent, useEffect, useState } from "react";
import { api, isLocalMode } from "../api/client";

type Row = Awaited<ReturnType<typeof api.authTokens.list>>[number];

export default function SessionsSettings({
  heading,
}: {
  heading: React.ReactNode;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<{ name: string; token: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    try {
      setRows(await api.authTokens.list());
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load sessions");
    }
  }

  useEffect(() => {
    if (!isLocalMode()) void load();
  }, []);

  if (isLocalMode()) return null;

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setErr(null);
    try {
      const t = await api.authTokens.create(name.trim());
      setFresh({ name: t.name, token: t.token });
      setName("");
      await load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Could not create token");
    }
  }

  async function revoke(r: Row) {
    const what = r.kind === "api" ? `API token “${r.name}”` : "this session";
    if (!confirm(`Revoke ${what}?`)) return;
    await api.authTokens.revoke(r.id);
    await load();
  }

  const sessions = (rows ?? []).filter((r) => r.kind === "web");
  const tokens = (rows ?? []).filter((r) => r.kind === "api");

  return (
    <section className="settings-section settings-section-spaced">
      {heading}
      <p className="settings-desc">
        Devices signed in to your account, and API tokens for MCP servers or scripts.
        Tokens act as you — treat them like passwords.
      </p>
      {err && <p className="settings-field-error">{err}</p>}

      <h3 className="settings-subheading">Signed-in sessions</h3>
      {rows === null ? (
        <p className="settings-field-hint">Loading…</p>
      ) : (
        <ul className="sessions-list">
          {sessions.map((r) => (
            <li key={r.id}>
              <span>
                {r.current ? <strong>This device</strong> : (r.userAgent ?? "Unknown device").slice(0, 80)}
                <span className="settings-field-hint">
                  {" "}
                  · last active {new Date(r.lastUsedAt).toLocaleString()}
                </span>
              </span>
              {!r.current && (
                <button type="button" className="btn ghost" onClick={() => void revoke(r)}>
                  Sign out
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {sessions.length > 1 && (
        <button
          type="button"
          className="btn secondary"
          onClick={async () => {
            if (!confirm("Sign out every other device?")) return;
            await api.authTokens.revokeOtherSessions();
            await load();
          }}
        >
          Sign out all other devices
        </button>
      )}

      <h3 className="settings-subheading">API tokens</h3>
      {fresh && (
        <div className="token-reveal">
          <p>
            New token for <strong>{fresh.name}</strong>. Copy it now — it won’t be shown again.
          </p>
          <code>{fresh.token}</code>
          <div className="settings-field-row" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn secondary"
              onClick={() => void navigator.clipboard?.writeText(fresh.token)}
            >
              Copy
            </button>
            <button type="button" className="btn ghost" onClick={() => setFresh(null)}>
              Done
            </button>
          </div>
          <p className="settings-field-hint">
            MCP: set <code>DMS_API_TOKEN</code> to this value and <code>DMS_API_URL</code> to this site.
          </p>
        </div>
      )}
      <ul className="sessions-list">
        {tokens.map((r) => (
          <li key={r.id}>
            <span>
              <strong>{r.name}</strong>
              <span className="settings-field-hint">
                {" "}
                · created {new Date(r.createdAt).toLocaleDateString()} · last used{" "}
                {new Date(r.lastUsedAt).toLocaleString()}
              </span>
            </span>
            <button type="button" className="btn ghost" onClick={() => void revoke(r)}>
              Revoke
            </button>
          </li>
        ))}
        {rows !== null && tokens.length === 0 && <li className="settings-field-hint">No API tokens.</li>}
      </ul>
      <form className="settings-field-row" style={{ gap: 8 }} onSubmit={(e) => void create(e)}>
        <input
          className="input"
          placeholder="Token name, e.g. Cursor MCP"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="btn" type="submit" disabled={!name.trim()}>
          Create token
        </button>
      </form>
    </section>
  );
}
