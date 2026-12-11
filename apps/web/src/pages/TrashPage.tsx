import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../api/client";

export default function TrashPage() {
  const tasksQuery = useQuery({
    queryKey: ["trash", "tasks"],
    queryFn: () => api.tasks.list({ trash: true }),
  });
  const eventsQuery = useQuery({
    queryKey: ["trash", "events"],
    queryFn: () => api.events.list({ trash: true }),
  });

  async function refresh() {
    await Promise.all([tasksQuery.refetch(), eventsQuery.refetch()]);
  }

  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Trash</h1>
          <p>Restore deleted tasks and events, or remove them permanently.</p>
        </div>
        <Link className="btn secondary" to="/settings">
          Back to settings
        </Link>
      </header>

      <section className="panel">
        <h2>Tasks</h2>
        {(tasksQuery.data ?? []).length === 0 ? (
          <div className="empty">No deleted tasks.</div>
        ) : (
          (tasksQuery.data ?? []).map((task) => (
            <div className="task-row" key={task.id}>
              <div className="todo-card-main">
                <div className="task-title">{task.title}</div>
                <div className="task-meta">
                  Deleted{" "}
                  {task.deletedAt
                    ? new Date(task.deletedAt).toLocaleString()
                    : "recently"}
                </div>
              </div>
              <div className="row-actions">
                <button
                  className="btn secondary"
                  type="button"
                  onClick={async () => {
                    await api.tasks.restore(task.id);
                    await refresh();
                  }}
                >
                  Restore
                </button>
                <button
                  className="btn ghost"
                  type="button"
                  onClick={async () => {
                    if (!confirm(`Permanently delete “${task.title}”?`)) return;
                    await api.tasks.purge(task.id);
                    await refresh();
                  }}
                >
                  Delete permanently
                </button>
              </div>
            </div>
          ))
        )}
      </section>

      <section className="panel settings-section-spaced">
        <h2>Events</h2>
        {(eventsQuery.data ?? []).length === 0 ? (
          <div className="empty">No deleted events.</div>
        ) : (
          (eventsQuery.data ?? []).map((event) => (
            <div className="task-row" key={event.id}>
              <div className="todo-card-main">
                <div className="task-title">{event.title}</div>
                <div className="task-meta">
                  {new Date(event.startTime).toLocaleString()}
                </div>
              </div>
              <div className="row-actions">
                <button
                  className="btn secondary"
                  type="button"
                  onClick={async () => {
                    await api.events.restore(event.id);
                    await refresh();
                  }}
                >
                  Restore
                </button>
                <button
                  className="btn ghost"
                  type="button"
                  onClick={async () => {
                    if (!confirm(`Permanently delete “${event.title}”?`)) return;
                    await api.events.purge(event.id);
                    await refresh();
                  }}
                >
                  Delete permanently
                </button>
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
