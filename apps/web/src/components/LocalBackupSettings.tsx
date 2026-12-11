import { useLocalBackup } from "../hooks/useLocalBackup";

const INTERVALS: { hours: number; label: string }[] = [
  { hours: 12, label: "Every 12 hours" },
  { hours: 24, label: "Every day" },
  { hours: 72, label: "Every 3 days" },
  { hours: 168, label: "Every week" },
];

function formatWhen(iso: string | null): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Never";
  return d.toLocaleString();
}

export default function LocalBackupSettings() {
  const b = useLocalBackup();

  return (
    <>
      <p className="settings-desc">
        Download a zip of Markdown (and calendar .ics) that mirrors your
        notebooks and folders. On Chrome, Edge, or the desktop app you can also
        pick a folder and keep a local copy up to date while Planner is open.
      </p>

      <div className="backup-kind-list">
        {(
          [
            ["notes", "Notes (.md in folder tree)"],
            ["tasks", "Tasks (generated and manual)"],
            ["events", "Calendar events + planning blocks"],
            ["flashcards", "Flashcard decks"],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="backup-kind">
            <input
              type="checkbox"
              checked={b.kinds[key]}
              onChange={(e) => {
                const field =
                  key === "notes"
                    ? "backupNotes"
                    : key === "tasks"
                      ? "backupTasks"
                      : key === "events"
                        ? "backupEvents"
                        : "backupFlashcards";
                void b.patchUiPrefs({ [field]: e.target.checked });
              }}
            />
            {label}
          </label>
        ))}
      </div>

      <div className="settings-field-row" style={{ flexWrap: "wrap", gap: 8 }}>
        <button
          className="btn"
          type="button"
          disabled={b.busy}
          onClick={() => void b.runZipDownload()}
        >
          {b.busy ? "Working…" : "Download zip"}
        </button>
        {b.canPickFolder && (
          <>
            <button
              className="btn secondary"
              type="button"
              disabled={b.busy}
              onClick={() => void b.chooseFolder()}
            >
              Choose folder
            </button>
            <button
              className="btn secondary"
              type="button"
              disabled={b.busy || !b.folderName}
              onClick={() => void b.runFolderWrite(true)}
            >
              Write to folder now
            </button>
          </>
        )}
      </div>

      {b.canPickFolder ? (
        <>
          <p className="settings-field-hint">
            Folder: {b.folderName ? `${b.folderName}/DMS-Planner` : "None chosen"}
            {b.folderName ? (
              <>
                {" · "}
                <button
                  type="button"
                  className="linkish"
                  onClick={() => void b.forgetFolder()}
                >
                  Clear
                </button>
              </>
            ) : null}
          </p>
          <label className="backup-kind backup-kind-spaced">
            <input
              type="checkbox"
              checked={b.auto}
              disabled={!b.folderName}
              onChange={(e) => {
                void b.patchUiPrefs({ backupAuto: e.target.checked });
              }}
            />
            Automatically write to that folder
          </label>
          <div className="settings-field settings-field-spaced">
            <label className="settings-subheading" htmlFor="backup-interval">
              How often
            </label>
            <select
              id="backup-interval"
              className="select"
              value={b.intervalHours}
              disabled={!b.auto}
              onChange={(e) => {
                void b.patchUiPrefs({
                  backupIntervalHours: Number(e.target.value),
                });
              }}
            >
              {INTERVALS.map((opt) => (
                <option key={opt.hours} value={opt.hours}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <p className="settings-field-hint">
            Last local write: {formatWhen(b.lastAt)}. Browsers only allow this
            while the app is open, and may ask you to confirm the folder again
            after a restart.
          </p>
        </>
      ) : (
        <p className="settings-field-hint">
          Automatic folder backup needs a Chromium browser or the Ubuntu
          desktop app. You can still download a zip anytime.
        </p>
      )}

      {b.message && <p className="settings-field-ok">{b.message}</p>}
      {b.lastError && !b.message && (
        <p className="settings-field-error">{b.lastError}</p>
      )}
    </>
  );
}
