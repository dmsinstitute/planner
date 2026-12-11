import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import type { Project, Task } from "@dms/shared";
import { api, getUserId } from "../api/client";

type CollabUser = {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string | null;
};

type ProjectMember = {
  id: string;
  projectId: string;
  userId: string;
  role: string;
  displayName: string;
  email: string | null;
};

export default function CollaborationPage() {
  const meId = getUserId();
  const [users, setUsers] = useState<CollabUser[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projectId, setProjectId] = useState("");
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [access, setAccess] = useState<"owner" | "member" | null>(null);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [joinPath, setJoinPath] = useState<string | null>(null);
  const [joinToken, setJoinToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [u, p, t] = await Promise.all([
        api.collaboration.users(),
        api.projects.list(),
        api.tasks.list(),
      ]);
      setUsers(u);
      setProjects(p);
      setTasks(t.filter((x) => !x.archived));
      setProjectId((prev) =>
        prev && p.some((x) => x.id === prev) ? prev : p[0]?.id || "",
      );
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!projectId) {
      setMembers([]);
      setShareToken(null);
      setJoinPath(null);
      setAccess(null);
      return;
    }
    void api.collaboration
      .members(projectId)
      .then((m) => {
        setMembers(m.members);
        setShareToken(m.shareToken);
        setAccess(m.access ?? null);
        setJoinPath(
          m.shareToken ? `/api/collaboration/join/${m.shareToken}` : null,
        );
      })
      .catch(() => {
        setMembers([]);
        setShareToken(null);
        setJoinPath(null);
        setAccess(null);
      });
  }, [projectId]);

  const ownedProjects = useMemo(
    () => projects.filter((p) => p.userId === meId),
    [projects, meId],
  );
  const memberProjects = useMemo(
    () => projects.filter((p) => p.userId !== meId),
    [projects, meId],
  );

  const selectedProject = projects.find((p) => p.id === projectId);
  const isOwner = selectedProject?.userId === meId;

  const projectTasks = useMemo(
    () => tasks.filter((t) => t.projectId === projectId),
    [tasks, projectId],
  );

  async function createShare() {
    if (!projectId) return;
    try {
      const res = await api.collaboration.share(projectId);
      setShareToken(res.shareToken);
      setJoinPath(res.joinPath);
      setMessage("Share link ready — copy token or join URL below.");
      const m = await api.collaboration.members(projectId);
      setMembers(m.members);
      setAccess(m.access ?? "owner");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Share failed");
    }
  }

  async function revokeShare() {
    if (!projectId) return;
    try {
      await api.collaboration.unshare(projectId);
      setShareToken(null);
      setJoinPath(null);
      setMessage("Share revoked");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unshare failed");
    }
  }

  async function onJoin(e: FormEvent) {
    e.preventDefault();
    if (!joinToken.trim()) return;
    try {
      const res = await api.collaboration.join(joinToken.trim());
      setMessage(
        res.alreadyJoined
          ? `Already a member of ${res.project.name}`
          : `Joined project: ${res.project.name}`,
      );
      setJoinToken("");
      await load();
      setProjectId(res.project.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Join failed");
    }
  }

  async function assign(taskId: string, assigneeUserId: string | null) {
    try {
      await api.collaboration.setAssignee(taskId, assigneeUserId);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Assign failed");
    }
  }

  async function copyText(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setError("Could not copy to clipboard");
    }
  }

  const joinUrl = shareToken
    ? `${window.location.origin}${joinPath ?? `/api/collaboration/join/${shareToken}`}`
    : null;

  const assigneeOptions = useMemo(() => {
    const ids = new Set(members.map((m) => m.userId));
    // Fall back to all users if no members row yet
    if (ids.size === 0) return users;
    return users.filter((u) => ids.has(u.id));
  }, [members, users]);

  const userName = (id: string | null | undefined) =>
    id ? users.find((u) => u.id === id)?.displayName ?? "Unassigned" : "Unassigned";

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Collaboration</h1>
          <p>
            Share projects with owner/member roles, invite via token, and assign
            tasks to members.
          </p>
        </div>
      </div>
      {error && <p className="settings-field-error">{error}</p>}
      {message && <p className="settings-hint">{message}</p>}

      <div className="section-label">Your projects</div>
      <div className="entity-list">
        {ownedProjects.length === 0 && memberProjects.length === 0 && (
          <div className="empty">No projects yet.</div>
        )}
        {ownedProjects.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`entity-row goals-row${projectId === p.id ? " selected" : ""}`}
            onClick={() => setProjectId(p.id)}
          >
            <div>
              <div className="entity-title">{p.name}</div>
              <div className="entity-meta">Owned by you</div>
            </div>
          </button>
        ))}
        {memberProjects.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`entity-row goals-row${projectId === p.id ? " selected" : ""}`}
            onClick={() => setProjectId(p.id)}
          >
            <div>
              <div className="entity-title">{p.name}</div>
              <div className="entity-meta">Member · shared with you</div>
            </div>
          </button>
        ))}
      </div>

      <div className="section-label">Selected project</div>
      <div className="collab-toolbar">
        <select
          className="input"
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
        >
          {ownedProjects.length > 0 && (
            <optgroup label="Owned">
              {ownedProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          )}
          {memberProjects.length > 0 && (
            <optgroup label="Member">
              {memberProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        {isOwner && (
          <>
            <button
              className="btn"
              type="button"
              onClick={() => void createShare()}
            >
              {shareToken ? "Refresh share token" : "Generate share token"}
            </button>
            {shareToken && (
              <button
                className="btn secondary"
                type="button"
                onClick={() => void revokeShare()}
              >
                Revoke
              </button>
            )}
          </>
        )}
        {!isOwner && access === "member" && (
          <span className="entity-meta">You are a member (view + assign)</span>
        )}
      </div>

      {isOwner && shareToken && (
        <div className="collab-share-box">
          <div className="settings-field">
            <label>Share token</label>
            <div className="settings-field-row">
              <code className="input">{shareToken}</code>
              <button
                className="btn secondary"
                type="button"
                onClick={() => void copyText("token", shareToken)}
              >
                {copied === "token" ? "Copied" : "Copy token"}
              </button>
            </div>
          </div>
          {joinUrl && (
            <div className="settings-field">
              <label>Join URL</label>
              <div className="settings-field-row">
                <input className="input" readOnly value={joinUrl} />
                <button
                  className="btn secondary"
                  type="button"
                  onClick={() => void copyText("url", joinUrl)}
                >
                  {copied === "url" ? "Copied" : "Copy URL"}
                </button>
              </div>
              <p className="settings-field-hint">
                Recipients paste the token below (or call the join API). Owner /
                member only — no SaaS roles.
              </p>
            </div>
          )}
        </div>
      )}

      <div className="section-label">Join with token</div>
      <form className="quick-add" onSubmit={(e) => void onJoin(e)}>
        <input
          className="input"
          placeholder="Paste share token…"
          value={joinToken}
          onChange={(e) => setJoinToken(e.target.value)}
        />
        <button className="btn secondary" type="submit">
          Join
        </button>
      </form>

      <div className="section-label">Members</div>
      <div className="entity-list">
        {!projectId ? (
          <div className="empty">Select a project.</div>
        ) : members.length === 0 ? (
          <div className="empty">
            No members yet. Generate a share token and have someone join.
          </div>
        ) : (
          members.map((m) => (
            <div key={m.id} className="entity-row">
              <div>
                <div className="entity-title">{m.displayName}</div>
                <div className="entity-meta">
                  {m.role === "owner" ? "owner" : "member"}
                  {m.email ? ` · ${m.email}` : ""}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="section-label">
        Assignees
        {selectedProject ? ` · ${selectedProject.name}` : ""}
      </div>
      <div className="entity-list">
        {!projectId ? (
          <div className="empty">Select a project to assign tasks.</div>
        ) : projectTasks.length === 0 ? (
          <div className="empty">No open tasks on this project.</div>
        ) : (
          projectTasks.slice(0, 50).map((t) => (
            <div key={t.id} className="entity-row">
              <div>
                <div className="entity-title">{t.title}</div>
                <div className="entity-meta">{userName(t.assigneeUserId)}</div>
              </div>
              <select
                className="input"
                value={t.assigneeUserId ?? ""}
                onChange={(e) =>
                  void assign(t.id, e.target.value ? e.target.value : null)
                }
              >
                <option value="">Unassigned</option>
                {assigneeOptions.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.displayName}
                  </option>
                ))}
              </select>
            </div>
          ))
        )}
      </div>
    </>
  );
}
