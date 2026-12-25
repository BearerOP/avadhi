import { catchUpHours, claimDue, keepHouse, giveBackClaims } from "store/checks";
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

// What was queued before a restart is due again. Only what was in the queue is
// given back: an older process may still be running a check, which then
// has a newer claim. What a process that is gone was running, or an older
// version never let go, counts as lost after LOST_AFTER_MS (store/checks).
await xClear()
  .then((left) => giveBackClaims(left.filter(({ queuedAt }) => queuedAt).map(({ id, queuedAt }) => ({ id, queuedAt: new Date(queuedAt) }))))
  .catch((error) => console.error("Clearing the queue failed:", error));
await catchUpHours().catch((error) => console.error("Adding up recent hours failed:", error));

let stopping = false;
let queueing: Promise<void> = Promise.resolve();

async function queueDue() {
  const due = await claimDue(BATCH);
  try {
    await xAddBulk(due.map(({ id, org, queuedAt }) => ({ id, org, queuedAt: queuedAt.toISOString() })));
  } catch (error) {
    // Not queued after all, so they need not wait until they count as lost.
    await giveBackClaims(due);
    throw error;
  }
}

void repeat("Queueing", EVERY_MS, async () => {
  if (stopping) return;
  await (queueing = queueDue());
});

void repeat("Housekeeping", HOUR_MS, async () => {
  const removed = await keepHouse();
  if (removed > 0) console.log(`Housekeeping: ${removed} old checks removed, kept as hourly sums`);
});

/** Queues nothing more. What is in the queue is left to the next process. */
export async function stop() {
  stopping = true;
  // Its failure is already reported.
  await queueing.catch(() => {});
}

// Inside server.ts, that file ends the process.
if (import.meta.main) {
  process.on("SIGTERM", async () => {
    setTimeout(() => process.exit(0), 10_000);
    await stop();
    process.exit(0);
  });
}
