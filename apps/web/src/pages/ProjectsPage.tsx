import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { ProjectStatus } from "@dms/shared";
import type { ProjectWithProgress } from "../api/client";
import AreaSwitcher from "../components/AreaSwitcher";
import { useActiveContext } from "../hooks/useContexts";
import {
  useCreateProjectMutation,
  useProjectsQuery,
} from "../hooks/useProjects";

export default function ProjectsPage() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [franklinDesignId, setFranklinDesignId] = useState("");
  const [franklinEndpoint, setFranklinEndpoint] = useState(
    "http://localhost:8788",
  );
  const { contextIdParam, contexts: areas } = useActiveContext();
  const [createContextId, setCreateContextId] = useState<string>("");
  const projectsQuery = useProjectsQuery(
    contextIdParam ? { contextId: contextIdParam } : undefined,
  );
  const createProject = useCreateProjectMutation();

  const projects = (projectsQuery.data ?? []) as ProjectWithProgress[];
  const error =
    projectsQuery.error instanceof Error
      ? projectsQuery.error.message
      : createProject.error instanceof Error
        ? createProject.error.message
        : null;

  const selectedCreateAreaId =
    createContextId || contextIdParam || areas[0]?.id || "";
  const creatingInFranklin =
    areas.find((a) => a.id === selectedCreateAreaId)?.kind === "franklin";

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      const contextId = selectedCreateAreaId || null;
      const p = await createProject.mutateAsync({
        name: name.trim(),
        contextId,
        ...(creatingInFranklin && franklinDesignId.trim()
          ? {
              franklinDesignId: franklinDesignId.trim(),
              franklinEndpoint:
                franklinEndpoint.trim() || "http://localhost:8788",
            }
          : {}),
      });
      setName("");
      setFranklinDesignId("");
      navigate(`/projects/${p.id}`);
    } catch {
      // surfaced via createProject.error
    }
  }

  function areaName(id: string | null | undefined) {
    if (!id) return null;
    return areas.find((a) => a.id === id)?.name ?? null;
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Projects</h1>
          <p>Organize work by life area — Personal, Franklin, or a Job.</p>
        </div>
        <AreaSwitcher />
      </div>

      <form
        className={`quick-add project-quick-add${creatingInFranklin ? " project-quick-add-franklin" : ""}`}
        onSubmit={(e) => void onCreate(e)}
      >
        <input
          className="input"
          placeholder="New project name…"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {areas.length > 0 && (
          <select
            className="select"
            value={selectedCreateAreaId}
            onChange={(e) => setCreateContextId(e.target.value)}
            aria-label="Life area"
          >
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.kind === "job"
                  ? `Job · ${a.name}`
                  : a.kind === "franklin"
                    ? "Franklin"
                    : a.name}
              </option>
            ))}
          </select>
        )}
        {creatingInFranklin && (
          <>
            <input
              className="input"
              placeholder="Franklin design id (optional)"
              value={franklinDesignId}
              onChange={(e) => setFranklinDesignId(e.target.value)}
              aria-label="Franklin design id"
            />
            <input
              className="input"
              placeholder="Franklin endpoint"
              value={franklinEndpoint}
              onChange={(e) => setFranklinEndpoint(e.target.value)}
              aria-label="Franklin endpoint"
            />
          </>
        )}
        <button
          className="btn"
          type="submit"
          disabled={createProject.isPending || !name.trim()}
        >
          {createProject.isPending ? "Creating…" : "Create"}
        </button>
      </form>

      {error && <p className="settings-field-error">{error}</p>}

      {projects.length === 0 ? (
        <div className="empty">No projects yet. Create one above.</div>
      ) : (
        <div className="entity-list project-list-visual">
          {projects.map((p) => (
            <Link
              key={p.id}
              to={`/projects/${p.id}`}
              className="entity-row project-card-row"
            >
              <div className="project-card-main">
                <div className="entity-title">
                  <span className={`priority p${p.priority}`} />
                  {p.name}
                </div>
                <div className="entity-meta">
                  <StatusBadge status={p.status} />
                  {areaName(p.contextId) ? ` · ${areaName(p.contextId)}` : ""}
                  {p.targetDate
                    ? ` · target ${new Date(p.targetDate).toLocaleDateString()}`
                    : ""}
                </div>
                <ProjectDateRail project={p} />
                <div className="project-progress">
                  <div
                    className="project-progress-bar"
                    role="progressbar"
                    aria-valuenow={p.progress?.percent ?? 0}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`${p.progress?.percent ?? 0}% complete`}
                  >
                    <span
                      style={{ width: `${p.progress?.percent ?? 0}%` }}
                    />
                  </div>
                  <span className="project-progress-label">
                    {p.progress?.tasksTotal
                      ? `${p.progress.tasksCompleted}/${p.progress.tasksTotal} · ${p.progress.percent}%`
                      : "No tasks yet"}
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}

function StatusBadge({ status }: { status: ProjectStatus }) {
  return <span className={`status-badge status-${status}`}>{status}</span>;
}

function ProjectDateRail({ project }: { project: ProjectWithProgress }) {
  const start = project.startDate ? new Date(project.startDate) : null;
  const target = project.targetDate ? new Date(project.targetDate) : null;
  if (!start && !target) return null;

  const now = Date.now();
  const t0 = start?.getTime() ?? (target ? target.getTime() - 7 * 86400000 : now);
  const t1 = target?.getTime() ?? (start ? start.getTime() + 7 * 86400000 : now);
  const span = Math.max(t1 - t0, 1);
  const todayPct = Math.min(100, Math.max(0, ((now - t0) / span) * 100));

  return (
    <div
      className="project-date-rail"
      title={
        start && target
          ? `${start.toLocaleDateString()} → ${target.toLocaleDateString()}`
          : target
            ? `Target ${target.toLocaleDateString()}`
            : `Started ${start!.toLocaleDateString()}`
      }
    >
      <div className="project-date-rail-track">
        <span
          className="project-date-rail-today"
          style={{ left: `${todayPct}%` }}
        />
      </div>
      <div className="project-date-rail-labels">
        <span>{start ? start.toLocaleDateString() : "—"}</span>
        <span>{target ? target.toLocaleDateString() : "—"}</span>
      </div>
    </div>
  );
}
