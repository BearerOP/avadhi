// The API, the pusher and one worker in a single process.
//
// Free hosting gives one always-on service at most, so this file starts all
// three together. Each is still its own app and runs alone with `bun index.ts`
// from its folder. Run this one from the repository root: `bun server.ts`.

// One process means one worker, so it can name itself.
process.env.WORKER_ID ||= "worker-1";
process.env.REGION_ID ||= "default";

await import("./apps/api/index.ts");
await import("./apps/pusher/index.ts");
await import("./apps/worker/index.ts");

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
