import { type FormEvent, useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { useDefaultEstimatedMinutes, useTaskEstimatePresets } from "../hooks/useSettings";
import { useCreateReminderMutation } from "../hooks/useReminders";
import { toDateTimeLocalValue } from "../lib/dates";
import EstimatePresetDropdown from "./EstimatePresetDropdown";

type QuickAddTab = "task" | "reminder";

type Props = {
  open: boolean;
  initialTab?: QuickAddTab;
  onClose: () => void;
  onCreated?: () => void;
};

function defaultFireLocal(): string {
  const d = new Date();
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 30);
  return toDateTimeLocalValue(d.toISOString());
}

export default function QuickAdd({ open, initialTab = "task", onClose, onCreated }: Props) {
  const [activeTab, setActiveTab] = useState<QuickAddTab>(initialTab);
  const defaultEstimatedMinutes = useDefaultEstimatedMinutes();
  const estimatePresets = useTaskEstimatePresets();
  const createReminder = useCreateReminderMutation();

  const taskInputRef = useRef<HTMLInputElement>(null);
  const reminderInputRef = useRef<HTMLInputElement>(null);

  const [taskTitle, setTaskTitle] = useState("");
  const [taskMinutes, setTaskMinutes] = useState(String(defaultEstimatedMinutes));
  const [taskBusy, setTaskBusy] = useState(false);
  const [taskError, setTaskError] = useState<string | null>(null);

  const [reminderTitle, setReminderTitle] = useState("");
  const [fireLocal, setFireLocal] = useState(defaultFireLocal);
  const [reminderError, setReminderError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    setTaskTitle("");
    setTaskMinutes(String(defaultEstimatedMinutes));
    setTaskError(null);
    setTaskBusy(false);
    setReminderTitle("");
    setFireLocal(defaultFireLocal());
    setReminderError(null);
  }, [open, initialTab, defaultEstimatedMinutes]);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      if (activeTab === "task") taskInputRef.current?.focus();
      else reminderInputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(t);
  }, [open, activeTab]);

  if (!open) return null;

  async function submitTask(e: FormEvent) {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    setTaskBusy(true);
    setTaskError(null);
    try {
      const mins = Number(taskMinutes) || defaultEstimatedMinutes;
      await api.tasks.create({
        title: taskTitle.trim(),
        projectId: null,
        folderId: null,
        estimatedMinutes: mins,
        reminderMinutesBefore: 15,
      });
      onCreated?.();
      onClose();
    } catch (err) {
      setTaskError(err instanceof Error ? err.message : "Could not create");
    } finally {
      setTaskBusy(false);
    }
  }

  async function submitReminder(e: FormEvent) {
    e.preventDefault();
    if (!reminderTitle.trim() || !fireLocal) return;
    setReminderError(null);
    try {
      const fireAt = new Date(fireLocal).toISOString();
      await createReminder.mutateAsync({
        title: reminderTitle.trim(),
        fireAt,
        minutesBefore: 0,
        objectType: "standalone",
      });
      onCreated?.();
      onClose();
    } catch (err) {
      setReminderError(err instanceof Error ? err.message : "Could not create");
    }
  }

  const isTask = activeTab === "task";

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <form
        className="modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={isTask ? (e) => void submitTask(e) : (e) => void submitReminder(e)}
        role="dialog"
        aria-label="Quick Add"
      >
        <h3>Quick Add</h3>
        <p className="settings-field-hint">
          Create a task in Inbox or a reminder for later. Press <kbd>T</kbd> for tasks, <kbd>R</kbd> for reminders, or drag <kbd>+</kbd> on mobile.
        </p>

        <div className="tab-bar" role="tablist" aria-label="Quick add type">
          <button
            type="button"
            role="tab"
            aria-selected={isTask}
            className={isTask ? "active" : ""}
            onClick={() => setActiveTab("task")}
          >
            Task
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!isTask}
            className={!isTask ? "active" : ""}
            onClick={() => setActiveTab("reminder")}
          >
            Reminder
          </button>
        </div>

        {isTask ? (
          <div className="form-grid">
            <div className="field">
              <label htmlFor="quick-add-task-title">Task title</label>
              <input
                id="quick-add-task-title"
                ref={taskInputRef}
                className="input"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="What needs doing?"
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    onClose();
                  }
                }}
              />
            </div>
            <div className="field">
              <label>Duration</label>
              <EstimatePresetDropdown
                value={taskMinutes}
                presets={estimatePresets}
                onSelect={(m) => setTaskMinutes(String(m))}
                onCustomChange={(v) => setTaskMinutes(v)}
                ariaLabel="Estimated minutes"
                placeholder="60"
              />
            </div>
            {taskError && <p className="settings-field-error">{taskError}</p>}
          </div>
        ) : (
          <div className="form-grid">
            <div className="field">
              <label htmlFor="quick-add-reminder-title">Reminder title</label>
              <input
                id="quick-add-reminder-title"
                ref={reminderInputRef}
                className="input"
                value={reminderTitle}
                onChange={(e) => setReminderTitle(e.target.value)}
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
            {reminderError && <p className="settings-field-error">{reminderError}</p>}
          </div>
        )}

        <div className="modal-actions">
          <button className="btn secondary" type="button" onClick={onClose}>
            Cancel
          </button>
          {isTask ? (
            <button className="btn" type="submit" disabled={taskBusy || !taskTitle.trim()}>
              {taskBusy ? "Adding…" : "Add task"}
            </button>
          ) : (
            <button
              className="btn"
              type="submit"
              disabled={createReminder.isPending || !reminderTitle.trim() || !fireLocal}
            >
              {createReminder.isPending ? "Adding…" : "Add reminder"}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
