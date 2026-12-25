import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { call, cleanUp, db, mails, person, type Person } from "./setup";
import { bodyFor, readAddress } from "../utils/channels";
import { warnCertificates } from "../utils/certificates";
import { allSent, escalateDue } from "../utils/escalation";

const p = {} as Record<"owner" | "lead" | "responder" | "viewer" | "other", Person>;
let org = "";
let orgId = "";
let team = "";
let project = "";
let website = "";

// Plays Slack, Discord and somebody's own server.
let answers: number[] = [];
const posts: { path: string; body: any; raw: string; signature: string | null }[] = [];
const receiver = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(request) {
    const raw = await request.text();
    posts.push({ path: new URL(request.url).pathname, raw, body: JSON.parse(raw), signature: request.headers.get("avadhi-signature") });
    return new Response("ok", { status: answers.shift() ?? 200 });
  },
});
const hook = (path: string) => `http://127.0.0.1:${receiver.port}${path}`;

const report = async (event: string) => {
  const answer = await call(null, "POST", "/incident/report", { websiteId: website, event, cause: "HTTP 503" }, { "x-notify-secret": "test-secret" });
  expect(answer.status).toBe(200);
  await allSent();
};
const later = async (minutes: number) => {
  await escalateDue(new Date(Date.now() + minutes * 60_000));
  await allSent();
};
const incident = () => db.incident.findFirstOrThrow({ where: { website_id: website }, orderBy: { startedAt: "desc" }, include: { events: { orderBy: { at: "asc" } }, recipients: true } });
const told = () => mails.map((mail) => mail.to).sort();
const linkOf = (who: Person) => mails.filter((mail) => mail.to === who.email).at(-1)!.text.match(/\/ack\/([\w-]+)/)![1]!;
const setLevels = async (steps: object[], more = {}) => expect((await call(p.lead, "PUT", `/team/${team}/alerts`, { steps, ...more })).status).toBe(200);
const addChannel = (kind: string, path: string) => call(p.lead, "POST", `/team/${team}/channels`, { kind, name: `ops ${kind}`, url: hook(path) });

beforeAll(async () => {
  for (const name of ["owner", "lead", "responder", "viewer", "other"] as const) p[name] = await person(`al${name}`);
  org = (await call(p.owner, "POST", "/org", { name: "Alerts <b>" })).data.slug;
  const row = await db.organization.findUniqueOrThrow({ where: { slug: org }, include: { teams: true } });
  orgId = row.id;
  team = row.teams[0]!.id;
  for (const [who, role] of [["lead", "LEAD"], ["responder", "RESPONDER"], ["viewer", "VIEWER"]] as const) {
    await db.orgMember.create({ data: { org_id: orgId, user_id: p[who].id } });
    await db.teamMember.create({ data: { team_id: team, user_id: p[who].id, role } });
  }
  // The owner runs the organization and is not in the team.
  await db.teamMember.deleteMany({ where: { team_id: team, user_id: p.owner.id } });
  const created = (await call(p.owner, "POST", "/website", { name: "Shop & <i>Co</i>", url: "https://example.com", teamId: team, projectName: "Shop" })).data;
  website = created.id;
  project = created.project_id;
});
beforeEach(async () => {
  await allSent();
  await db.incident.deleteMany({ where: { website_id: website } });
  await db.escalationStep.deleteMany({ where: { OR: [{ team_id: team }, { project_id: project }] } });
  await db.team.update({ where: { id: team }, data: { repeats: 0, repeatAfter: 30 } });
  mails.length = posts.length = answers.length = 0;
});
afterAll(async () => {
  await allSent();
  receiver.stop(true);
  await cleanUp();
});

describe("levels", () => {
  test("with none saved, leads and responders are told at once, each with their own link", async () => {
    await report("down");
    await report("down");
    expect(told()).toEqual([p.lead.email, p.responder.email].sort());
    expect(linkOf(p.lead)).not.toBe(linkOf(p.responder));
    const [mail] = mails;
    expect(mail!.subject).toBe("Down: Shop & <i>Co</i>");
    expect(mail!.html).not.toContain("<i>Co</i>");
    expect(mail!.text).toContain(`/o/${org}/incidents/${(await incident()).id}`);
  });

  test("climb by time through people, roles and addresses, start again, and stop", async () => {
    await setLevels([{ users: [p.responder.id] }, { afterMinutes: 10, roles: ["LEAD"], emails: ["Outside@Example.test"] }], { repeats: 1, repeatAfter: 20 });
    await report("down");
    expect(told()).toEqual([p.responder.email]);
    await later(9);
    expect(mails).toHaveLength(1);
    await Promise.all([later(11), later(11)]);
    expect(told()).toEqual(["outside@example.test", p.lead.email, p.responder.email].sort());
    // Somebody from outside gets no button that needs an account.
    expect(mails.find((mail) => mail.to === "outside@example.test")!.text).not.toContain("View incident");
    const first = linkOf(p.responder);
    await later(31);
    expect(mails).toHaveLength(4);
    expect(linkOf(p.responder)).toBe(first);
    await later(41);
    expect(mails).toHaveLength(6);
    await later(1000);
    expect(mails).toHaveLength(6);
  });

  test("a project's own win over its team's, and none means the team's again", async () => {
    await setLevels([{ roles: ["VIEWER"] }]);
    expect((await call(p.lead, "PUT", `/project/${project}/escalation`, { steps: [{ users: [p.lead.id] }] })).status).toBe(200);
    await report("down");
    expect(told()).toEqual([p.lead.email]);
    await call(p.lead, "PUT", `/project/${project}/escalation`, { steps: [] });
    const { custom, levels } = (await call(p.lead, "GET", `/project/${project}/escalation`)).data;
    expect([custom, levels[0].who[0].name]).toEqual([false, "alviewer"]);
  });

  test("refuse what makes no sense, and people and channels of others", async () => {
    for (const steps of [
      "x",
      [{}],
      [{ emails: ["not an address"] }],
      [{ users: [p.other.id] }],
      [{ channels: ["nope"] }],
      [{ roles: ["OWNER"] }],
      [{ roles: ["LEAD"] }, { afterMinutes: 0, roles: ["LEAD"] }],
      Array.from({ length: 6 }, (_, index) => ({ afterMinutes: index, roles: ["LEAD"] })),
    ]) {
      expect((await call(p.lead, "PUT", `/team/${team}/alerts`, { steps })).status).toBe(400);
    }
    expect((await call(p.lead, "PUT", `/team/${team}/alerts`, { steps: [{ roles: ["LEAD"] }], repeats: 9 })).status).toBe(400);
  });
});

describe("answering", () => {
  test("acknowledging by link stops the climb and names who did it", async () => {
    await setLevels([{ users: [p.responder.id] }, { afterMinutes: 5, roles: ["LEAD"] }]);
    await report("down");
    const token = linkOf(p.responder);
    // Opening the link, as mail scanners do, changes nothing.
    expect((await call(null, "GET", `/incident/ack/${token}`)).data).toMatchObject({ acknowledgedAt: null, canStepAside: true });
    expect((await call(null, "POST", `/incident/ack/${token}`)).data).toMatchObject({ acknowledgedBy: "alresponder" });
    await later(60);
    expect(mails).toHaveLength(1);
    await report("up");
    expect(mails).toHaveLength(2);
    expect(mails[1]!.subject).toStartWith("Back up:");
    expect((await incident()).events.map((event) => event.kind)).toEqual(["opened", "told", "acknowledged", "resolved"]);
    expect((await call(null, "GET", "/incident/ack/wrong")).status).toBe(404);
  });

  test("when everyone on a level is unavailable the next is told at once, and in the end the whole team", async () => {
    await setLevels([{ roles: ["LEAD", "RESPONDER"] }, { afterMinutes: 60, users: [p.responder.id, p.owner.id] }]);
    await report("down");
    const away = (who: Person) => call(null, "POST", `/incident/ack/${linkOf(who)}`, { action: "unavailable" }).then(async (answer) => (await allSent(), answer));
    expect((await away(p.lead)).data.unavailableAt).not.toBeNull();
    expect(mails).toHaveLength(2);
    await away(p.responder);
    // The responder said no already, so level 2 is only the owner.
    expect(mails.slice(2).map((mail) => mail.to)).toEqual([p.owner.email]);
    await away(p.owner);
    expect(mails.slice(3).map((mail) => [mail.to, mail.subject])).toEqual([[p.viewer.email, "Needs someone: Shop & <i>Co</i>"]]);
    await away(p.viewer);
    await later(1000);
    expect(mails).toHaveLength(4);
    // Nor are they bothered when it is over.
    await report("up");
    expect(mails).toHaveLength(4);
  });

  test("in the dashboard: comment, step aside, close by hand", async () => {
    await report("down");
    const { id } = await incident();
    expect((await call(p.lead, "POST", `/incident/${id}/comments`, { text: " Rolling back " })).status).toBe(201);
    expect((await call(p.lead, "POST", `/incident/${id}/unavailable`)).status).toBe(200);
    const seen = (await call(p.viewer, "GET", `/incident/${id}`)).data;
    expect(seen).toMatchObject({ canOperate: false, canStepAside: false, project: "Shop" });
    expect(seen.events.map((event: any) => event.kind)).toEqual(["opened", "told", "comment", "unavailable"]);
    expect((await call(p.viewer, "POST", `/incident/${id}/resolve`)).status).toBe(403);
    expect((await call(p.other, "GET", `/incident/${id}`)).status).toBe(404);
    expect((await call(p.responder, "POST", `/incident/${id}/resolve`)).status).toBe(200);
    await allSent();
    expect(mails.at(-1)).toMatchObject({ to: p.responder.email, subject: "Closed: Shop & <i>Co</i>" });
    const list = (await call(p.viewer, "GET", `/incident?org=${org}`)).data;
    expect([list.open.length, list.past.length]).toEqual([0, 1]);
  });
});

test("a test goes the whole way, beside a real incident, and never counts as an outage", async () => {
  const started = await call(p.responder, "POST", `/website/${website}/test-alert`);
  expect(started.status).toBe(201);
  await allSent();
  expect(mails.map((mail) => mail.subject)).toEqual(Array(2).fill("Test: Down: Shop & <i>Co</i>"));
  expect((await call(p.responder, "POST", `/website/${website}/test-alert`)).status).toBe(409);
  expect((await call(p.viewer, "POST", `/website/${website}/test-alert`)).status).toBe(403);
  const { service, incidents } = (await call(p.lead, "GET", `/website/${website}/summary`)).data;
  expect([service.status, service.incidents30d, incidents.length]).toEqual(["pending", 0, 0]);
  await report("down");
  await report("up");
  expect(await db.incident.count({ where: { website_id: website, resolvedAt: null } })).toBe(1);
  await later(31);
  expect(await db.incident.count({ where: { website_id: website, resolvedAt: null } })).toBe(0);
  expect(mails.at(-1)!.subject).toBe("Test: Shop & <i>Co</i>, test is over");
});

describe("channels", () => {
  test("get what their service expects; addresses and keys are stored sealed", async () => {
    const slack = (await addChannel("SLACK", "/slack")).data;
    const discord = (await addChannel("DISCORD", "/discord")).data;
    const plain = (await addChannel("WEBHOOK", "/plain")).data;
    expect([slack.secret, discord.secret]).toEqual([null, null]);
    expect(plain.secret).toStartWith("whsec_");
    const stored = JSON.stringify(await db.channel.findMany({ where: { team_id: team } }));
    expect(stored).not.toContain("/slack");
    expect(stored).not.toContain(plain.secret);
    expect(JSON.stringify((await call(p.lead, "GET", `/team/${team}/alerts`)).data)).not.toContain(`:${receiver.port}`);

    await setLevels([{ channels: [slack.id, discord.id, plain.id] }]);
    await report("down");
    const by = Object.fromEntries(posts.map((post) => [post.path, post]));
    expect(by["/slack"]!.body.attachments[0].text).toContain("*Shop &amp; &lt;i&gt;Co&lt;/i&gt; is down*");
    expect(by["/discord"]!.body).toMatchObject({ allowed_mentions: { parse: [] } });
    expect(by["/plain"]!.body).toMatchObject({ event: "incident.opened", test: false, incident: { cause: "HTTP 503" } });
    const [, at, signature] = by["/plain"]!.signature!.match(/^t=(\d+),v1=(\w+)$/)!;
    expect(signature).toBe(createHmac("sha256", plain.secret).update(`${at}.${by["/plain"]!.raw}`).digest("hex"));

    // A channel can acknowledge but is nobody who could be unavailable.
    const token = by["/discord"]!.raw.match(/\/ack\/([\w-]+)/)![1];
    expect((await call(null, "POST", `/incident/ack/${token}`, { action: "unavailable" })).status).toBe(400);
    expect((await call(null, "POST", `/incident/ack/${token}`)).data.acknowledgedBy).toBe("ops DISCORD");
    await allSent();
    expect(posts.filter((post) => post.path === "/plain").at(-1)!.body).toMatchObject({ event: "incident.acknowledged", actor: "ops DISCORD" });
  });

  test("are tried three times, and a failure is on the timeline and the channel", async () => {
    const { id } = (await addChannel("WEBHOOK", "/flaky")).data;
    await setLevels([{ channels: [id] }]);
    answers = [500, 503];
    await report("down");
    expect(posts).toHaveLength(3);
    expect((await incident()).events.map((event) => event.kind)).toEqual(["opened", "told"]);
    answers = [500, 500, 500];
    await report("up");
    expect((await incident()).events.at(-1)).toMatchObject({ kind: "failed", text: "ops WEBHOOK: It answered HTTP 500" });
    expect((await db.channel.findUniqueOrThrow({ where: { id } })).problem).toBe("It answered HTTP 500");
    posts.length = 0;
    // Gone is gone: not tried again.
    answers = [404];
    expect((await call(p.lead, "POST", `/team/${team}/channels/${id}/test`)).data).toEqual({ problem: "It answered HTTP 404" });
    expect(posts).toHaveLength(1);
    expect((await call(p.other, "DELETE", `/team/${team}/channels/${id}`)).status).toBe(404);
    expect((await call(p.lead, "DELETE", `/team/${team}/channels/${id}`)).status).toBe(200);
    expect(await db.escalationStep.count({ where: { team_id: team } })).toBe(0);
  });

  test("only accept addresses of their service, on the public internet", () => {
    process.env.ALLOW_PRIVATE_TARGETS = "";
    try {
      for (const [kind, url] of [
        ["SLACK", "https://evil.example.com/services/x"],
        ["SLACK", "https://hooks.slack.com.evil.example.com/x"],
        ["DISCORD", "https://discord.com/channels/1"],
        ["WEBHOOK", "http://example.com/x"],
        ["WEBHOOK", "https://127.0.0.1/x"],
        ["WEBHOOK", "https://user:pw@example.com/x"],
        ["WEBHOOK", "nonsense"],
      ] as const) expect(() => readAddress(kind, url)).toThrow();
      expect(readAddress("SLACK", "https://hooks.slack.com/services/T/B/x")).toBe("https://hooks.slack.com/services/T/B/x");
      expect(readAddress("DISCORD", "https://discord.com/api/webhooks/1/x")).toContain("discord.com");
    } finally {
      process.env.ALLOW_PRIVATE_TARGETS = "1";
    }
  });

  test("cannot be made to mention or link by a monitor's name", () => {
    const message = { tone: "down" as const, title: "@everyone [x](http://e.test) <!channel>", lines: [], links: [], event: {} };
    expect(JSON.stringify(bodyFor("SLACK", message))).not.toContain("<!channel>");
    expect((bodyFor("DISCORD", message) as any).embeds[0].title).toContain("\\[x\\]\\(");
  });
});

test("certificates are warned about at 14, 7 and 1 days, once each, and afresh after a renewal", async () => {
  const now = Date.now();
  const left = async (days: number) => {
    await db.website.update({ where: { id: website }, data: { certExpiresAt: new Date(now + days * 86_400_000) } });
    mails.length = 0;
    await Promise.all([warnCertificates(new Date(now)), warnCertificates(new Date(now))]);
    return mails.filter((mail) => mail.to === p.lead.email).map((mail) => mail.subject);
  };
  const says = (when: string) => [`Certificate of Shop & <i>Co</i> expires in ${when}`];
  expect(await left(20)).toEqual([]);
  expect(await left(13.5)).toEqual(says("13 days"));
  expect(await left(9)).toEqual([]);
  expect(await left(6.5)).toEqual(says("6 days"));
  expect(await left(0.5)).toEqual(says("less than a day"));
  expect(await left(0.4)).toEqual([]);
  expect(await left(89)).toEqual([]);
  expect(await left(13)).toEqual(says("13 days"));
});

describe("the daily limit of emails", () => {
  const sentToday = (sent: number) => {
    const day = new Date(new Date().toISOString().slice(0, 10));
    return db.mailCount.upsert({ where: { org_id_day: { org_id: orgId, day } }, update: { sent }, create: { org_id: orgId, day, sent } });
  };
  const count = async () => (await db.mailCount.findFirst({ where: { org_id: orgId } }))!.sent;
  beforeEach(() => {
    process.env.MAILS_PER_ORG_A_DAY = "10";
    process.env.MAILS_A_DAY = "100000";
  });
  afterAll(async () => {
    delete process.env.MAILS_PER_ORG_A_DAY;
    delete process.env.MAILS_A_DAY;
    await sentToday(0);
  });

  test("keeps the last fifth for outages", async () => {
    await sentToday(8);
    await report("down");
    expect(told()).toEqual([p.lead.email, p.responder.email].sort());
    expect(await count()).toBe(10);
    mails.length = 0;
    await sentToday(8);
    // That it is over can wait for the page; that it is down cannot.
    await report("up");
    expect(told()).toEqual([]);
    expect((await incident()).events.map((event) => event.kind)).toEqual(["opened", "told", "resolved", "failed"]);
  });

  test("never goes over, however many are sent at once, and says so", async () => {
    await sentToday(9);
    await report("down");
    expect(mails.length).toBe(1);
    expect(await count()).toBe(10);
    expect((await incident()).events.at(-1)).toMatchObject({ kind: "failed" });
    expect((await call(p.viewer, "GET", `/org/${org}/usage`)).data.emails).toEqual({ used: 10, limit: 10 });
  });

  test("still lets channels through, and stops at the account's own limit", async () => {
    await sentToday(0);
    process.env.MAILS_A_DAY = "1";
    await sentToday(1);
    const channel = (await addChannel("WEBHOOK", "/limit")).data;
    const id = channel.id ?? channel.channel?.id;
    await setLevels([{ afterMinutes: 0, emails: ["x@example.test"], channels: [id] }]);
    await report("down");
    expect(mails.length).toBe(0);
    expect(posts.length).toBe(1);
  });
});
