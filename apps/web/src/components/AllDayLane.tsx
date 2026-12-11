import type { CalendarEvent } from "@dms/shared";
import { eventMeetingUrl, eventTooltip } from "../lib/calendarEventUi";

type Props = {
  /** Same column template as week-head / hour grid (gutter + day cols). */
  gridTemplateColumns: string;
  days: Date[];
  eventsByDay: CalendarEvent[][];
  onSelect: (ev: CalendarEvent) => void;
  /** Optional compact label in the gutter. */
  showLabel?: boolean;
};

/**
 * Google Calendar–style all-day lane: chips above the timed hour grid.
 */
export default function AllDayLane({
  gridTemplateColumns,
  days,
  eventsByDay,
  onSelect,
  showLabel = true,
}: Props) {
  const any = eventsByDay.some((list) => list.length > 0);
  if (!any) return null;

  return (
    <div
      className="all-day-lane"
      style={{ gridTemplateColumns }}
      role="region"
      aria-label="All-day events"
    >
      <div className="all-day-gutter">
        {showLabel ? <span className="all-day-gutter-label">All day</span> : null}
      </div>
      {days.map((day, i) => (
        <div
          key={day.toISOString()}
          className="all-day-cell"
          data-all-day={day.toISOString().slice(0, 10)}
        >
          {eventsByDay[i]?.map((ev) => {
            const meet = eventMeetingUrl(ev);
            return (
              <button
                key={ev.id}
                type="button"
                className={`all-day-chip${meet ? " has-meet" : ""}`}
                title={eventTooltip(ev)}
                onClick={() => onSelect(ev)}
              >
                <span className="all-day-chip-title">{ev.title}</span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
