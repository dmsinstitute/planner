/** Accounts that skip invite / billed-compute gates. */
const HARDCODED_OWNERS: string[] = []; // set owners with OWNER_EMAILS

export function ownerEmails(): string[] {
  const extra = (process.env.OWNER_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set([...HARDCODED_OWNERS, ...extra])];
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isOwnerEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return ownerEmails().includes(normalizeEmail(email));
}

/**
 * Core Planner (tasks, notes, calendar, …) never requires an invite.
 * Billed compute (Cloud TTS today) is owner-only unless COMPUTE_INVITE_CODE is
 * unset — then anyone may use it.
 */
export function canUseBilledCompute(email: string | null | undefined): boolean {
  if (isOwnerEmail(email)) return true;
  const invite = process.env.COMPUTE_INVITE_CODE?.trim();
  // No compute invite configured → do not block (free Translate TTS still works).
  if (!invite) return true;
  return false;
}
