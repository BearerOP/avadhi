import { afterAll, beforeAll, expect, test } from "bun:test";
import { call, cleanUp, db, person, RUN, type Person } from "./setup";

// The pusher, the queue and the worker as they really run, each in a process of
// its own. Needs a throwaway Redis besides the database: TEST_REDIS_URL.
const redis = process.env.TEST_REDIS_URL ?? "";
if (redis && !/[/@](localhost|127\.0\.0\.1)[:/]/.test(redis)) throw new Error("TEST_REDIS_URL has to be on this machine");
const region = `q-${RUN}`;
const started: Bun.Subprocess[] = [];

function start(file: string, more: Record<string, string> = {}) {
  // Everything it reads is given here, and it runs in a folder without a .env.
  const env = { PATH: process.env.PATH!, DATABASE_URL: process.env.DATABASE_URL!, REDIS_URL: redis, SECRETS_KEY: process.env.SECRETS_KEY!, NOTIFY_SECRET: "none", API_BASE_URL: "http://127.0.0.1:1", NODE_ENV: "test", ALLOW_PRIVATE_TARGETS: "1", REGION_ID: region, WORKER_ID: "w", ...more };
  const child = Bun.spawn([process.execPath, `${import.meta.dir}/../../../${file}`], { cwd: import.meta.dir, env, stdout: "ignore", stderr: "ignore" });
  started.push(child);
  return child;
}
const pusher = "apps/pusher/index.ts";
const worker = "apps/worker/index.ts";

async function until(what: () => Promise<boolean>, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (await what()) return true;
  return false;
}

const asked: string[] = [];
const site = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(request) {
    const { pathname } = new URL(request.url);
    asked.push(pathname);
    if (pathname.startsWith("/hang")) await Bun.sleep(60_000);
    return new Response("ok");
  },
});

process.env.REDIS_URL = redis;
const queue = redis ? await import("../../../packages/redis-be/index") : null!;

let owner: Person;
let other: Person;
beforeAll(async () => {
  [owner, other] = [await person("queue"), await person("queue-other")];
});
afterAll(async () => {
  for (const process of started) process.kill();
  await Promise.all(started.map((process) => process.exited));
  site.stop(true);
  await queue?.client.quit();
  await cleanUp();
  await db.region.deleteMany({ where: { id: region } });
});

test.skipIf(!redis)("every check ends with its monitor free to be queued, and hanging sites hold up nobody else", async () => {
  const add = async (who: Person, org: string, path: string) =>
    (await call(who, "POST", "/website", { name: path, org, url: `http://127.0.0.1:${site.port}${path}`, timeoutSeconds: 5 })).data.id as string;
  const [mine, theirs] = [(await call(owner, "POST", "/org", { name: "Queue" })).data.slug, (await call(other, "POST", "/org", { name: "Queue other" })).data.slug];
  const hanging = await Promise.all(Array.from({ length: 30 }, (_, n) => add(owner, mine, `/hang${n}`)));
  const [fine, broken, paused] = [await add(other, theirs, "/fine"), await add(other, theirs, "/broken"), await add(other, theirs, "/paused")];
  const read = (id: string) => db.website.findUniqueOrThrow({ where: { id } });
  const checks = (id: string) => db.websiteTick.count({ where: { website_id: id } });

  // Its password does not open, so its check throws.
  await db.website.update({ where: { id: broken }, data: { authUser: "ann", authSecret: "v1.not.a.secret" } });
  // Left by a process that is gone: some lost, one still in the queue. And one
  // that is not in the queue, so somebody may be running it.
  const left = new Date();
  await db.website.updateMany({ data: { queuedAt: left, nextCheckAt: new Date(Date.now() + 3_600_000) } });
  await db.website.updateMany({ where: { id: { in: hanging } }, data: { nextCheckAt: new Date(0), queuedAt: new Date(Date.now() - 150_000) } });
  await queue.xAddBulk([{ id: fine, org: "other", queuedAt: left.toISOString() }]);
  start(pusher);
  expect(await until(async () => (await read(fine)).queuedAt?.getTime() !== left.getTime())).toBe(true);
  expect((await read(paused)).queuedAt).toEqual(left);
  start(worker, { CHECKS_AT_ONCE: "6" });
  expect(await until(async () => asked.filter((path) => path.startsWith("/hang")).length >= 4)).toBe(true);

  // The one from the queue was due again at once, not an hour later.
  expect(await until(async () => (await checks(fine)) === 1)).toBe(true);

  // Two of the six places were kept for others, so these do not wait.
  const queuedAt = new Date();
  await db.website.updateMany({ where: { id: { in: [fine, broken, paused] } }, data: { queuedAt } });
  await db.website.update({ where: { id: paused }, data: { pausedAt: new Date() } });
  await queue.xAddBulk([broken, paused, "removed", fine].map((id) => ({ id, org: "other", queuedAt: queuedAt.toISOString() })));
  expect(await until(async () => (await checks(fine)) === 2, 4_000)).toBe(true);
  expect(await until(async () => (await db.website.count({ where: { id: { in: [fine, broken, paused] }, queuedAt: { not: null } } })) === 0, 2_000)).toBe(true);
  expect([await checks(broken), await checks(paused), asked.includes("/broken")]).toEqual([0, 0, false]);

  // The ones that time out are freed too.
  expect(await until(async () => (await db.website.count({ where: { id: { in: hanging }, queuedAt: null } })) >= 4)).toBe(true);
}, 60_000);

test.skipIf(!redis)("told to stop, it ends in time and leaves every monitor free", async () => {
  for (const process of started) process.kill();
  await Promise.all(started.map((process) => process.exited));
  const org = (await call(owner, "POST", "/org", { name: "Stopping" })).data.slug;
  const ids = await Promise.all(
    Array.from({ length: 12 }, async (_, n) => (await call(owner, "POST", "/website", { name: `S${n}`, org, url: `http://127.0.0.1:${site.port}/hang-stop${n}`, timeoutSeconds: 30 })).data.id as string)
  );
  const claimed = () => db.website.count({ where: { id: { in: ids }, queuedAt: { not: null } } });

  // The worker on its own, and all three in one process.
  for (const files of [[pusher, worker], ["server.ts"]]) {
    asked.length = 0;
    await db.website.updateMany({ data: { queuedAt: null, nextCheckAt: new Date(Date.now() + 3_600_000) } });
    await db.website.updateMany({ where: { id: { in: ids } }, data: { nextCheckAt: new Date(0) } });
    const free = Bun.serve({ port: 0, fetch: () => new Response() });
    const PORT = String(free.port);
    await free.stop(true);
    const children = files.map((file) => start(file, { CHECKS_AT_ONCE: "6", PORT }));
    expect(await until(async () => asked.length === 4 && (await claimed()) === 12)).toBe(true);

    const from = Date.now();
    for (const child of children) child.kill("SIGTERM");
    expect(await Promise.all(children.map((child) => child.exited))).toEqual(children.map(() => 0));
    expect(Date.now() - from).toBeLessThan(5_000);
    expect([await claimed(), await db.websiteTick.count({ where: { website_id: { in: ids } } })]).toEqual([0, 0]);
    // What was cut off is not left until its next time.
    expect(await db.website.count({ where: { id: { in: ids }, nextCheckAt: { lte: new Date() } } })).toBe(12);
  }
}, 60_000);
