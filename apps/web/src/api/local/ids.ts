export function nowIso(): string {
  return new Date().toISOString();
}

export function newId(prefix: string): string {
  const n = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  return `${prefix}_${n}`;
}

export function startOfDay(d = new Date()): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function endOfDay(d = new Date()): Date {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}
