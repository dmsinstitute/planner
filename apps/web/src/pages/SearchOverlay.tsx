import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { matchHelpSearch, matchSettingsSearch, type SearchResult } from "@dms/shared";
import { api } from "../api/client";

type Props = {
  open: boolean;
  onClose: () => void;
};

export default function SearchOverlay({ open, onClose }: Props) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setQ("");
    setResults([]);
    setError(null);
    const t = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const needle = q.trim();
    if (!needle) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const handle = window.setTimeout(() => {
      const helpHits = matchHelpSearch(needle);
      const settingsHits = matchSettingsSearch(needle);
      setResults([...helpHits, ...settingsHits]);
      setError(null);
      setLoading(true);
      void api.search
        .query(needle)
        .then((rows) => {
          if (cancelled) return;
          setError(null);
          const rest = rows.filter(
            (r) => r.type !== "setting" && r.type !== "help",
          );
          setResults([...helpHits, ...settingsHits, ...rest].slice(0, 50));
        })
        .catch((err) => {
          if (cancelled) return;
          const local = [...helpHits, ...settingsHits];
          setResults(local);
          setError(
            local.length > 0
              ? null
              : err instanceof Error
                ? err.message
                : "Search failed",
          );
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [q, open]);

  if (!open) return null;

  function go(href: string) {
    onClose();
    navigate(href);
  }

  return (
    <div
      className="modal-backdrop search-backdrop"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="modal search-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Search"
      >
        <input
          ref={inputRef}
          className="input search-modal-input"
          placeholder="Search projects, tasks, notes, settings, help…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              onClose();
            }
            if (e.key === "Enter" && results[0]) {
              e.preventDefault();
              go(results[0].href);
            }
          }}
        />
        <div className="search-results">
          {loading && results.length === 0 && (
            <div className="entity-meta">Searching…</div>
          )}
          {error && <p className="settings-field-error">{error}</p>}
          {!loading && q.trim() && results.length === 0 && (
            <div className="empty">No matches.</div>
          )}
          {results.map((r) => (
            <button
              key={`${r.type}-${r.id}`}
              type="button"
              className="search-result"
              onClick={() => go(r.href)}
            >
              <span className="search-type">{r.type.replace("_", " ")}</span>
              <span className="search-title">{r.title}</span>
              {r.subtitle ? (
                <span className="search-sub">{r.subtitle}</span>
              ) : null}
            </button>
          ))}
        </div>
        <p className="search-hint">
          <kbd>/</kbd> search · <kbd>Esc</kbd> close · Enter opens first result
        </p>
      </div>
    </div>
  );
}
