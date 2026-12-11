import { type FormEvent, useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { useDefaultEstimatedMinutes } from "../hooks/useSettings";

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated?: () => void;
};

/** Legacy: use QuickAdd (Task+Reminder tabs) instead. Kept for reference — title only → Inbox. */
export default function QuickAddTask({ open, onClose, onCreated }: Props) {
  const defaultEstimatedMinutes = useDefaultEstimatedMinutes();
  const inputRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setError(null);
    const t = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(t);
  }, [open]);

  if (!open) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      // No projectId / folderId → API places the task in Inbox.
      await api.tasks.create({
        title: title.trim(),
        projectId: null,
        folderId: null,
        estimatedMinutes: defaultEstimatedMinutes,
        reminderMinutesBefore: 15,
      });
      onCreated?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <form
        className="modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => void submit(e)}
        role="dialog"
        aria-label="Quick Add"
      >
        <h3>Quick Add</h3>
        <p className="settings-field-hint">
          Creates a task in Inbox. Press <kbd>T</kbd> for tasks or <kbd>R</kbd> for reminders.
        </p>
        <div className="form-grid">
          <div className="field">
            <label>Title</label>
            <input
              ref={inputRef}
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="What needs doing?"
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  onClose();
                }
              }}
            />
          </div>
        </div>
        {error && <p className="settings-field-error">{error}</p>}
        <div className="modal-actions">
          <button className="btn secondary" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" type="submit" disabled={busy || !title.trim()}>
            {busy ? "Adding…" : "Add task"}
          </button>
        </div>
      </form>
    </div>
  );
}
