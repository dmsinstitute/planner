import { safeFetch, UnsafeUrlError } from "../lib/safe-fetch.js";
import {
  DEFAULT_FRANKLIN_ENDPOINT,
  FranklinGatesSnapshotSchema,
  type FranklinGate,
  type FranklinGatesSnapshot,
} from "@dms/shared";

function normalizeEndpoint(raw: string | null | undefined): string {
  const base = (raw ?? DEFAULT_FRANKLIN_ENDPOINT).trim().replace(/\/+$/, "");
  return base || DEFAULT_FRANKLIN_ENDPOINT;
}

/** Normalize various Franklin gate payload shapes into a stable snapshot. */
export function normalizeGatesSnapshot(
  raw: unknown,
): FranklinGatesSnapshot & {
  fabReady: boolean;
  gates: FranklinGate[];
  vacuousIds: Set<string>;
} {
  const parsed = FranklinGatesSnapshotSchema.safeParse(raw);
  const data = parsed.success ? parsed.data : {};

  const vacuousList = new Set<string>(data.vacuous ?? []);
  let gates: FranklinGate[] = [...(data.gates ?? [])];

  // Some Franklin responses only list failing / vacuous ids
  for (const id of data.failing ?? []) {
    if (!gates.some((g) => g.id === id)) {
      gates.push({
        id,
        passed: false,
        causes: [`failing:${id}`],
        recovery: ["Resolve this gate in Franklin"],
      });
    }
  }
  for (const id of vacuousList) {
    const existing = gates.find((g) => g.id === id);
    if (existing) {
      existing.vacuous = true;
    } else {
      gates.push({
        id,
        passed: true,
        vacuous: true,
        detail: "passed with nothing to check",
      });
    }
  }

  // Deduplicate by id (last wins)
  const byId = new Map<string, FranklinGate>();
  for (const g of gates) byId.set(g.id, g);
  gates = [...byId.values()];

  const fabReady = Boolean(data.fab_ready ?? data.fabReady ?? false);

  return {
    ...data,
    fabReady,
    gates,
    vacuousIds: vacuousList,
  };
}

/**
 * Fetch fabrication gates from a local Franklin HTTP host.
 * Tries several conventional paths from the integration spec.
 */
export async function fetchFranklinGates(opts: {
  endpoint?: string | null;
  designId: string;
}): Promise<FranklinGatesSnapshot> {
  const base = normalizeEndpoint(opts.endpoint);
  const design = encodeURIComponent(opts.designId);
  const candidates = [
    `${base}/api/project/${design}/gates`,
    `${base}/api/projects/${design}/gates`,
    `${base}/api/designs/${design}/gates`,
    `${base}/gates?design=${design}`,
  ];

  const errors: string[] = [];
  for (const url of candidates) {
    try {
      const res = await safeFetch(url, {
        method: "GET",
        headers: { Accept: "application/json" },
      });
      if (!res.ok) {
        errors.push(`${url} → HTTP ${res.status}`);
        continue;
      }
      const json: unknown = await res.json();
      return FranklinGatesSnapshotSchema.parse(json);
    } catch (err) {
      if (err instanceof UnsafeUrlError) throw err;
      errors.push(`${url} → ${err instanceof Error ? err.name : "error"}`);
    }
  }

  throw new Error(
    `Could not reach Franklin gates for “${opts.designId}” at ${base}. ` +
      `Tried: ${candidates.join(", ")}. Last errors: ${errors.slice(-3).join("; ")}. ` +
      `Pass a snapshot in the sync body for offline/dev, or ensure Franklin is running.`,
  );
}

export { normalizeEndpoint };
