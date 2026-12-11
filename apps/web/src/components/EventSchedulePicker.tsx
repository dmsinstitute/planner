import { useMemo, useState } from "react";
import { useTimeFormat } from "../hooks/useTimeFormat";
import { addDays, formatTimeShort, sameDay, startOfWeek } from "../lib/timeline";

export type EventScheduleValue = {
  /** Local calendar date YYYY-MM-DD */
  date: string;
  /** HH:mm */
  startTime: string;
  /** HH:mm */
  endTime: string;
};

type Props = {
  value: EventScheduleValue;
  onChange: (next: EventScheduleValue) => void;
};

function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
}

function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatChipDate(ymd: string): string {
  const d = parseYmd(ymd);
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function formatChipTime(
  hhmm: string,
  format: "12h" | "24h" = "24h",
): string {
  if (hhmm === "24:00" || hhmm === "24:00:00") {
    return format === "12h" ? "12:00 AM" : "24:00";
  }
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date();
  d.setHours(h ?? 0, m ?? 0, 0, 0);
  return formatTimeShort(d, format);
}

const START_TIME_OPTIONS: string[] = (() => {
  const out: string[] = [];
  for (let mins = 0; mins < 24 * 60; mins += 15) {
    const h = String(Math.floor(mins / 60)).padStart(2, "0");
    const m = String(mins % 60).padStart(2, "0");
    out.push(`${h}:${m}`);
  }
  return out;
})();

/** End times include 24:00 (midnight next day) so 11pm–12am is valid. */
const END_TIME_OPTIONS: string[] = [...START_TIME_OPTIONS, "24:00"];

/** Google Calendar–style date chip + mini month grid + time selects. */
export default function EventSchedulePicker({ value, onChange }: Props) {
  const [timeFormat] = useTimeFormat();
  const [picking, setPicking] = useState<"date" | "time" | null>("date");
  const selected = parseYmd(value.date);
  const [monthCursor, setMonthCursor] = useState(
    () => new Date(selected.getFullYear(), selected.getMonth(), 1),
  );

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

  return (
    <div className="event-schedule">
      <div className="event-schedule-chips">
        <button
          type="button"
          className={`event-chip${picking === "date" ? " on" : ""}`}
          onClick={() => {
            setMonthCursor(
              new Date(selected.getFullYear(), selected.getMonth(), 1),
            );
            setPicking((p) => (p === "date" ? null : "date"));
          }}
        >
          <span className="event-chip-ico" aria-hidden>
            📅
          </span>
          <span>{formatChipDate(value.date)}</span>
        </button>
        <button
          type="button"
          className={`event-chip${picking === "time" ? " on" : ""}`}
          onClick={() => setPicking((p) => (p === "time" ? null : "time"))}
        >
          <span className="event-chip-ico" aria-hidden>
            🕒
          </span>
          <span>
            {formatChipTime(value.startTime, timeFormat)} –{" "}
            {formatChipTime(value.endTime, timeFormat)}
          </span>
        </button>
      </div>

      {picking === "date" && (
        <div className="event-mini-cal" role="dialog" aria-label="Pick a date">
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
                    onChange({ ...value, date: toYmd(day) });
                    setPicking(null);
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
              onChange({ ...value, date: toYmd(t) });
              setMonthCursor(new Date(t.getFullYear(), t.getMonth(), 1));
              setPicking(null);
            }}
          >
            Today
          </button>
        </div>
      )}

      {picking === "time" && (
        <div className="event-time-pick" role="dialog" aria-label="Pick times">
          <label className="field">
            <span>Start</span>
            <select
              className="select"
              value={value.startTime}
              onChange={(e) => {
                const startTime = e.target.value;
                let endTime = value.endTime;
                if (endTime !== "24:00" && endTime <= startTime) {
                  const [h, m] = startTime.split(":").map(Number);
                  const next = h! * 60 + m! + 60;
                  endTime =
                    next >= 24 * 60
                      ? "24:00"
                      : `${String(Math.floor(next / 60)).padStart(2, "0")}:${String(next % 60).padStart(2, "0")}`;
                }
                onChange({ ...value, startTime, endTime });
              }}
            >
              {START_TIME_OPTIONS.map((t) => (
                <option key={`s-${t}`} value={t}>
                  {formatChipTime(t, timeFormat)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>End</span>
            <select
              className="select"
              value={value.endTime}
              onChange={(e) => onChange({ ...value, endTime: e.target.value })}
            >
              {END_TIME_OPTIONS.map((t) => (
                <option key={`e-${t}`} value={t}>
                  {formatChipTime(t, timeFormat)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="btn secondary"
            onClick={() => setPicking(null)}
          >
            Done
          </button>
        </div>
      )}
    </div>
  );
}

export function defaultScheduleForDay(day: Date): EventScheduleValue {
  const now = new Date();
  const base = new Date(day);
  base.setHours(0, 0, 0, 0);
  const same =
    base.getFullYear() === now.getFullYear() &&
    base.getMonth() === now.getMonth() &&
    base.getDate() === now.getDate();
  let startHour = same ? now.getHours() + 1 : 10;
  if (startHour > 23) startHour = 23;
  const startTime = `${String(startHour).padStart(2, "0")}:00`;
  const endMins = startHour * 60 + 60;
  const endTime =
    endMins >= 24 * 60
      ? "24:00"
      : `${String(Math.floor(endMins / 60)).padStart(2, "0")}:00`;
  return { date: toYmd(base), startTime, endTime };
}

/** Build local Date from calendar date + HH:mm (avoids ISO string TZ ambiguity). */
export function localDateTime(
  dateYmd: string,
  timeHm: string,
): Date {
  const [y, mo, d] = dateYmd.split("-").map(Number);
  if (timeHm === "24:00" || timeHm === "24:00:00") {
    const next = new Date(y!, (mo ?? 1) - 1, d ?? 1, 0, 0, 0, 0);
    next.setDate(next.getDate() + 1);
    return next;
  }
  const [h, mi] = timeHm.split(":").map(Number);
  return new Date(y!, (mo ?? 1) - 1, d ?? 1, h ?? 0, mi ?? 0, 0, 0);
}

export function scheduleToIso(value: EventScheduleValue): {
  startTime: string;
  endTime: string;
} {
  const start = localDateTime(value.date, value.startTime);
  let end = localDateTime(value.date, value.endTime);
  if (Number.isNaN(start.getTime())) {
    throw new Error("Invalid start date/time");
  }
  if (Number.isNaN(end.getTime()) || end <= start) {
    end = new Date(start.getTime() + 60 * 60 * 1000);
  }
  return { startTime: start.toISOString(), endTime: end.toISOString() };
}
