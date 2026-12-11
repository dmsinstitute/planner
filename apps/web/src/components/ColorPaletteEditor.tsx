import type { ColorPalettePreset, Rgb } from "@dms/shared";
import { clampByte, hexToRgb, rgbToHex } from "../lib/colorPalette";

const FIELDS: {
  key: keyof Omit<ColorPalettePreset, "enabled">;
  label: string;
  hint: string;
}[] = [
  { key: "accent", label: "Accent", hint: "Buttons, links, focus" },
  { key: "background", label: "Background", hint: "Main canvas" },
  { key: "text", label: "Text", hint: "Primary ink" },
  { key: "panel", label: "Panel", hint: "Cards and surfaces" },
  { key: "sidebar", label: "Sidebar", hint: "Left navigation" },
];

function ChannelInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <label className="palette-channel">
      <span>{label}</span>
      <input
        className="input"
        type="number"
        min={0}
        max={255}
        value={value}
        onChange={(e) => onChange(clampByte(Number(e.target.value) || 0))}
      />
    </label>
  );
}

function ColorRow({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: Rgb;
  onChange: (next: Rgb) => void;
}) {
  return (
    <div className="palette-row">
      <div className="palette-row-head">
        <span className="palette-row-label">{label}</span>
        <span className="palette-row-hint">{hint}</span>
      </div>
      <div className="palette-row-controls">
        <input
          className="palette-swatch"
          type="color"
          value={rgbToHex(value)}
          aria-label={`${label} color picker`}
          onChange={(e) => {
            const next = hexToRgb(e.target.value);
            if (next) onChange(next);
          }}
        />
        <ChannelInput
          label="R"
          value={value.r}
          onChange={(r) => onChange({ ...value, r })}
        />
        <ChannelInput
          label="G"
          value={value.g}
          onChange={(g) => onChange({ ...value, g })}
        />
        <ChannelInput
          label="B"
          value={value.b}
          onChange={(b) => onChange({ ...value, b })}
        />
        <code className="palette-rgb-code">
          rgb({value.r}, {value.g}, {value.b})
        </code>
      </div>
    </div>
  );
}

export default function ColorPaletteEditor({
  value,
  onChange,
  onSave,
  onClear,
  saving,
  status,
}: {
  value: ColorPalettePreset;
  onChange: (next: ColorPalettePreset) => void;
  onSave: () => void;
  onClear: () => void;
  saving: boolean;
  status: "idle" | "saved" | "error";
}) {
  return (
    <div className="palette-editor">
      <label
        className={`module-toggle${value.enabled ? " on" : ""}`}
        htmlFor="palette-enabled"
      >
        <input
          id="palette-enabled"
          type="checkbox"
          checked={value.enabled}
          onChange={(e) => onChange({ ...value, enabled: e.target.checked })}
        />
        <span className="module-toggle-text">
          <span className="module-toggle-label">Use my custom palette</span>
          <span className="module-toggle-hint">
            One preset saved to your account as RGB values. Overrides the
            light/dark theme colors while enabled.
          </span>
        </span>
      </label>

      <div className="palette-fields">
        {FIELDS.map((field) => (
          <ColorRow
            key={field.key}
            label={field.label}
            hint={field.hint}
            value={value[field.key]}
            onChange={(next) => onChange({ ...value, [field.key]: next })}
          />
        ))}
      </div>

      <div className="palette-actions">
        <button
          type="button"
          className="btn"
          disabled={saving}
          onClick={onSave}
        >
          {saving ? "Saving…" : "Save palette"}
        </button>
        <button
          type="button"
          className="btn secondary"
          disabled={saving}
          onClick={onClear}
        >
          Clear preset
        </button>
        {status === "saved" && (
          <span className="settings-field-hint">Saved to your account.</span>
        )}
        {status === "error" && (
          <span className="settings-field-error">Could not save palette.</span>
        )}
      </div>
    </div>
  );
}
