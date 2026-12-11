import type { ColorPalettePreset, Rgb } from "@dms/shared";

const PALETTE_VARS = [
  "--bg",
  "--bg-mid",
  "--bg-deep",
  "--ink",
  "--ink-muted",
  "--panel",
  "--panel-solid",
  "--sidebar",
  "--accent",
  "--accent-hover",
  "--accent-soft",
  "--accent-tint",
  "--plan",
  "--plan-hover",
  "--plan-soft",
  "--plan-ink",
  "--plan-tint",
  "--focus-ring",
  "--line",
  "--hover",
  "--check-border",
  "--hour-line",
  "--timeline-bg",
  "--timeline-line",
  "--timeline-line-minor",
] as const;

export function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function rgb(r: number, g: number, b: number): Rgb {
  return { r: clampByte(r), g: clampByte(g), b: clampByte(b) };
}

export function rgbToCss(c: Rgb): string {
  return `rgb(${c.r}, ${c.g}, ${c.b})`;
}

export function rgbToRgba(c: Rgb, a: number): string {
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${a})`;
}

export function rgbToHex(c: Rgb): string {
  const h = (n: number) => n.toString(16).padStart(2, "0");
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

export function hexToRgb(hex: string): Rgb | null {
  const raw = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(raw)) return null;
  return {
    r: parseInt(raw.slice(0, 2), 16),
    g: parseInt(raw.slice(2, 4), 16),
    b: parseInt(raw.slice(4, 6), 16),
  };
}

export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const u = Math.max(0, Math.min(1, t));
  return rgb(
    a.r + (b.r - a.r) * u,
    a.g + (b.g - a.g) * u,
    a.b + (b.b - a.b) * u,
  );
}

export function luminance(c: Rgb): number {
  return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
}

/** Defaults matching the built-in dark theme (for first-time editor). */
export const DEFAULT_PALETTE_DRAFT: ColorPalettePreset = {
  enabled: false,
  accent: rgb(76, 194, 255),
  background: rgb(17, 17, 17),
  text: rgb(243, 242, 241),
  panel: rgb(37, 36, 35),
  sidebar: rgb(31, 31, 31),
};

export function clearColorPalette(): void {
  const root = document.documentElement;
  for (const key of PALETTE_VARS) {
    root.style.removeProperty(key);
  }
}

export function applyColorPalette(preset: ColorPalettePreset | null | undefined): void {
  if (!preset?.enabled) {
    clearColorPalette();
    return;
  }

  const root = document.documentElement;
  const { accent, background, text, panel, sidebar } = preset;
  const darkUi = luminance(background) < 0.45;
  const white = rgb(255, 255, 255);
  const black = rgb(0, 0, 0);

  const accentHover = mixRgb(accent, white, darkUi ? 0.22 : 0.12);
  const accentSoft = mixRgb(accent, background, darkUi ? 0.82 : 0.78);
  const planInk = mixRgb(accent, text, 0.35);
  const muted = mixRgb(text, background, 0.42);
  const line = darkUi ? rgbToRgba(white, 0.08) : rgbToRgba(black, 0.12);
  const hover = darkUi ? rgbToRgba(white, 0.04) : rgbToRgba(black, 0.04);
  const check = darkUi ? rgbToRgba(white, 0.28) : rgbToRgba(black, 0.28);
  const hour = mixRgb(panel, text, darkUi ? 0.18 : 0.28);
  const tlLine = mixRgb(panel, text, darkUi ? 0.28 : 0.36);
  const tlMinor = mixRgb(panel, text, darkUi ? 0.12 : 0.2);

  root.style.setProperty("--bg", rgbToCss(background));
  root.style.setProperty("--bg-mid", rgbToCss(background));
  root.style.setProperty("--bg-deep", rgbToCss(background));
  root.style.setProperty("--ink", rgbToCss(text));
  root.style.setProperty("--ink-muted", rgbToCss(muted));
  root.style.setProperty("--panel", rgbToCss(panel));
  root.style.setProperty("--panel-solid", rgbToCss(panel));
  root.style.setProperty("--sidebar", rgbToCss(sidebar));
  root.style.setProperty("--accent", rgbToCss(accent));
  root.style.setProperty("--accent-hover", rgbToCss(accentHover));
  root.style.setProperty("--accent-soft", rgbToCss(accentSoft));
  root.style.setProperty("--accent-tint", rgbToRgba(accent, darkUi ? 0.14 : 0.08));
  root.style.setProperty("--plan", rgbToCss(accent));
  root.style.setProperty("--plan-hover", rgbToCss(accentHover));
  root.style.setProperty("--plan-soft", rgbToCss(accentSoft));
  root.style.setProperty("--plan-ink", rgbToCss(planInk));
  root.style.setProperty("--plan-tint", rgbToRgba(accent, darkUi ? 0.14 : 0.12));
  root.style.setProperty("--focus-ring", rgbToRgba(accent, darkUi ? 0.35 : 0.2));
  root.style.setProperty("--line", line);
  root.style.setProperty("--hover", hover);
  root.style.setProperty("--check-border", check);
  root.style.setProperty("--hour-line", rgbToCss(hour));
  root.style.setProperty("--timeline-bg", rgbToCss(panel));
  root.style.setProperty("--timeline-line", rgbToCss(tlLine));
  root.style.setProperty("--timeline-line-minor", rgbToCss(tlMinor));
}
