import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = { children: ReactNode };
type State = { error: Error | null };

function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk|error loading dynamically imported module/i.test(
    msg,
  );
}

/**
 * Keeps the shell alive when a lazy route fails (common after PWA deploys
 * when an old shell requests a deleted chunk hash).
 */
export class RouteErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    if (isChunkLoadError(error)) {
      // One-shot reload to pick up the new service worker / asset hashes
      const key = "dms-chunk-reload";
      try {
        if (!sessionStorage.getItem(key)) {
          sessionStorage.setItem(key, "1");
          window.location.reload();
        }
      } catch {
        window.location.reload();
      }
    }
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="empty" style={{ padding: 24 }}>
        <p>This screen failed to load{isChunkLoadError(error) ? " (stale app cache)" : ""}.</p>
        <button
          className="btn"
          type="button"
          onClick={() => {
            try {
              sessionStorage.removeItem("dms-chunk-reload");
            } catch {
              /* ignore */
            }
            window.location.reload();
          }}
        >
          Reload app
        </button>
      </div>
    );
  }
}
