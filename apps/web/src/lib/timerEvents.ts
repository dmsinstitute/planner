/** Fired after a task timer starts or stops so the nav chip can refresh immediately. */
export const TIMER_CHANGED_EVENT = "dms-timer-changed";
/** Fired after Work Mode start / pause / resume / stop / edits. */
export const WORK_CHANGED_EVENT = "dms-work-changed";

export function emitTimerChanged() {
  window.dispatchEvent(new Event(TIMER_CHANGED_EVENT));
}

export function emitWorkChanged() {
  window.dispatchEvent(new Event(WORK_CHANGED_EVENT));
  emitTimerChanged();
}
