/**
 * Convert a wall-clock local datetime (no offset) in `timeZone` to a UTC ISO string.
 * Example: ("2026-08-09T15:00:00", "America/New_York") → "2026-08-09T19:00:00.000Z" in EDT.
 */
export function wallTimeInZoneToUtcIso(wall: string, timeZone: string): string {
  const m = wall.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/,
  );
  if (!m) {
    const d = new Date(wall);
    if (Number.isNaN(d.getTime())) return new Date().toISOString();
    return d.toISOString();
  }

  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const h = Number(m[4]);
  const mi = Number(m[5]);
  const s = Number(m[6] ?? 0);

  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const readZone = (ms: number) => {
    const parts = dtf.formatToParts(new Date(ms));
    const get = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((p) => p.type === type)?.value ?? "0");
    return {
      year: get("year"),
      month: get("month"),
      day: get("day"),
      hour: get("hour"),
      minute: get("minute"),
      second: get("second"),
    };
  };

  // Guess wall components as UTC, then correct by the zone's offset (handles DST).
  let utcMs = Date.UTC(y, mo - 1, d, h, mi, s);
  for (let i = 0; i < 3; i++) {
    const got = readZone(utcMs);
    const asUtc = Date.UTC(
      got.year,
      got.month - 1,
      got.day,
      got.hour,
      got.minute,
      got.second,
    );
    const wanted = Date.UTC(y, mo - 1, d, h, mi, s);
    const delta = wanted - asUtc;
    if (delta === 0) break;
    utcMs += delta;
  }

  return new Date(utcMs).toISOString();
}

/** True when an RFC3339 / ISO datetime already includes Z or ±offset. */
export function hasExplicitUtcOffset(dateTime: string): boolean {
  return /(?:Z|[+-]\d{2}:?\d{2})$/i.test(dateTime.trim());
}
