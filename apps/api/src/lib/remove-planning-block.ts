import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { planningBlocks, reminders } from "../db/schema.js";
import { deletePlanningBlockFromGoogle } from "../services/google-sync.js";

export async function removePlanningBlockById(blockId: string) {
  await deletePlanningBlockFromGoogle(blockId);
  db.delete(reminders).where(eq(reminders.planningBlockId, blockId)).run();
  db.delete(planningBlocks).where(eq(planningBlocks.id, blockId)).run();
}

/** Drop leftover calendar segments when the whole task is marked done. */
export async function removeLeftoverScheduledBlocks(taskId: string) {
  const leftovers = db
    .select()
    .from(planningBlocks)
    .where(eq(planningBlocks.taskId, taskId))
    .all()
    .filter((block) => block.status === "scheduled");
  for (const block of leftovers) {
    await removePlanningBlockById(block.id);
  }
}
