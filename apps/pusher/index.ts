import { catchUpHours, claimDue, keepHouse } from "store/checks";
import { xAddBulk, xClear } from "redis-be/client";

// Queues every monitor when its time comes. The times are in the database
// (Website.nextCheckAt), so a restart neither forgets nor repeats a check, and
// the worker can bring one forward to make sure of a failure.

const EVERY_MS = 10_000;
const BATCH = 100;
const HOUR_MS = 60 * 60 * 1000;

/** Runs `work` again and again, never twice at once. */
function repeat(name: string, everyMs: number, work: () => Promise<void>) {
  const run = async () => {
    try {
      await work();
    } catch (error) {
      console.error(`${name} failed:`, error);
    }
    setTimeout(run, everyMs);
  };
  return run();
}

// What was queued before a restart is due again soon anyway.
await xClear().catch((error) => console.error("Clearing the queue failed:", error));
await catchUpHours().catch((error) => console.error("Adding up recent hours failed:", error));

void repeat("Queueing", EVERY_MS, async () => {
  const due = await claimDue(BATCH);
  if (due.length > 0) await xAddBulk(due);
});

void repeat("Housekeeping", HOUR_MS, async () => {
  const removed = await keepHouse();
  if (removed > 0) console.log(`Housekeeping: ${removed} old checks removed, kept as hourly sums`);
});
