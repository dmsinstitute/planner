import { useCallback, useEffect, useRef, useState } from "react";
import { useUiPrefs } from "./useUiPrefs";
import {
  clearBackupDirectory,
  directoryPickerSupported,
  ensureBackupPermission,
  getBackupDirectory,
  markBackupError,
  markBackupSuccess,
  pickBackupDirectory,
  readBackupFolderName,
  readBackupLastAt,
  readBackupLastError,
  writeBackupTree,
} from "../lib/backupDirectory";
import {
  backupZipName,
  collectBackupSnapshot,
  DEFAULT_BACKUP_KINDS,
  downloadBlob,
  type BackupKinds,
} from "../lib/backupSnapshot";
import { zipStore } from "../lib/zipStore";

export function backupKindsFromPrefs(prefs: {
  backupNotes?: boolean;
  backupTasks?: boolean;
  backupEvents?: boolean;
  backupFlashcards?: boolean;
}): BackupKinds {
  return {
    notes: prefs.backupNotes ?? DEFAULT_BACKUP_KINDS.notes,
    tasks: prefs.backupTasks ?? DEFAULT_BACKUP_KINDS.tasks,
    events: prefs.backupEvents ?? DEFAULT_BACKUP_KINDS.events,
    flashcards: prefs.backupFlashcards ?? DEFAULT_BACKUP_KINDS.flashcards,
  };
}

function isDue(lastAt: string | null, intervalHours: number): boolean {
  if (!lastAt) return true;
  const t = Date.parse(lastAt);
  if (Number.isNaN(t)) return true;
  return Date.now() - t >= intervalHours * 3600_000;
}

export function useLocalBackup(opts?: { schedule?: boolean }) {
  const { prefs, patchUiPrefs, loading } = useUiPrefs();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [folderName, setFolderName] = useState<string | null>(() =>
    readBackupFolderName(),
  );
  const [lastAt, setLastAt] = useState<string | null>(() => readBackupLastAt());
  const [lastError, setLastError] = useState<string | null>(() =>
    readBackupLastError(),
  );
  const running = useRef(false);

  const kinds = backupKindsFromPrefs(prefs);
  const auto = prefs.backupAuto === true;
  const intervalHours = prefs.backupIntervalHours ?? 24;
  const canPickFolder = directoryPickerSupported();

  const refreshMeta = useCallback(() => {
    setFolderName(readBackupFolderName());
    setLastAt(readBackupLastAt());
    setLastError(readBackupLastError());
  }, []);

  const runZipDownload = useCallback(async (override?: Partial<BackupKinds>) => {
    setBusy(true);
    setMessage(null);
    try {
      const snap = await collectBackupSnapshot({ ...kinds, ...override });
      downloadBlob(
        zipStore(snap.files),
        backupZipName(
          override?.tasks === false &&
            override?.events === false &&
            override?.flashcards === false
            ? "dms-notes"
            : "dms-planner-backup",
          snap.createdAt,
        ),
      );
      setMessage(
        `Downloaded ${snap.counts.notes} notes, ${snap.counts.tasks} tasks, ${snap.counts.events} events, ${snap.counts.flashcards} cards.`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Export failed.";
      setMessage(msg);
      throw err;
    } finally {
      setBusy(false);
    }
  }, [kinds]);

  const runFolderWrite = useCallback(
    async (interactive: boolean) => {
      if (running.current) return { ok: false, reason: "busy" as const };
      running.current = true;
      setBusy(true);
      setMessage(null);
      try {
        const handle = await getBackupDirectory();
        if (!handle) {
          markBackupError("No backup folder chosen.");
          refreshMeta();
          return { ok: false, reason: "no-folder" as const };
        }
        const allowed = await ensureBackupPermission(handle, interactive);
        if (!allowed) {
          markBackupError("Folder permission was not granted.");
          refreshMeta();
          return { ok: false, reason: "permission" as const };
        }
        const snap = await collectBackupSnapshot(kinds);
        await writeBackupTree(handle, snap.files);
        markBackupSuccess();
        refreshMeta();
        setMessage(
          `Saved ${snap.files.length} files to ${handle.name}/DMS-Planner.`,
        );
        return { ok: true as const };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Backup failed.";
        markBackupError(msg);
        refreshMeta();
        setMessage(msg);
        return { ok: false, reason: "error" as const };
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
    [kinds, refreshMeta],
  );

  const chooseFolder = useCallback(async () => {
    setBusy(true);
    setMessage(null);
    try {
      const handle = await pickBackupDirectory();
      setFolderName(handle.name);
      setMessage(`Backup folder: ${handle.name}`);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setMessage(err instanceof Error ? err.message : "Could not choose folder.");
    } finally {
      setBusy(false);
    }
  }, []);

  const forgetFolder = useCallback(async () => {
    await clearBackupDirectory();
    refreshMeta();
    setMessage("Backup folder cleared.");
  }, [refreshMeta]);

  useEffect(() => {
    if (!opts?.schedule || loading || !auto || !canPickFolder) return;
    let cancelled = false;

    const tick = () => {
      if (cancelled || document.visibilityState === "hidden") return;
      if (!isDue(readBackupLastAt(), intervalHours)) return;
      void runFolderWrite(false);
    };

    const t = window.setTimeout(tick, 2500);
    const interval = window.setInterval(tick, 15 * 60_000);
    const onVis = () => tick();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [auto, canPickFolder, intervalHours, loading, opts?.schedule, runFolderWrite]);

  return {
    prefs,
    patchUiPrefs,
    loading,
    busy,
    message,
    folderName,
    lastAt,
    lastError,
    kinds,
    auto,
    intervalHours,
    canPickFolder,
    runZipDownload,
    runFolderWrite,
    chooseFolder,
    forgetFolder,
  };
}

/** Idle scheduler for the signed-in shell. */
export function useLocalBackupScheduler() {
  useLocalBackup({ schedule: true });
}
