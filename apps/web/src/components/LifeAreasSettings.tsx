import { useState } from "react";
import {
  useCreateContextMutation,
  useContextsQuery,
  useRemoveContextMutation,
  useUpdateContextMutation,
} from "../hooks/useContexts";

export default function LifeAreasSettings() {
  const contextsQuery = useContextsQuery();
  const createContext = useCreateContextMutation();
  const updateContext = useUpdateContextMutation();
  const removeContext = useRemoveContextMutation();
  const [jobName, setJobName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const rows = contextsQuery.data ?? [];

  async function addJob() {
    if (!jobName.trim()) return;
    setError(null);
    try {
      await createContext.mutateAsync({
        name: jobName.trim(),
        kind: "job",
      });
      setJobName("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add job");
    }
  }

  return (
    <section id="life-areas" className="settings-section settings-section-spaced">
      <h2 className="settings-heading">Life areas</h2>
      <p className="settings-desc">
        Separate Personal, Franklin (engineering), and Jobs. Goals stay
        outcomes; areas are where work lives. Franklin is built-in — machine
        projects sync gate tasks from a local Franklin host.
      </p>

      <div className="entity-list life-areas-list">
        {rows.map((c) => (
          <div key={c.id} className="entity-row life-area-row">
            <div>
              <div className="entity-title">
                {c.color ? (
                  <span
                    className="life-area-swatch"
                    style={{ background: c.color }}
                    aria-hidden
                  />
                ) : null}
                {c.name}
              </div>
              <div className="entity-meta">
                {c.kind === "personal"
                  ? "Personal (built-in)"
                  : c.kind === "franklin"
                    ? "Franklin engineering (built-in)"
                    : c.kind === "job"
                      ? "Job"
                      : "Custom"}
              </div>
            </div>
            <div className="row-actions">
              <button
                className="btn ghost"
                type="button"
                onClick={async () => {
                  const next = window.prompt("Rename area", c.name);
                  if (!next?.trim() || next.trim() === c.name) return;
                  try {
                    await updateContext.mutateAsync({
                      id: c.id,
                      body: { name: next.trim() },
                    });
                  } catch (e) {
                    setError(e instanceof Error ? e.message : "Rename failed");
                  }
                }}
              >
                Rename
              </button>
              {c.kind !== "personal" && c.kind !== "franklin" && (
                <button
                  className="btn ghost"
                  type="button"
                  onClick={async () => {
                    if (
                      !window.confirm(
                        `Archive “${c.name}”? Linked projects and goals will be unassigned.`,
                      )
                    ) {
                      return;
                    }
                    try {
                      await removeContext.mutateAsync(c.id);
                    } catch (e) {
                      setError(
                        e instanceof Error ? e.message : "Archive failed",
                      );
                    }
                  }}
                >
                  Archive
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="settings-field" style={{ marginTop: 16 }}>
        <label htmlFor="new-job-area">Add a job</label>
        <div className="settings-field-row">
          <input
            id="new-job-area"
            className="input"
            placeholder="e.g. Acme"
            value={jobName}
            onChange={(e) => setJobName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void addJob();
              }
            }}
          />
          <button
            className="btn"
            type="button"
            disabled={createContext.isPending || !jobName.trim()}
            onClick={() => void addJob()}
          >
            {createContext.isPending ? "Adding…" : "Add job"}
          </button>
        </div>
        <p className="settings-field-hint">
          Personal is seeded automatically. You can rename it but not archive
          it.
        </p>
        {error && <p className="settings-field-error">{error}</p>}
      </div>
    </section>
  );
}
