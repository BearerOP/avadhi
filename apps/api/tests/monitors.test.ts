import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { claimDue, keepHouse, percentileOf, pruneChecks, rebuildHours, recordCheck } from "store/checks";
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
    const due = () => db.website.update({ where: { id }, data: { nextCheckAt: new Date(0) } });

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

describe("several at once", () => {
  const bulk = (ids: string[], body: object, who = owner) => call(who, "POST", "/website/bulk", { ids, ...body });
  const make = async (name: string, extra: object = {}) => (await add({ name, url: at("/"), ...extra })).data as { id: string; project_id: string };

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
    const there = await db.project.create({ data: { name: "There", team_id: teamB.id, user_id: owner.id } });
    const page = await db.statusPage.create({ data: { slug: `bulk-${RUN}`, title: "P", team_id: teamA, user_id: owner.id, services: { create: { website_id: a.id, position: 0 } } } });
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
    await db.statusPage.create({ data: { slug, title: "P", team_id, user_id: owner.id, services: { create: { website_id: a.id, position: 0 } } } });
    expect((await getPublicStatusPage(slug))?.overall).toBe("pending");
    await call(owner, "PUT", `/website/${a.id}/paused`, { paused: true });
    expect(await getPublicStatusPage(slug)).toMatchObject({ overall: "paused", services: [{ status: "paused" }] });
  });
});
