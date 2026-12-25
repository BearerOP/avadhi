import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { beginClaim, claimDue, keepHouse, percentileOf, pruneChecks, rebuildHours, recordCheck, releaseClaim } from "store/checks";
import { getPublicStatusPage, getServiceDetail, monitorColumns, summarizeServices } from "store/metrics";
import { call, cleanUp, db, mails, person, RUN, type Person } from "./setup";
import { allSent } from "../utils/escalation";

let owner: Person;
let org = "";
const seen: { path: string; auth: string | null; key: string | null }[] = [];
const site = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(request) {
    const url = new URL(request.url);
    seen.push({ path: url.pathname, auth: request.headers.get("authorization"), key: request.headers.get("x-key") });
    return new Response("hello", { status: Number(url.pathname.slice(1)) || 200 });
  },
});
const at = (path = "") => `http://127.0.0.1:${site.port}${path}`;
const add = async (body: object) => call(owner, "POST", "/website", { name: "M", org, ...body });
const HOUR = 3_600_000;
const region = `r-${RUN}`;

beforeAll(async () => {
  owner = await person("monitors");
  org = (await call(owner, "POST", "/org", { name: "Monitors" })).data.slug;
  await db.region.create({ data: { id: region, name: region } });
});
afterAll(async () => {
  site.stop(true);
  await cleanUp();
  await db.region.delete({ where: { id: region } });
});

describe("settings", () => {
  test("each kind is stored the way it is checked", async () => {
    const kinds: [object, object][] = [
      [{ url: "example.com" }, { type: "HTTP", url: "https://example.com", intervalSeconds: 300, failuresToAlert: 2 }],
      [{ type: "KEYWORD", url: "example.com", keyword: " Example " }, { type: "KEYWORD", keyword: "Example" }],
      [{ type: "STATUS", url: "example.com", statuses: "301, 200 200" }, { type: "STATUS", statuses: [200, 301] }],
      [{ type: "TCP", url: "db.example.com", port: 5432 }, { type: "TCP", url: "tcp://db.example.com:5432" }],
      [{ type: "TCP", url: "https://db.example.com:80/x" }, { type: "TCP", url: "tcp://db.example.com:80" }],
      [{ type: "DNS", url: "Example.com", dnsType: "MX", dnsExpected: "mx.example.com" }, { type: "DNS", url: "dns://example.com", dnsType: "MX" }],
    ];
    for (const [body, row] of kinds) {
      const created = await add(body);
      expect([body, created.status]).toEqual([body, 201]);
      expect(await db.website.findUnique({ where: { id: created.data.id } })).toMatchObject(row);
    }
  });

  test("what cannot be checked is refused at its field", async () => {
    const bad: [object, string][] = [
      [{ url: "" }, "url"],
      [{ url: "ftp://example.com" }, "url"],
      [{ type: "PING", url: "example.com" }, "type"],
      [{ type: "KEYWORD", url: "example.com" }, "keyword"],
      [{ type: "KEYWORD", url: "example.com", keyword: "a", method: "HEAD" }, "method"],
      [{ type: "STATUS", url: "example.com", statuses: "200, abc" }, "statuses"],
      [{ type: "TCP", url: "example.com" }, "port"],
      [{ type: "TCP", url: "example.com", port: 70000 }, "port"],
      [{ type: "DNS", url: "1.2.3.4", dnsType: "A" }, "url"],
      [{ type: "DNS", url: "example.com", dnsType: "SOA" }, "dnsType"],
      [{ url: "example.com", intervalSeconds: 5 }, "intervalSeconds"],
      [{ url: "example.com", timeoutSeconds: 99 }, "timeoutSeconds"],
      [{ url: "example.com", headers: [{ name: "Host", value: "x" }] }, "headers"],
      [{ url: "example.com", headers: [{ name: "X", value: "a\r\nB: c" }] }, "headers"],
      [{ url: "example.com", headers: [{ name: "X", value: "1" }, { name: "x", value: "2" }] }, "headers"],
      [{ url: "example.com", auth: { user: "" } }, "authUser"],
    ];
    for (const [body, field] of bad) expect([body, await add(body)]).toMatchObject([body, { status: 400, field }]);
    delete process.env.ALLOW_PRIVATE_TARGETS;
    const inside = await Promise.all(["http://127.0.0.1", "http://169.254.169.254/", "http://localhost"].map((url) => add({ url })));
    const tcp = await add({ type: "TCP", url: "10.0.0.1", port: 22 });
    process.env.ALLOW_PRIVATE_TARGETS = "1";
    expect([...inside, tcp].map((answer) => answer.status)).toEqual([400, 400, 400, 400]);
  });
});

describe("secrets", () => {
  const secret = { auth: { user: "ann", password: "hunter2" }, headers: [{ name: "X-Key", value: "s3cret" }] };

  test("are sent on checks, stored sealed, and never given back", async () => {
    const created = await add({ url: at("/"), ...secret });
    const id = created.data.id;
    const answers = [
      created,
      await call(owner, "GET", `/website/${id}/settings`),
      await call(owner, "GET", `/website/${id}/summary`),
      await call(owner, "GET", `/website/overview?org=${org}`),
      await call(owner, "PATCH", `/website/${id}`, { name: "Renamed" }),
    ];
    const row = await db.website.findUniqueOrThrow({ where: { id } });
    for (const text of [...answers, row].map((entry) => JSON.stringify(entry))) expect(text).not.toMatch(/hunter2|s3cret/);
    for (const answer of answers) expect(JSON.stringify(answer)).not.toContain(row.authSecret!);
    expect(answers[1]!.data).toMatchObject({ auth: { user: "ann", hasPassword: true }, headers: ["X-Key"] });

    // Left out, they are kept.
    const kept = { url: at("/other"), auth: { user: "ann" }, headers: [{ name: "X-Key" }] };
    expect((await call(owner, "PATCH", `/website/${id}`, kept)).status).toBe(200);
    expect(await call(owner, "POST", "/website/test", { id, ...kept })).toMatchObject({ status: 200, data: { up: true } });
    expect(seen.at(-1)).toEqual({ path: "/other", auth: `Basic ${btoa("ann:hunter2")}`, key: "s3cret" });

    // Pointed at another server, they are not.
    const count = seen.length;
    for (const [part, field] of [[{ auth: { user: "ann" } }, "authPassword"], [{ headers: [{ name: "X-Key" }] }, "headers"]] as const) {
      const elsewhere = { url: `http://localhost:${site.port}/steal`, ...part };
      expect(await call(owner, "PATCH", `/website/${id}`, elsewhere)).toMatchObject({ status: 400, field });
      expect(await call(owner, "POST", "/website/test", { id, ...elsewhere })).toMatchObject({ status: 400, field });
    }
    expect(seen.length).toBe(count);

    await call(owner, "PATCH", `/website/${id}`, { url: at("/"), auth: null, headers: [] });
    expect(await db.website.findUnique({ where: { id } })).toMatchObject({ authUser: null, authSecret: null, headers: null, headerNames: [] });
  });

  test("without a key they are refused, and everything else still works", async () => {
    const key = process.env.SECRETS_KEY;
    process.env.SECRETS_KEY = "";
    const [refused, plain] = [await add({ url: at("/"), ...secret }), await add({ url: at("/") })];
    process.env.SECRETS_KEY = key;
    expect([refused.status, plain.status]).toEqual([503, 201]);
  });

  test("a test run says what it found, and there is a limit", async () => {
    const run = (path: string) => call(owner, "POST", "/website/test", { org, url: at(path) });
    expect(await run("/503")).toMatchObject({ status: 200, data: { up: false, cause: "HTTP 503" } });
    let last = 200;
    for (let i = 0; i < 12 && last === 200; i++) last = (await run("/")).status;
    expect(last).toBe(429);
  });
});

describe("a monitor's checks", () => {
  let id = "";
  let project = "";
  const check = (up: boolean, when = new Date(), ms = 100) =>
    recordCheck({ websiteId: id, regionId: region, at: when, up, ms, statusCode: up ? 200 : 500, statusText: "", cause: up ? null : "HTTP 500", phases: { dns: 10, connect: 20, tls: null, wait: 60, transfer: 10 }, certExpiresAt: null });
  const row = () => db.website.findUniqueOrThrow({ where: { id }, select: monitorColumns });
  const state = async () => (await summarizeServices([await row()]))[0]!;
  const report = async (event: string, more = {}) => {
    const answer = await call(null, "POST", "/incident/report", { websiteId: id, event, ...more }, { "x-notify-secret": "test-secret" });
    await allSent();
    return answer;
  };

  beforeEach(async () => {
    const created = await add({ url: at("/"), failuresToAlert: 2, successesToClose: 2 });
    id = created.data.id;
    project = created.data.project_id;
    mails.length = 0;
  });

  test("one failure is made sure of before it is an outage", async () => {
    await db.website.update({ where: { id }, data: { nextCheckAt: new Date(Date.now() + 300_000) } });
    const first = new Date(Date.now() - 40_000);
    expect(await check(false, first)).toMatchObject({ down: false });
    expect(await state()).toMatchObject({ status: "up", confirming: true });
    const soon = (await db.website.findUniqueOrThrow({ where: { id } })).nextCheckAt.getTime() - Date.now();
    expect(soon).toBeGreaterThan(25_000);
    expect(soon).toBeLessThan(31_000);

    const second = await check(false);
    expect(second).toEqual({ down: true, recovered: false, failingSince: first });
    await report("down", { cause: "HTTP 500", since: first.toISOString() });
    expect(mails.length).toBe(1);
    expect((await db.incident.findFirst({ where: { website_id: id } }))!.startedAt).toEqual(first);
    expect(await state()).toMatchObject({ status: "down", confirming: false, incidents30d: 1 });

    // Two good ones are needed to call it over.
    expect(await check(true)).toMatchObject({ recovered: false });
    expect((await state()).status).toBe("down");
    expect(await check(true)).toMatchObject({ recovered: true });
    await report("up");
    expect(mails.length).toBe(2);
    expect((await state()).status).toBe("up");
  });

  test("a blip alerts nobody", async () => {
    await check(false);
    expect(await check(true)).toEqual({ down: false, recovered: false, failingSince: null });
    expect(await check(false)).toMatchObject({ down: false });
    expect(await db.incident.count({ where: { website_id: id } })).toBe(0);
  });

  test("pausing closes what is open and says nothing", async () => {
    await check(false);
    await check(false);
    await report("down");
    mails.length = 0;
    // Due, and its last check is over.
    const due = () => db.website.update({ where: { id }, data: { nextCheckAt: new Date(0), queuedAt: null } });

    for (const path of [`/website/${id}/paused`, `/project/${project}/paused`]) {
      expect((await call(owner, "PUT", path, { paused: true })).status).toBe(200);
      expect((await state()).status).toBe("paused");
      await due();
      expect((await claimDue(1000)).map((entry) => entry.id)).not.toContain(id);
      // Its last check may still have been running.
      await report("down");
      expect(await db.incident.count({ where: { website_id: id, resolvedAt: null } })).toBe(0);
      expect((await call(owner, "PUT", path, { paused: false })).status).toBe(200);
      expect((await claimDue(1000)).map((entry) => entry.id)).toContain(id);
    }
    expect(mails.length).toBe(0);
  });

  test("two schedulers never take the same monitor, and missed times are not made up", async () => {
    await db.website.update({ where: { id }, data: { nextCheckAt: new Date(Date.now() - 24 * HOUR) } });
    const taken = (await Promise.all([claimDue(1000), claimDue(1000), claimDue(1000)])).flat().filter((entry) => entry.id === id);
    expect(taken.length).toBe(1);
    expect((await claimDue(1000)).map((entry) => entry.id)).not.toContain(id);
  });

  test("a monitor is not queued again until its check is over, or lost", async () => {
    const start = Date.now();
    const claim = async (minutes: number) => (await claimDue(1000, new Date(start + minutes * 60_000))).find((entry) => entry.id === id);
    await db.website.update({ where: { id }, data: { intervalSeconds: 60, nextCheckAt: new Date(start) } });
    const first = (await claim(0))!;
    expect(first.queuedAt).toEqual(new Date(start));
    expect([await claim(1), await claim(1.9)]).toEqual([undefined, undefined]);

    // Over: it is due at once, and once.
    await releaseClaim(first);
    const second = (await claim(4))!;
    await releaseClaim(second);
    expect(await claim(4)).toBeUndefined();

    // Lost: taken again after a while. What then still ends late changes nothing.
    const third = (await claim(5))!;
    expect(await claim(6.9)).toBeUndefined();
    const fourth = (await claim(7.5))!;
    await releaseClaim(third);
    expect(await db.website.findUniqueOrThrow({ where: { id } })).toMatchObject({ queuedAt: fourth.queuedAt });
    await releaseClaim(fourth);
    expect(await db.website.findUniqueOrThrow({ where: { id } })).toMatchObject({ queuedAt: null });
  });

  test("a check that waited for long has its full time once it begins, and only the latest one can begin", async () => {
    const now = Date.now();
    const claim = async (at: number) => (await claimDue(1000, new Date(at))).find((entry) => entry.id === id);
    await db.website.update({ where: { id }, data: { intervalSeconds: 60, nextCheckAt: new Date(0), queuedAt: null } });
    const early = (await claim(now - 170_000))!;
    const late = (await claim(now - 40_000))!;
    expect(await beginClaim(early)).toBe(false);
    const queued = { ...late };
    expect(await beginClaim(late)).toBe(true);
    expect(await beginClaim(queued)).toBe(false);

    // Two minutes after it was queued, not after it began: still running.
    await releaseClaim(queued);
    expect(await claim(now + 90_000)).toBeUndefined();
    expect(await db.website.findUniqueOrThrow({ where: { id } })).toMatchObject({ queuedAt: late.queuedAt });
    expect(await claim(now + 125_000)).toBeDefined();
  });

  test("when there is too much to take at once, organizations take turns", async () => {
    const other = await person("turns");
    const slug = (await call(other, "POST", "/org", { name: "Turns" })).data.slug;
    const late = (await call(other, "POST", "/website", { name: "Late", org: slug, url: at("/") })).data.id;
    const many = await Promise.all([1, 2, 3, 4].map(async (n) => (await add({ name: `Early ${n}`, url: at("/") })).data.id as string));
    await db.website.updateMany({ data: { nextCheckAt: new Date(Date.now() + HOUR) } });
    await db.website.updateMany({ where: { id: { in: many } }, data: { nextCheckAt: new Date(0) } });
    await db.website.update({ where: { id: late }, data: { nextCheckAt: new Date(1000) } });
    const taken = await claimDue(2);
    expect(taken.map((entry) => entry.id)).toContain(late);
    expect(new Set(taken.map((entry) => entry.org)).size).toBe(2);
    expect((await claimDue(1000)).length).toBe(3);
  });

  test("checks that only make sure of a change are listed, but are not in the uptime", async () => {
    await db.website.update({ where: { id }, data: { intervalSeconds: 1800, failuresToAlert: 5 } });
    const now = new Date();
    const base = Math.floor(now.getTime() / HOUR) * HOUR - 4 * HOUR;
    const minute = (n: number) => new Date(base + n * 60_000);
    for (const n of [-90, -60, -30]) await check(true, minute(n));
    // Down for two and a half minutes around the hour, then two good ones to close it.
    for (const n of [0, 0.5, 1, 1.5]) expect((await check(false, minute(58 + n)))!.down).toBe(false);
    expect((await check(false, minute(60)))!.down).toBe(true);
    await report("down", { since: minute(58).toISOString() });
    await check(true, minute(90));
    expect((await check(true, minute(90.5)))!.recovered).toBe(true);
    await report("up");
    await check(true, minute(120));

    const ticks = await db.websiteTick.findMany({ where: { website_id: id }, orderBy: { createdAt: "asc" } });
    expect(ticks.map((tick) => tick.recheck)).toEqual([false, false, false, false, true, true, true, true, false, true, false]);
    const [day, month] = [await getServiceDetail(await row(), "24h", now), await getServiceDetail(await row(), "30d", now)];
    for (const { stats, service, checks } of [day, month]) {
      expect(stats).toMatchObject({ checks: 6, failed: 1, avgMs: 100 });
      expect(service.uptime).toEqual({ d1: 83.33, d7: 83.33, d30: 83.33, d90: 83.33 });
      expect(service.days.reduce((sum, bucket) => sum + bucket.down, 0)).toBe(1);
      expect(checks.length).toBe(11);
    }
    const key = { where: { website_id: id }, orderBy: { hour: "asc" } } as const;
    const live = await db.hourlyStat.findMany(key);
    await rebuildHours(minute(-120), now);
    expect(await db.hourlyStat.findMany(key)).toEqual(live);
    // Old, they go like the others.
    await pruneChecks(new Date(now.getTime() + 9 * 24 * HOUR));
    expect(await db.websiteTick.count({ where: { website_id: id } })).toBe(0);
  });

  test("an hour with nothing but rechecks is let go too", async () => {
    await db.website.update({ where: { id }, data: { failuresToAlert: 3 } });
    const hour = Math.floor(Date.now() / HOUR) * HOUR - 10 * 24 * HOUR;
    await check(false, new Date(hour - 20_000));
    await check(false, new Date(hour + 15_000));
    expect(await db.hourlyStat.count({ where: { website_id: id } })).toBe(1);
    await pruneChecks();
    expect(await db.websiteTick.count({ where: { website_id: id } })).toBe(0);
  });

  test("with a short interval, a recheck at the usual time counts as usual", async () => {
    await db.website.update({ where: { id }, data: { intervalSeconds: 60, failuresToAlert: 5 } });
    const start = Date.now() - 10 * 60_000;
    for (const seconds of [0, 30, 60, 90, 120]) await check(false, new Date(start + seconds * 1000));
    const ticks = await db.websiteTick.findMany({ where: { website_id: id }, orderBy: { createdAt: "asc" } });
    expect(ticks.map((tick) => tick.recheck)).toEqual([false, true, false, true, false]);
  });

  test("a check of a monitor that was removed meanwhile is dropped", async () => {
    await call(owner, "DELETE", `/website/${id}`);
    expect(await check(true)).toBeNull();
  });

  test("hourly sums say what the checks say, however they were made", async () => {
    const now = new Date();
    const base = Math.floor(now.getTime() / HOUR) * HOUR - 5 * HOUR;
    for (let i = 0; i < 40; i++) await check(i % 9 !== 0, new Date(base + i * 5 * 60_000), 40 + i * 37);
    const key = { where: { website_id: id }, orderBy: { hour: "asc" } } as const;
    const live = await db.hourlyStat.findMany(key);
    expect(live.length).toBe(4);
    await rebuildHours(new Date(base), now);
    expect(await db.hourlyStat.findMany(key)).toEqual(live);

    const [day, month] = [await getServiceDetail(await row(), "7d", now), await getServiceDetail(await row(), "30d", now)];
    for (const same of ["avgMs", "minMs", "maxMs", "checks", "failed"] as const) expect([same, month.stats[same]]).toEqual([same, day.stats[same]]);
    expect(Math.abs(month.stats.p95Ms! - day.stats.p95Ms!)).toBeLessThan(150);
    expect([day.stats.approximate, month.stats.approximate]).toEqual([false, true]);
    expect(day.series[0]!.phases).toEqual({ dns: 10, connect: 20, tls: 0, wait: 60, transfer: 10 });
  });

  test("the period before comes with each range, on this period's times", async () => {
    const now = new Date();
    const hour = Math.floor(now.getTime() / HOUR) * HOUR;
    // Ago in hours, up, ms: one now, then one in each of the 24 hours, 7 days and 30 days before.
    const checks: [number, boolean, number][] = [[3, true, 100], [30, true, 200], [31, false, 0], [8 * 24, true, 300], [40 * 24, true, 400]];
    for (const [ago, up, ms] of checks) await check(up, new Date(hour - ago * HOUR), ms);
    const previous = async (range: "24h" | "7d" | "30d" | "90d") => (await getServiceDetail(await row(), range, now)).previous;
    const hoursAgo = (points: { t: string; avgMs: number | null }[]) => points.map(({ t, avgMs }) => [(hour - Date.parse(t)) / HOUR, avgMs]);

    expect(hoursAgo(await previous("24h"))).toEqual([[7, null], [6, 200]]);
    expect(hoursAgo(await previous("7d"))).toEqual([[24, 300]]);
    expect((await previous("30d")).map((point) => point.avgMs)).toEqual([400]);
    // The first hour of the week has the same hour of the week before.
    await check(true, new Date(hour - 14 * 24 * HOUR), 500);
    expect((await previous("7d"))[0]).toEqual({ t: new Date(hour - 7 * 24 * HOUR).toISOString(), avgMs: 500 });
    // Nothing is kept from before the 90 days.
    expect(await previous("90d")).toEqual([]);
  });

  test("old checks go only once they are added up", async () => {
    const now = new Date();
    const old = new Date(Math.floor(now.getTime() / HOUR) * HOUR - 10 * 24 * HOUR + 60_000);
    const older = new Date(old.getTime() - 5 * HOUR);
    await check(true, old);
    await check(true, older);
    await check(true, now);
    await db.hourlyStat.updateMany({ where: { website_id: id, hour: { lt: old } }, data: {} });
    // One hour whose sum does not match what is there.
    await db.hourlyStat.update({ where: { website_id_hour: { website_id: id, hour: new Date(Math.floor(older.getTime() / HOUR) * HOUR) } }, data: { up: 7 } });
    await pruneChecks(now);
    const left = await db.websiteTick.findMany({ where: { website_id: id }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
    expect(left.map((entry) => entry.createdAt)).toEqual([older, now]);
    // The sums outlive the checks, and a later run does not undo them.
    await keepHouse(now);
    expect((await state()).days.reduce((sum, bucket) => sum + bucket.up, 0)).toBe(7 + 1 + 1);
  });

  test("percentiles from buckets", () => {
    expect(percentileOf([], 0.95, null, null)).toBeNull();
    expect(percentileOf([0, 100], 0.95, 60, 80)).toBe(79);
    expect(percentileOf([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5], 0.95, 12_000, 20_000)).toBe(19_600);
  });
});

const bulk = (ids: string[], body: object, who = owner) => call(who, "POST", "/website/bulk", { ids, ...body });
const make = async (name: string, extra: object = {}) => (await add({ name, url: at("/"), ...extra })).data as { id: string; project_id: string };

describe("pauses are kept", () => {
  const ago = (hours: number) => new Date(Date.now() - hours * HOUR);
  const old = async (name: string) => {
    const made = await make(name);
    await db.website.update({ where: { id: made.id }, data: { createdAt: ago(100) } });
    return made;
  };
  const kept = async (id: string) =>
    (await db.pause.findMany({ where: { website_id: id }, orderBy: { startedAt: "asc" } })).map(({ startedAt, endedAt }) => [startedAt, endedAt].map((time) => Math.round((Date.now() - time.getTime()) / HOUR)));
  const rest = (id: string, hours: number) => db.website.update({ where: { id }, data: { pausedAt: ago(hours) } });
  const restAll = (id: string, hours: number) => db.project.update({ where: { id }, data: { pausedAt: ago(hours) } });

  test("once a monitor runs again, and only once", async () => {
    const a = await old("Rest A");
    await rest(a.id, 5);
    // Pausing what is paused does not begin anew.
    await call(owner, "PUT", `/website/${a.id}/paused`, { paused: true });
    expect(await kept(a.id)).toEqual([]);
    const resume = () => call(owner, "PUT", `/website/${a.id}/paused`, { paused: false });
    const answers = await Promise.all([resume(), resume(), resume(), resume()]);
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200, 200]);
    await resume();
    expect(await kept(a.id)).toEqual([[5, 0]]);
  });

  test("for several, and only those that were paused", async () => {
    const [a, b] = [await old("Rest B"), await old("Rest C")];
    await rest(a.id, 3);
    expect((await bulk([a.id, b.id], { action: "resume" })).data).toEqual({ changed: 1, held: 0 });
    expect([await kept(a.id), await kept(b.id)]).toEqual([[[3, 0]], []]);
  });

  test("with a project, from when each monitor was last checked in it", async () => {
    const [a, b, c] = [await old("Rest D"), await old("Rest E"), await make("Rest F")];
    await bulk([b.id, c.id], { action: "move", projectId: a.project_id });
    await db.websiteTick.create({ data: { website_id: b.id, region_id: region, status: "UP", response_time_ms: 5, status_code: 200, status_text: "", createdAt: ago(4) } });
    await db.website.update({ where: { id: c.id }, data: { createdAt: ago(2) } });
    await restAll(a.project_id, 9);
    const resume = () => call(owner, "PUT", `/project/${a.project_id}/paused`, { paused: false });
    await Promise.all([resume(), resume(), resume()]);
    expect([await kept(a.id), await kept(b.id), await kept(c.id)]).toEqual([[[9, 0]], [[4, 0]], [[2, 0]]]);
  });

  test("not from before a monitor came to a paused project", async () => {
    const [a, b] = [await old("Rest L"), await old("Rest M")];
    await bulk([b.id], { action: "move", projectId: a.project_id });
    await restAll(a.project_id, 90);
    // One checked 6 hours ago; of the other only the sums are left.
    await db.websiteTick.create({ data: { website_id: a.id, region_id: region, status: "UP", response_time_ms: 5, status_code: 200, status_text: "", createdAt: ago(6) } });
    const hour = new Date(Math.floor(Date.now() / HOUR) * HOUR - 40 * HOUR);
    await db.hourlyStat.create({ data: { website_id: b.id, hour, up: 1 } });
    const { pauses } = (await call(owner, "GET", `/website/${a.id}/summary?range=7d`)).data;
    expect(pauses.map(({ from, to }: { from: string; to: string | null }) => [Math.round((Date.now() - Date.parse(from)) / HOUR), to])).toEqual([[6, null]]);
    await call(owner, "PUT", `/project/${a.project_id}/paused`, { paused: false });
    expect(await kept(a.id)).toEqual([[6, 0]]);
    expect((await db.pause.findFirstOrThrow({ where: { website_id: b.id } })).startedAt).toEqual(new Date(hour.getTime() + HOUR));
  });

  test("one removed, or moved in, at the same moment fails nothing", async () => {
    for (let round = 0; round < 8; round++) {
      const [a, b, c] = [await old(`Race A${round}`), await old(`Race B${round}`), await old(`Race C${round}`)];
      await bulk([b.id], { action: "move", projectId: a.project_id });
      await restAll(a.project_id, 9);
      const answers = await Promise.all([
        call(owner, "PUT", `/project/${a.project_id}/paused`, { paused: false }),
        round % 2 ? call(owner, "DELETE", `/website/${b.id}`) : bulk([a.id, b.id, c.id], { action: "move", projectId: a.project_id }),
      ]);
      expect(answers.map(({ status }) => status < 300)).toEqual([true, true]);
      expect((await db.project.findUniqueOrThrow({ where: { id: a.project_id } })).pausedAt).toBeNull();
      // There is a limit to an organization's monitors.
      await db.website.deleteMany({ where: { id: { in: [a.id, b.id, c.id] } } });
    }
  });

  test("when a monitor leaves a paused project, either way", async () => {
    const [a, b, c, there] = [await old("Rest G"), await old("Rest H"), await old("Rest I"), await make("Rest J")];
    for (const { project_id } of [a, b]) await restAll(project_id, 6);
    expect((await bulk([a.id, c.id], { action: "move", projectId: there.project_id })).status).toBe(200);
    expect((await call(owner, "PATCH", `/website/${b.id}`, { projectId: there.project_id })).status).toBe(200);
    expect([await kept(a.id), await kept(b.id), await kept(c.id)]).toEqual([[[6, 0]], [[6, 0]], []]);
    // Staying is not leaving.
    await restAll(there.project_id, 1);
    await bulk([a.id], { action: "move", projectId: there.project_id });
    await call(owner, "PATCH", `/website/${b.id}`, { projectId: there.project_id });
    expect([(await kept(a.id)).length, (await kept(b.id)).length]).toEqual([1, 1]);
  });

  test("told with the range they fall in, with those that last, and let go with the history", async () => {
    const a = await old("Rest K");
    const span = (from: number, to: number) => ({ website_id: a.id, startedAt: ago(from), endedAt: ago(to) });
    await db.pause.createMany({ data: [span(26, 20), span(60, 50), span(24 * 92, 24 * 91 + 2), span(24 * 91, 24 * 90)] });
    await rest(a.id, 2);
    await restAll(a.project_id, 3);
    const told = async (range: string) =>
      (await call(owner, "GET", `/website/${a.id}/summary?range=${range}`)).data.pauses.map(({ from, to }: { from: string; to: string | null }) => [from, to].map((time) => time && Math.round((Date.now() - Date.parse(time)) / HOUR)));
    expect(await told("24h")).toEqual([[26, 20], [3, null], [2, null]]);
    expect(await told("7d")).toEqual([[60, 50], [26, 20], [3, null], [2, null]]);
    await keepHouse();
    expect((await kept(a.id)).map(([from]) => from)).toEqual([24 * 91, 60, 26]);
    await db.website.delete({ where: { id: a.id } });
    expect(await kept(a.id)).toEqual([]);
  });
});

describe("several at once", () => {

  test("pause and resume, and a paused project still holds its monitors", async () => {
    const [a, b] = [await make("Bulk A"), await make("Bulk B")];
    expect((await bulk([a.id, b.id, a.id], { action: "pause" })).data).toEqual({ changed: 2, held: 0 });
    expect(await db.website.count({ where: { id: { in: [a.id, b.id] }, pausedAt: { not: null } } })).toBe(2);
    await call(owner, "PUT", `/project/${b.project_id}/paused`, { paused: true });
    expect((await bulk([a.id, b.id], { action: "resume" })).data).toEqual({ changed: 2, held: 1 });
    expect(await db.website.count({ where: { id: { in: [a.id, b.id] }, pausedAt: null } })).toBe(2);
  });

  test("move to a project, or to a new one, and empty projects go", async () => {
    const [a, b, c] = [await make("Move A"), await make("Move B"), await make("Move C")];
    expect((await bulk([a.id, b.id], { action: "move", projectId: c.project_id })).status).toBe(200);
    expect(await db.website.count({ where: { project_id: c.project_id } })).toBe(3);
    expect(await db.project.count({ where: { id: { in: [a.project_id, b.project_id] } } })).toBe(0);
    // Moving to where they are changes nothing and removes nothing.
    expect((await bulk([a.id], { action: "move", projectId: c.project_id })).status).toBe(200);
    expect((await bulk([a.id, b.id, c.id], { action: "move", projectName: "Together" })).status).toBe(200);
    const together = await db.project.findMany({ where: { name: "Together", websites: { some: { id: a.id } } }, include: { websites: true } });
    expect(together.map((project) => project.websites.length)).toEqual([3]);
    expect(await db.project.count({ where: { id: c.project_id } })).toBe(0);
  });

  test("a move to another team leaves the old team's status pages", async () => {
    const a = await make("Shown");
    const teamA = (await db.project.findUniqueOrThrow({ where: { id: a.project_id } })).team_id!;
    const orgRow = await db.organization.findUniqueOrThrow({ where: { slug: org } });
    const teamB = await db.team.create({ data: { name: "Other", org_id: orgRow.id } });
    const there = await db.project.create({ data: { name: "There", team_id: teamB.id } });
    const page = await db.statusPage.create({ data: { slug: `bulk-${RUN}`, title: "P", team_id: teamA, services: { create: { website_id: a.id, position: 0 } } } });
    expect((await bulk([a.id], { action: "move", projectId: there.id })).status).toBe(200);
    expect(await db.statusPageService.count({ where: { status_page_id: page.id } })).toBe(0);
  });

  test("is all or nothing, and only for who may", async () => {
    const a = await make("Mine");
    const stranger = await person("bulk-stranger");
    await call(stranger, "POST", "/org", { name: "Elsewhere" });
    expect((await bulk([a.id], { action: "pause" }, stranger)).status).toBe(404);
    expect((await bulk([a.id, "none"], { action: "pause" })).status).toBe(404);
    expect((await bulk([], { action: "pause" })).status).toBe(400);
    expect((await bulk([a.id], { action: "explode" })).status).toBe(400);
    expect((await bulk([a.id], { action: "move", projectName: " " })).status).toBe(400);
    expect((await bulk([a.id], { action: "move", projectId: "none" })).status).toBe(404);
    expect((await db.website.findUniqueOrThrow({ where: { id: a.id } })).pausedAt).toBeNull();
  });
});

describe("a status page", () => {
  test("says so when everything on it is paused", async () => {
    const a = (await add({ name: "Resting", url: at("/") })).data;
    const team_id = (await db.project.findUniqueOrThrow({ where: { id: a.project_id } })).team_id!;
    const slug = `rest-${RUN}`;
    await db.statusPage.create({ data: { slug, title: "P", team_id, services: { create: { website_id: a.id, position: 0 } } } });
    expect((await getPublicStatusPage(slug))?.overall).toBe("pending");
    await call(owner, "PUT", `/website/${a.id}/paused`, { paused: true });
    expect(await getPublicStatusPage(slug)).toMatchObject({ overall: "paused", services: [{ status: "paused" }] });
  });
});
