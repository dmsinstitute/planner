/** Outcome of a press or drag on the mobile quick-add FAB. */
export type QuickAddFabAction = "task" | "reminder";

/** Movement below this (px) is a tap, not a direction. */
export const QUICK_ADD_FAB_TAP_PX = 28;

/** Must move at least this far upward (px) to count as an “up” drag. */
export const QUICK_ADD_FAB_UP_PX = 16;

/** Horizontal slack (px) before left vs right is decided. */
export const QUICK_ADD_FAB_SIDE_PX = 8;

/**
 * Map a finger offset from the FAB (screen space: +x right, +y down)
 * to task (up-right), reminder (up-left), or a tap (task).
 * Down / sideways-only drags cancel (`null`).
 */
export function resolveQuickAddFabGesture(
  dx: number,
  dy: number,
): QuickAddFabAction | null {
  const dist = Math.hypot(dx, dy);
  if (dist < QUICK_ADD_FAB_TAP_PX) return "task";
  const up = -dy;
  if (up < QUICK_ADD_FAB_UP_PX) return null;
  if (dx < -QUICK_ADD_FAB_SIDE_PX) return "reminder";
  return "task";
}

/** Live highlight while dragging. Taps (no travel) highlight nothing. */
export function hoverQuickAddFabGesture(
  dx: number,
  dy: number,
): QuickAddFabAction | null {
  const dist = Math.hypot(dx, dy);
  if (dist < QUICK_ADD_FAB_TAP_PX) return null;
  return resolveQuickAddFabGesture(dx, dy);
}
