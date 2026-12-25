import { runCheck, specOf } from "checker";
import { Turns } from "checker/turns";
import { xAckBulk, xReadGroup } from "redis-be/client";
import { beginClaim, LOST_AFTER_MS, recordCheck, releaseClaim, giveBackClaims, type Claim } from "store/checks";
import { prismaClient } from "store/client";

const WORKER_ID = Bun.env.WORKER_ID!;
const REGION_ID = Bun.env.REGION_ID!;
if (!REGION_ID) throw new Error("REGION_ID is not set");
if (!WORKER_ID) throw new Error("WORKER_ID is not set");

const API_BASE_URL = Bun.env.API_BASE_URL || `http://localhost:${Bun.env.PORT || 8000}`;
// Shared with the API, which refuses reports that do not carry it.
const NOTIFY_SECRET = Bun.env.NOTIFY_SECRET || "";
// How many checks run at once. One that waits for its site takes almost no
// processor time, so there can be many; no organization gets all of them.
const AT_ONCE = Number(Bun.env.CHECKS_AT_ONCE) || 20;
// The start is what takes work (the TLS handshake above all). Started together
// on a small processor, checks would wait on each other, and that waiting would
// be measured as the site's.
const START_GAP_MS = 50;
// How long to wait before asking Redis again when nothing is queued.
const IDLE_WAIT_MS = 2_000;

// Tells the API that a monitor went down or came back. The API keeps the
// incidents and sends the alerts; a failure here must not stop the checks, and
// the next check reports the same thing again.
async function report(body: { websiteId: string; event: "down" | "up"; cause?: string | null; statusCode?: number | null; since?: Date | null }) {
  try {
    const response = await fetch(`${API_BASE_URL}/api/v1/incident/report`, {
      method: "POST",
      // It can outlast a slow mail server.
      signal: AbortSignal.timeout(45_000),
      headers: { "content-type": "application/json", "x-notify-secret": NOTIFY_SECRET },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  } catch (error: any) {
    console.error(`Reporting monitor ${body.websiteId} failed:`, error?.message);
  }
}

const turns = new Turns<Claim>(AT_ONCE);
let starting = false;
// Told to stop: nothing new is read or begun.
let stopping = false;
let wake = () => {};
const stopped = new Promise<void>((resolve) => (wake = resolve));
// The claims of running checks were let go: their results no longer count.
let over = false;
/** Settles when every claim that is being renewed has its new time. */
let beginning: Promise<unknown> = Promise.resolve();

async function check(claim: Claim) {
  const { id } = claim;
  const begun = beginClaim(claim);
  // Without the results: they would hold every one before them.
  beginning = Promise.allSettled([beginning, begun]).then(() => {});
  // Let go or queued again while it waited: another one checks it.
  if (!(await begun) || stopping) return;

  const monitor = await prismaClient.website.findUnique({ where: { id }, include: { project: { select: { pausedAt: true } } } });
  // Removed or paused since it was queued.
  if (!monitor || monitor.pausedAt || monitor.project?.pausedAt) return;

  // Secrets that do not open are our problem and not the site's: no result.
  const spec = specOf(monitor);
  const at = new Date();
  const result = await runCheck(spec);
  // Another one may have taken it over, and it would count twice.
  if (over || Date.now() - claim.queuedAt.getTime() >= LOST_AFTER_MS) return;
  const standing = await recordCheck({ ...result, websiteId: id, regionId: REGION_ID, at });

  if (standing?.down) void report({ websiteId: id, event: "down", cause: result.cause, statusCode: result.statusCode, since: standing.failingSince });
  else if (standing?.recovered) void report({ websiteId: id, event: "up" });
}

/** Starts the checks whose turn it is, one after the other. */
function startNext() {
  if (starting || stopping) return;
  const claim = turns.next();
  if (!claim) return;
  starting = true;
  setTimeout(() => {
    starting = false;
    startNext();
  }, START_GAP_MS);

  void check(claim)
    .catch((error) => console.error(`Checking monitor ${claim.id} failed:`, error))
    .then(() => releaseClaim(claim))
    .catch((error) => console.error(`Releasing monitor ${claim.id} failed:`, error))
    .finally(() => {
      turns.done(claim);
      startNext();
    });
}

async function main() {
  await prismaClient.region.upsert({ where: { id: REGION_ID }, update: {}, create: { id: REGION_ID, name: REGION_ID } });

  while (!stopping) {
    try {
      const messages = (await xReadGroup(REGION_ID, WORKER_ID)) ?? [];
      if (messages.length === 0) {
        await Promise.race([Bun.sleep(IDLE_WAIT_MS), stopped]);
        continue;
      }
      // Taken off the queue at once, and never held back there by a slow site: a
      // check that is lost is queued again after a few minutes, and one that is
      // done twice would count twice.
      await xAckBulk(REGION_ID, messages.map(({ id }) => id));

      for (const { message } of messages) turns.add({ id: message.id, org: message.org, queuedAt: new Date(message.queuedAt) });
      startNext();
    } catch (error) {
      // Redis or the database was unreachable. Keep going.
      console.error("Worker loop error:", error);
      await Promise.race([Bun.sleep(5_000), stopped]);
    }
  }
}

const reading = main().catch((error) => {
  console.error("The worker could not start:", error);
  process.exit(1);
});

/**
 * Lets go of what waits at once, so another process can check it. What is
 * running may finish until `last`, and is let go only then: before that,
 * another process would check the same site at the same time.
 */
export async function stop(last: Promise<unknown> = Promise.resolve()) {
  stopping = true;
  wake();
  // What was just read off the queue still has to arrive. Redis may be away.
  await Promise.race([reading, Bun.sleep(2_000)]);
  await giveBackClaims(turns.clear());
  await last;
  await beginning;
  over = true;
  await giveBackClaims(turns.unfinished());
}

// Inside server.ts, that file ends the process.
if (import.meta.main) {
  process.on("SIGTERM", async () => {
    setTimeout(() => process.exit(0), 10_000);
    await stop().catch((error) => console.error("Releasing the last checks failed:", error));
    process.exit(0);
  });
}
