// The API, the pusher and one worker in a single process.
//
// Free hosting gives one always-on service at most, so this file starts all
// three together. Each is still its own app and runs alone with `bun index.ts`
// from its folder. Run this one from the repository root: `bun server.ts`.

// One process means one worker, so it can name itself.
process.env.WORKER_ID ||= "worker-1";
process.env.REGION_ID ||= "default";

const api = await import("./apps/api/index.ts");

// Render sends SIGTERM on every deploy and ends the process by force after 30
// seconds. The three share it, so this is the only place that exits: once the
// API's messages are on their way and the claims of the checks are let go.
let pusher: typeof import("./apps/pusher/index.ts") | undefined;
let worker: typeof import("./apps/worker/index.ts") | undefined;
let stopping = false;
process.on("SIGTERM", async () => {
  if (stopping) return;
  stopping = true;
  setTimeout(() => process.exit(0), 25_000);
  const sent = api.stop();
  for (const result of await Promise.allSettled([sent, pusher?.stop(), worker?.stop(sent)])) {
    if (result.status === "rejected") console.error("Stopping failed:", result.reason);
  }
  process.exit(0);
});

pusher = await import("./apps/pusher/index.ts");
worker = await import("./apps/worker/index.ts");

// A free Render service is put to sleep after 15 minutes without a request
// from outside, and a sleeping process checks nothing. A request to our own
// public address is such a request, so make one every 10 minutes.
// RENDER_EXTERNAL_URL is set by Render; KEEP_AWAKE_URL does the same elsewhere.
const publicUrl = process.env.KEEP_AWAKE_URL || process.env.RENDER_EXTERNAL_URL;

if (publicUrl) {
  const keepAwake = async () => {
    try {
      await fetch(`${publicUrl}/health`);
    } catch (error: any) {
      console.error("Keep-awake request failed:", error?.message);
    }
  };

  setInterval(keepAwake, 10 * 60 * 1000);
  console.log(`Keep-awake: requesting ${publicUrl}/health every 10 minutes`);
}
