/** Effective fire time: snooze wins when set. */
export function reminderWhenMs(r: {
  fireAt: string;
  snoozedUntil?: string | null;
}): number {
  const raw = r.snoozedUntil?.trim() || r.fireAt;
  return Date.parse(raw);
}

/** True when the reminder is due now or later (not in the past). */
export function reminderIsCurrentOrFuture(
  r: { fireAt: string; snoozedUntil?: string | null },
  nowMs = Date.now(),
): boolean {
  const when = reminderWhenMs(r);
  return Number.isFinite(when) && when >= nowMs;
}
