import { runCheck, specOf } from "checker";
import { xAckBulk, xReadGroup } from "redis-be/client";
import { recordCheck } from "store/checks";
import { prismaClient } from "store/client";

const WORKER_ID = Bun.env.WORKER_ID!;
const REGION_ID = Bun.env.REGION_ID!;
if (!REGION_ID) throw new Error("REGION_ID is not set");
if (!WORKER_ID) throw new Error("WORKER_ID is not set");

const API_BASE_URL = Bun.env.API_BASE_URL || `http://localhost:${Bun.env.PORT || 8000}`;
// Shared with the API, which refuses reports that do not carry it.
const NOTIFY_SECRET = Bun.env.NOTIFY_SECRET || "";
// How many checks run at once. More would wait on each other for the
// processor, and that waiting would be measured as the site's.
const AT_ONCE = Number(Bun.env.CHECKS_AT_ONCE) || 6;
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

async function check(id: string) {
  const monitor = await prismaClient.website.findUnique({ where: { id }, include: { project: { select: { pausedAt: true } } } });
  // Removed or paused since it was queued.
  if (!monitor || monitor.pausedAt || monitor.project?.pausedAt) return;

  // Secrets that do not open are our problem and not the site's: no result.
  const spec = specOf(monitor);
  const at = new Date();
  const result = await runCheck(spec);
  const standing = await recordCheck({ ...result, websiteId: id, regionId: REGION_ID, at });

  if (standing?.down) void report({ websiteId: id, event: "down", cause: result.cause, statusCode: result.statusCode, since: standing.failingSince });
  else if (standing?.recovered) void report({ websiteId: id, event: "up" });
}

const running = new Set<Promise<void>>();

async function main() {
  await prismaClient.region.upsert({ where: { id: REGION_ID }, update: {}, create: { id: REGION_ID, name: REGION_ID } });

  while (true) {
    try {
      const messages = (await xReadGroup(REGION_ID, WORKER_ID)) ?? [];
      if (messages.length === 0) {
        await Bun.sleep(IDLE_WAIT_MS);
        continue;
      }
      // Taken off the queue at once: a check that is lost is due again soon,
      // and one that is done twice would count twice.
      await xAckBulk(REGION_ID, messages.map(({ id }) => id));

      for (const { message } of messages) {
        // One slow site holds up one place, not the queue.
        while (running.size >= AT_ONCE) await Promise.race(running);
        const job: Promise<void> = check(message.id)
          .catch((error) => console.error(`Checking monitor ${message.id} failed:`, error))
          .finally(() => running.delete(job));
        running.add(job);
      }
    } catch (error) {
      // Redis or the database was unreachable. Keep going.
      console.error("Worker loop error:", error);
      await Bun.sleep(5_000);
    }
  }
}

main().catch((error) => {
  console.error("The worker could not start:", error);
  process.exit(1);
});
