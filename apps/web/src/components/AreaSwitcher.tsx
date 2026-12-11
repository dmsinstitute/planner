import { useId } from "react";
import { useActiveContext } from "../hooks/useContexts";
import { useModules } from "../lib/modules";

type Props = {
  /** Compact select for sidebar / phone chrome */
  compact?: boolean;
  className?: string;
};

/** Focus filter: Personal vs Jobs (and All). Persists to localStorage. */
export default function AreaSwitcher({ compact, className }: Props) {
  const { contexts, activeId, setActiveId } = useActiveContext();
  const { isEnabled } = useModules();
  const selectId = useId();

  if (!isEnabled("areas") || contexts.length === 0) return null;

  const cls = [
    "area-switcher",
    compact ? "area-switcher-compact" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={cls}>
      <label className="area-switcher-label" htmlFor={selectId}>
        Area
      </label>
      <select
        id={selectId}
        className="input area-switcher-select"
        value={activeId}
        onChange={(e) =>
          setActiveId(e.target.value === "all" ? "all" : e.target.value)
        }
        aria-label="Active life area"
      >
        <option value="all">All areas</option>
        {contexts.map((c) => (
          <option key={c.id} value={c.id}>
            {c.kind === "job"
              ? `Job · ${c.name}`
              : c.kind === "franklin"
                ? `Franklin · ${c.name === "Franklin" ? "Engineering" : c.name}`
                : c.name}
          </option>
        ))}
      </select>
    </div>
  );
}
