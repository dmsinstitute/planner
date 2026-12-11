import { useNow } from "../hooks/useNow";
import { useTimeFormat } from "../hooks/useTimeFormat";
import {
  dateToMinutes,
  formatTimeShort,
  minutesToY,
  sameDay,
} from "../lib/timeline";

type Props = {
  day: Date;
  hourH: number;
};

/** Horizontal “now” marker on today’s day/week column. */
export default function NowLine({ day, hourH }: Props) {
  const now = useNow();
  const [timeFormat] = useTimeFormat();
  if (!sameDay(now, day)) return null;

  const top = minutesToY(dateToMinutes(now), hourH);
  return (
    <div
      className="now-line"
      style={{ top }}
      aria-hidden
      title={formatTimeShort(now, timeFormat)}
    >
      <span className="now-line-dot" />
    </div>
  );
}
