/** Learn: textbook PDFs beside canvas pages, filed in a level-labelled tree. */

/** Default level names by depth (0 = top). Deeper levels reuse the last name. */
export const LEARN_LEVELS = [
  "Topic",
  "Book",
  "Part",
  "Chapter",
  "Problem",
  "Sub problem",
] as const;

/** Learn trees may nest deeper than the user's general folder depth setting. */
export const LEARN_MAX_DEPTH = 8;

export type LearnFolderMeta = {
  /** Overrides the default level name for this node (e.g. "Section"). */
  level?: string;
  /** Attached PDF (usually on a Book). */
  pdfFileId?: string;
  pdfName?: string;
  /** Last page read in this node's PDF. */
  lastPage?: number;
  /** Page this problem/chapter starts on (jump target when opened). */
  page?: number;
  /** Problem status. */
  status?: "todo" | "doing" | "done" | "stuck";
};

export function parseLearnMeta(raw: string | null | undefined): LearnFolderMeta {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as LearnFolderMeta;
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

export function defaultLearnLevel(depth: number): string {
  return LEARN_LEVELS[Math.min(depth, LEARN_LEVELS.length - 1)]!;
}
