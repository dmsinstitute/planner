import { useEffect, useRef, useState } from "react";
import { formatEstimatePresetLabel } from "@dms/shared";

type Props = {
  value: number | null | string;
  presets: number[];
  onSelect: (minutes: number) => void;
  onCustomChange?: (raw: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  small?: boolean;
};

export default function EstimatePresetDropdown({
  value,
  presets,
  onSelect,
  onCustomChange,
  placeholder,
  ariaLabel = "Estimated minutes",
  small = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const numericValue =
    typeof value === "string" ? (value === "" ? null : Number(value)) : value;

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    if (open) document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  function handleInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    if (onCustomChange) onCustomChange(e.target.value);
    // keep dropdown open for quick pick, but don't auto-close
  }

  const displayValue = value == null ? "" : String(value);

  return (
    <div
      ref={wrapRef}
      className={`estimate-field${small ? " small" : ""}${open ? " open" : ""}`}
      style={{ position: "relative" }}
    >
      <label className="input-with-suffix estimate-input-wrap" title="Estimated minutes">
        <input
          className="input"
          type="number"
          min={1}
          aria-label={ariaLabel}
          placeholder={placeholder}
          value={displayValue}
          onChange={handleInputChange}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
        />
        <span className="input-suffix" aria-hidden>
          min
        </span>
      </label>

      {open && (
        <div className="estimate-dropdown" role="menu" aria-label="Quick durations">
          {presets.map((m) => (
            <button
              key={m}
              type="button"
              role="menuitem"
              className={`estimate-dropdown-item${numericValue === m ? " active" : ""}`}
              onClick={() => {
                onSelect(m);
                setOpen(false);
              }}
            >
              <span className="estimate-dropdown-label">{formatEstimatePresetLabel(m)}</span>
              <span className="estimate-dropdown-sub">{m} min</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
