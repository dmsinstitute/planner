import { type FormEvent, useEffect, useRef, useState } from "react";
import { useCreateReminderMutation } from "../hooks/useReminders";
import { toDateTimeLocalValue } from "../lib/dates";

type Props = {
  open: boolean;
  onClose: () => void;
};

function defaultFireLocal(): string {
  const d = new Date();
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 30);
  return toDateTimeLocalValue(d.toISOString());
}

/** Global quick-add: standalone reminder with a fire time. */
export default function QuickAddReminder({ open, onClose }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const createReminder = useCreateReminderMutation();
  const [title, setTitle] = useState("");
  const [fireLocal, setFireLocal] = useState(defaultFireLocal);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setFireLocal(defaultFireLocal());
    setError(null);
    const t = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(t);
  }, [open]);

  if (!open) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !fireLocal) return;
    setError(null);
    try {
      const fireAt = new Date(fireLocal).toISOString();
      await createReminder.mutateAsync({
        title: title.trim(),
        fireAt,
        minutesBefore: 0,
        objectType: "standalone",
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create");
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <form
        className="modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => void submit(e)}
        role="dialog"
        aria-label="Quick add reminder"
      >
        <h3>Add reminder</h3>
        <p className="settings-field-hint">
          Standalone reminder — pick a time and it will notify you.
        </p>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="quick-add-reminder-title">Title</label>
            <input
              id="quick-add-reminder-title"
              ref={inputRef}
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Remind me to…"
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  onClose();
                }
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="quick-add-reminder-when">When</label>
            <input
              id="quick-add-reminder-when"
              className="input"
              type="datetime-local"
              value={fireLocal}
              onChange={(e) => setFireLocal(e.target.value)}
            />
          </div>
        </div>
        {error && <p className="settings-field-error">{error}</p>}
        <div className="modal-actions">
          <button className="btn secondary" type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn"
            type="submit"
            disabled={createReminder.isPending || !title.trim() || !fireLocal}
          >
            {createReminder.isPending ? "Adding…" : "Add reminder"}
          </button>
        </div>
      </form>
    </div>
  );
}
