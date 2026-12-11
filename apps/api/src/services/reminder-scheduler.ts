import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import {
  pendingNotifications,
  reminders,
  tasks,
} from "../db/schema.js";
import { id, nowIso } from "../util.js";
import { sendPushToUser } from "./web-push.js";

/** Re-check at least this often so a long sleep cannot drift past due time. */
const MAX_SLEEP_MS = 60_000;

function effectiveFireAt(r: {
  fireAt: string;
  snoozedUntil: string | null;
}): string {
  const snoozed = r.snoozedUntil?.trim();
  return snoozed || r.fireAt;
}

let timer: ReturnType<typeof setTimeout> | null = null;
let ticking = false;

function msUntilNextReminder(nowMs = Date.now()): number {
  let soonest = Infinity;
  for (const rem of db.select().from(reminders).all()) {
    if (rem.deliveredAt) continue;
    const when = Date.parse(effectiveFireAt(rem));
    if (!Number.isFinite(when)) continue;
    if (when <= nowMs) return 0;
    soonest = Math.min(soonest, when);
  }
  if (!Number.isFinite(soonest)) return MAX_SLEEP_MS;
  return Math.min(soonest - nowMs, MAX_SLEEP_MS);
}

function arm() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void tick(), msUntilNextReminder());
}

async function tick() {
  if (ticking) return;
  ticking = true;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  try {
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const due = db
      .select()
      .from(reminders)
      .all()
      .filter((r) => {
        if (r.deliveredAt) return false;
        const when = Date.parse(effectiveFireAt(r));
        return Number.isFinite(when) && when <= nowMs;
      });

    for (const rem of due) {
      let title = "Reminder";
      let body = rem.title?.trim() || "Something is due";
      let href = rem.objectType === "standalone" ? "/reminders" : "/planner";

      if (rem.taskId) {
        const task = db
          .select()
          .from(tasks)
          .where(eq(tasks.id, rem.taskId))
          .get();
        if (task) {
          title = "Upcoming";
          body =
            rem.minutesBefore > 0
              ? `${task.title} — starts in ${rem.minutesBefore} min`
              : task.title;
          href = "/planner";
        }
      } else if (rem.objectType === "planning_block" && rem.planningBlockId) {
        title = "Upcoming";
      } else if (rem.title?.trim()) {
        title = "Reminder";
        body = rem.title.trim();
      }

      const notifId = id("notif");
      db.insert(pendingNotifications)
        .values({
          id: notifId,
          userId: rem.userId,
          reminderId: rem.id,
          title,
          body,
          href,
          deliveredAt: null,
          createdAt: now,
        })
        .run();

      db.update(reminders)
        .set({ deliveredAt: now, updatedAt: now })
        .where(eq(reminders.id, rem.id))
        .run();

      await sendPushToUser(rem.userId, {
        title,
        body,
        href,
        notificationId: notifId,
      });
    }
  } catch (err) {
    console.error("Reminder scheduler error", err);
  } finally {
    ticking = false;
    arm();
  }
}

/** Re-arm after a reminder is created or rescheduled so a 10s test is not stuck behind a poll interval. */
export function kickReminderScheduler() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (!ticking) void tick();
}

/**
 * In-process reminder scheduler: pending_notifications + Web Push.
 * Wakes at the next fireAt instead of a fixed interval.
 */
export function startReminderScheduler() {
  void tick();
}
