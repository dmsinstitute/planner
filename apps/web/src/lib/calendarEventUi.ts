import type { CalendarEvent } from "@dms/shared";

/** Google descriptions are often HTML — show plain text in UI. */
export function plainEventText(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const MEETING_URL_RE =
  /https?:\/\/(?:meet\.google\.com\/[^\s<>"']+|[\w.-]*zoom\.us\/[^\s<>"']+|teams\.microsoft\.com\/[^\s<>"']+|teams\.live\.com\/[^\s<>"']+)/i;

function normalizeMeetingUrl(url: string): string {
  return url.replace(/[),.;]+$/g, "").replace(/\/+$/, "").toLowerCase();
}

function meetingUrlCore(url: string): string | null {
  try {
    const u = new URL(url);
    return `${u.hostname}${u.pathname}`.replace(/\/+$/, "").toLowerCase();
  } catch {
    return null;
  }
}

/** Only http(s) links are clickable — event text can come from anyone who invites you. */
function safeWebUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const u = url.trim();
  return /^https?:\/\//i.test(u) ? u : null;
}

export function eventMeetingUrl(
  ev: Pick<CalendarEvent, "meetingUrl" | "description" | "location">,
): string | null {
  const direct = safeWebUrl(ev.meetingUrl);
  if (direct) return direct;
  for (const raw of [ev.location, plainEventText(ev.description)]) {
    if (!raw) continue;
    const match = raw.match(MEETING_URL_RE);
    const found = safeWebUrl(match?.[0]?.replace(/[),.;]+$/g, ""));
    if (found) return found;
  }
  return null;
}

/** True when Join should also show the URL text (description has no join link). */
export function shouldShowMeetingUrlText(
  ev: Pick<CalendarEvent, "meetingUrl" | "description" | "location">,
  meetUrl: string | null = eventMeetingUrl(ev),
): boolean {
  if (!meetUrl) return false;
  const desc = plainEventText(ev.description);
  if (!desc) return true;
  const target = normalizeMeetingUrl(meetUrl);
  const targetCore = meetingUrlCore(meetUrl);
  if (desc.toLowerCase().includes(target)) return false;
  if (targetCore && desc.toLowerCase().includes(targetCore)) return false;
  for (const match of desc.matchAll(
    new RegExp(MEETING_URL_RE.source, "gi"),
  )) {
    const found = match[0]?.replace(/[),.;]+$/g, "");
    if (!found) continue;
    if (normalizeMeetingUrl(found) === target) return false;
    const foundCore = meetingUrlCore(found);
    if (targetCore && foundCore && foundCore === targetCore) return false;
  }
  return true;
}

export function eventTooltip(ev: CalendarEvent): string {
  const desc = plainEventText(ev.description);
  const meet = eventMeetingUrl(ev);
  const parts = [ev.title];
  if (meet && shouldShowMeetingUrlText(ev, meet)) parts.push(`Join: ${meet}`);
  if (desc) parts.push(desc);
  return parts.join("\n\n");
}
