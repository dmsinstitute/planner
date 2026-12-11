import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import { addDays, sameDay, startOfWeek } from "../lib/timeline";

type Props = {
  value: Date;
  onChange: (day: Date) => void;
  /** Compact trigger label (phone toolbars). */
  compact?: boolean;
};

const PANEL_WIDTH = 288;

/**
 * Toolbar date button that opens a mini month grid for jumping between days.
 * Panel is portaled + fixed so it is not clipped by page overflow.
 */
export default function MiniCalendarPopover({
  value,
  onChange,
  compact = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const [monthCursor, setMonthCursor] = useState(
    () => new Date(value.getFullYear(), value.getMonth(), 1),
  );
  const [panelStyle, setPanelStyle] = useState<CSSProperties>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setMonthCursor(new Date(value.getFullYear(), value.getMonth(), 1));
  }, [open, value]);

  useLayoutEffect(() => {
    if (!open) return;

    function place() {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const width = Math.min(PANEL_WIDTH, window.innerWidth - 24);
      const pad = 12;
      // Prefer aligning the panel’s right edge to the trigger (toolbar is top-right).
      let left = rect.right - width;
      if (left < pad) left = pad;
      if (left + width > window.innerWidth - pad) {
        left = Math.max(pad, window.innerWidth - pad - width);
      }
      let top = rect.bottom + 6;
      const panelH = panelRef.current?.offsetHeight ?? 320;
      if (top + panelH > window.innerHeight - pad) {
        top = Math.max(pad, rect.top - 6 - panelH);
      }
      setPanelStyle({
        position: "fixed",
        top,
        left,
        width,
        zIndex: 80,
      });
    }

    place();
    // Re-measure after paint once content height is known.
    const raf = requestAnimationFrame(place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, monthCursor]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent | PointerEvent) {
      const t = e.target as Node;
      if (rootRef.current?.contains(t)) return;
      if (panelRef.current?.contains(t)) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const weekdayLabels = useMemo(() => {
    const start = startOfWeek(new Date());
    return Array.from({ length: 7 }, (_, i) =>
      addDays(start, i).toLocaleDateString(undefined, { weekday: "narrow" }),
    );
  }, []);

  const cells = useMemo(() => {
    const first = new Date(monthCursor.getFullYear(), monthCursor.getMonth(), 1);
    const start = startOfWeek(first);
    return Array.from({ length: 42 }, (_, i) => addDays(start, i));
  }, [monthCursor]);

  const today = useMemo(() => {
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return t;
  }, []);

  const selected = useMemo(() => {
    const d = new Date(value);
    d.setHours(0, 0, 0, 0);
    return d;
  }, [value]);

  const triggerLabel = value.toLocaleDateString(undefined, {
    weekday: compact ? "short" : "short",
    month: "short",
    day: "numeric",
  });

  const panel = open ? (
    <div
      ref={panelRef}
      className="event-mini-cal mini-cal-pop-panel"
      role="dialog"
      aria-label="Choose a date"
      style={panelStyle}
    >
      <div className="event-mini-cal-head">
        <button
          type="button"
          className="btn secondary"
          aria-label="Previous month"
          onClick={() =>
            setMonthCursor(
              new Date(
                monthCursor.getFullYear(),
                monthCursor.getMonth() - 1,
                1,
              ),
            )
          }
        >
          ←
        </button>
        <div className="event-mini-cal-title">
          {monthCursor.toLocaleDateString(undefined, {
            month: "long",
            year: "numeric",
          })}
        </div>
        <button
          type="button"
          className="btn secondary"
          aria-label="Next month"
          onClick={() =>
            setMonthCursor(
              new Date(
                monthCursor.getFullYear(),
                monthCursor.getMonth() + 1,
                1,
              ),
            )
          }
        >
          →
        </button>
      </div>
      <div className="event-mini-cal-grid">
        {weekdayLabels.map((w, i) => (
          <div className="event-mini-wd" key={`${w}-${i}`}>
            {w}
          </div>
        ))}
        {cells.map((day) => {
          const inMonth = day.getMonth() === monthCursor.getMonth();
          const isSelected = sameDay(day, selected);
          const isToday = sameDay(day, today);
          return (
            <button
              type="button"
              key={day.toISOString()}
              className={`event-mini-day${inMonth ? "" : " outside"}${isSelected ? " selected" : ""}${isToday ? " today" : ""}`}
              onClick={() => {
                const next = new Date(day);
                next.setHours(0, 0, 0, 0);
                onChange(next);
                setOpen(false);
              }}
            >
              {day.getDate()}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="btn ghost event-mini-today"
        onClick={() => {
          const t = new Date();
          t.setHours(0, 0, 0, 0);
          onChange(t);
          setMonthCursor(new Date(t.getFullYear(), t.getMonth(), 1));
          setOpen(false);
        }}
      >
        Today
      </button>
    </div>
  ) : null;

  return (
    <div className="mini-cal-pop" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`btn secondary mini-cal-trigger${open ? " on" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Jump to date"
        onClick={() => setOpen((v) => !v)}
      >
        {triggerLabel}
      </button>
      {panel && createPortal(panel, document.body)}
    </div>
  );
}
