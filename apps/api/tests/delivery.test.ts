import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Prisma } from "store/client";
import { call, cleanUp, db, person, type Person } from "./setup";
import { warnCertificates } from "../utils/certificates";
import { allSent, closeQuietly, escalateDue } from "../utils/escalation";

// Alerts arrive, once, whatever goes wrong on the way.

const p = {} as Record<"owner" | "admin" | "lead" | "responder", Person>;
let org = "";
let orgId = "";
let team = "";
let project = "";
let website = "";

// A mail server and a webhook that can be out of order, or slow.
let mailDown: (to: string) => boolean = () => false;
let hookDown = false;
let slow: Promise<void> | null = null;
const mails: { to: string; subject: string; text: string }[] = [];
const events: string[] = [];
const outside = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(request) {
    const body: any = await request.json();
    if (new URL(request.url).pathname === "/hook") {
      if (hookDown) return new Response("", { status: 500 });
      events.push(body.event);
      return new Response("ok");
    }
    await slow;
    if (mailDown(body.to)) return new Response("", { status: 502 });
    mails.push(body);
    return Response.json({ messageId: "test" });
  },
});
const relayBefore = process.env.MAIL_RELAY_URL;

const report = async (event: string, more = {}) => {
  expect((await call(null, "POST", "/incident/report", { websiteId: website, event, cause: "HTTP 503", ...more }, { "x-notify-secret": "test-secret" })).status).toBe(200);
};
const go = async (event: string, more = {}) => {
  await report(event, more);
  await allSent();
};
const later = async (minutes: number) => {
  await escalateDue(new Date(Date.now() + minutes * 60_000));
  await allSent();
};
const incident = () => db.incident.findFirstOrThrow({ where: { website_id: website }, orderBy: { openedAt: "desc" }, include: { events: { orderBy: { at: "asc" } }, recipients: true } });
const kinds = async () => (await incident()).events.map((event) => event.kind);
const got = () => mails.map((mail) => `${mail.to.split(".")[0]!.slice(2)} ${mail.subject.split(":")[0]}`).sort();
const setLevels = async (steps: object[], more = {}) => expect((await call(p.lead, "PUT", `/team/${team}/alerts`, { steps, ...more })).status).toBe(200);
const linkOf = (who: Person) => mails.filter((mail) => mail.to === who.email).at(-1)!.text.match(/\/ack\/([\w-]+)/)![1]!;
const away = async (who: Person) => {
  expect((await call(null, "POST", `/incident/ack/${linkOf(who)}`, { action: "unavailable" })).status).toBe(200);
  await allSent();
};
const until = async (done: () => Promise<boolean> | boolean) => {
  for (let tries = 0; !(await done()); tries++) {
    if (tries > 400) throw new Error("Waited too long");
    await Bun.sleep(25);
  }
};

beforeAll(async () => {
  process.env.MAIL_RELAY_URL = `http://127.0.0.1:${outside.port}/mail`;
  for (const name of ["owner", "admin", "lead", "responder"] as const) p[name] = await person(`dl${name}`);
  org = (await call(p.owner, "POST", "/org", { name: "Delivery" })).data.slug;
  const row = await db.organization.findUniqueOrThrow({ where: { slug: org }, include: { teams: true } });
  orgId = row.id;
  team = row.teams[0]!.id;
  for (const who of ["admin", "lead", "responder"] as const) await db.orgMember.create({ data: { org_id: orgId, user_id: p[who].id, role: who === "admin" ? "ADMIN" : "MEMBER" } });
  await db.teamMember.deleteMany({ where: { team_id: team, user_id: p.owner.id } });
  await db.channel.deleteMany({ where: { team_id: team } });
  await db.teamMember.create({ data: { team_id: team, user_id: p.lead.id, role: "LEAD" } });
  const created = (await call(p.owner, "POST", "/website", { name: "Shop", url: "https://example.com", teamId: team, projectName: "Shop" })).data;
  website = created.id;
  project = created.project_id;
});
beforeEach(async () => {
  await allSent();
  mailDown = () => false;
  hookDown = false;
  slow = null;
  await db.incident.deleteMany({ where: { website_id: website } });
  await db.escalationStep.deleteMany({ where: { OR: [{ team_id: team }, { project_id: project }] } });
  await db.team.update({ where: { id: team }, data: { repeats: 0, repeatAfter: 30 } });
  await db.teamMember.deleteMany({ where: { team_id: team, user_id: p.responder.id } });
  await db.teamMember.create({ data: { team_id: team, user_id: p.responder.id, role: "RESPONDER" } });
  mails.length = events.length = 0;
});
afterAll(async () => {
  await allSent();
  process.env.MAIL_RELAY_URL = relayBefore;
  outside.stop(true);
  await cleanUp();
});

describe("a message that did not arrive", () => {
  test("is tried again until it does, is noted once, and is not counted as sent", async () => {
    mailDown = () => true;
    await go("down");
    for (const minutes of [2, 5, 11, 30, 60, 90]) await later(minutes);
    expect(mails).toEqual([]);
    // The levels, then whoever runs the organization: nobody in the team is left.
    expect(await kinds()).toEqual(["opened", "told", "failed", "told", "failed"]);
    expect((await db.mailCount.findFirst({ where: { org_id: orgId } }))!.sent).toBe(0);
    mailDown = () => false;
    await Promise.all([later(120), later(120), later(120)]);
    await later(200);
    expect(got()).toEqual(["admin Down", "lead Down", "owner Down", "responder Down"]);
    expect((await incident()).recipients.every((row) => row.sendAt === null && row.pending === null && row.tries === 0)).toBe(true);
    await go("up");
    expect(got()).toEqual(["admin", "lead", "owner", "responder"].flatMap((name) => [`${name} Back up`, `${name} Down`]));
  });

  test("is sent by the next run when the process ended before it was", async () => {
    await go("down");
    const { id } = await incident();
    await db.incident.update({ where: { id }, data: { notified: [] } });
    await db.incidentRecipient.updateMany({ where: { incident_id: id, email: p.lead.email }, data: { sendAt: new Date(), pending: { kind: "down", level: "1 of 1", at: new Date().toISOString() } } });
    mails.length = 0;
    await later(1);
    await later(2);
    expect(got()).toEqual(["lead Down"]);
  });

  test("passes the outage on to the next level at once, which hears of it as new", async () => {
    const channel = (await call(p.lead, "POST", `/team/${team}/channels`, { kind: "WEBHOOK", name: "ops", url: `http://127.0.0.1:${outside.port}/hook` })).data.id;
    await setLevels([{ users: [p.lead.id] }, { afterMinutes: 30, users: [p.responder.id], channels: [channel] }, { afterMinutes: 60, emails: ["last@example.test"] }], { repeats: 2 });
    mailDown = (to) => to === p.lead.email;
    await go("down");
    expect(got()).toEqual(["responder Down"]);
    expect(events).toEqual(["incident.opened"]);
    // Somebody has it now, so level 3 keeps its time, and level 1 is still tried.
    mailDown = () => false;
    await later(20);
    expect(got()).toEqual(["lead Down", "responder Down"]);
    expect((await incident()).level).toBe(2);
    await db.channel.deleteMany({ where: { id: channel } });
  });

  test("does not use up the rounds: they are the same people again", async () => {
    await setLevels([{ users: [p.lead.id] }, { afterMinutes: 5, users: [p.responder.id] }], { repeats: 3 });
    mailDown = () => true;
    await go("down");
    expect((await incident()).level).toBe(2);
    await later(3);
    expect((await incident()).level).toBe(2);
  });

  test("leaves the next round its time, also when the rest of this one is empty", async () => {
    await setLevels([{ users: [p.lead.id] }, { afterMinutes: 5, roles: ["VIEWER"] }], { repeats: 3 });
    mailDown = () => true;
    await go("down");
    await later(3);
    // The lead, the rest of the team, and whoever runs the organization.
    expect([(await incident()).level, (await kinds()).filter((kind) => kind === "told").length]).toEqual([2, 3]);
    mailDown = () => false;
    await later(34);
    expect(got()).toEqual(["admin Down", "lead Down", "owner Down", "responder Down"]);
    await later(36);
    expect((await incident()).level).toBe(3);
    expect(got()).toContain("lead Still down");
  });

  test("on the only level goes to the whole team, once, and stays with who failed", async () => {
    const channel = (await call(p.lead, "POST", `/team/${team}/channels`, { kind: "WEBHOOK", name: "ops", url: `http://127.0.0.1:${outside.port}/hook` })).data.id;
    await setLevels([{ channels: [channel] }]);
    hookDown = true;
    await go("down");
    expect(got()).toEqual(["lead Down", "responder Down"]);
    hookDown = false;
    await later(2);
    await later(60);
    expect(events).toEqual(["incident.opened"]);
    expect(mails).toHaveLength(2);
    await db.channel.deleteMany({ where: { id: channel } });
  });

  test("and never will, because its target is gone, goes to the whole team", async () => {
    await setLevels([{ users: [p.lead.id] }]);
    await go("down");
    const { id } = await incident();
    await db.incident.update({ where: { id }, data: { notified: [] } });
    await db.incidentRecipient.updateMany({ where: { incident_id: id }, data: { sendAt: new Date(), pending: { kind: "down", at: new Date().toISOString() } } });
    mails.length = 0;
    await db.teamMember.deleteMany({ where: { team_id: team, user_id: p.lead.id } });
    try {
      await later(1);
      await later(60);
      expect(got()).toEqual(["responder Down"]);
    } finally {
      await db.teamMember.create({ data: { team_id: team, user_id: p.lead.id, role: "LEAD" } });
    }
  });

  test("after the other one stepped aside, goes on too", async () => {
    await go("down");
    const { id } = await incident();
    // The responder's first mail is still on its way.
    await db.incidentRecipient.updateMany({ where: { incident_id: id, email: p.responder.email }, data: { sendAt: new Date(Date.now() + 30_000), pending: { kind: "down", at: new Date().toISOString() } } });
    await db.incident.update({ where: { id }, data: { notified: [p.lead.email] } });
    await away(p.lead);
    expect(mails).toHaveLength(2);
    mailDown = (to) => to === p.responder.email;
    await later(1);
    expect(got()).toEqual(["admin Needs someone", "lead Down", "owner Needs someone", "responder Down"]);
  });

  test("is made up for when the process ended on a level with nobody on it", async () => {
    await go("down");
    const { id } = await incident();
    await db.incidentRecipient.deleteMany({ where: { incident_id: id } });
    await db.incident.update({ where: { id }, data: { notified: [] } });
    mails.length = 0;
    await later(1);
    await later(50);
    expect(got()).toEqual(["lead Down", "responder Down"]);
  });

  test("is dropped once it is no longer true, and who heard nothing is not told it is over", async () => {
    mailDown = (to) => to === p.lead.email;
    await go("down");
    expect((await call(null, "POST", `/incident/ack/${linkOf(p.responder)}`)).status).toBe(200);
    mailDown = () => false;
    await later(60);
    expect(got()).toEqual(["responder Down"]);
    await go("up");
    await later(60);
    expect(got()).toEqual(["responder Back up", "responder Down"]);
  });

  test("and was on its way when it ended, is followed by the news", async () => {
    await setLevels([{ users: [p.lead.id] }]);
    let release = () => {};
    slow = new Promise((resolve) => (release = resolve));
    await report("down");
    await until(async () => (await incident()).recipients[0]!.sendAt! > new Date(Date.now() + 60_000));
    await report("up");
    release();
    await allSent();
    expect(mails.map((mail) => mail.subject)).toEqual(["Down: Shop", "Back up: Shop"]);
    await later(60);
    expect(mails).toHaveLength(2);
  });

  test("the first time, and was on its way again when it ended, is followed by the news", async () => {
    await setLevels([{ users: [p.lead.id] }]);
    mailDown = (to) => to === p.lead.email;
    await go("down");
    mailDown = () => false;
    let release = () => {};
    slow = new Promise((resolve) => (release = resolve));
    await escalateDue(new Date(Date.now() + 2 * 60_000));
    await until(async () => (await incident()).recipients.find((row) => row.email === p.lead.email)!.sendAt! > new Date(Date.now() + 4 * 60_000));
    await report("up");
    release();
    await allSent();
    expect(mails.filter((mail) => mail.to === p.lead.email).map((mail) => mail.subject)).toEqual(["Down: Shop", "Back up: Shop"]);
  });

  test("is seen by the end of the incident, even when it is taken at that moment", async () => {
    await setLevels([{ users: [p.lead.id] }]);
    await go("down");
    const { id, recipients } = await incident();
    await db.incident.update({ where: { id }, data: { notified: [] } });
    await db.incidentRecipient.update({ where: { id: recipients[0]!.id }, data: { sendAt: new Date(), pending: { kind: "down", at: new Date().toISOString() } } });
    let up: Promise<void> | undefined;
    await db.$transaction(async (tx) => {
      await tx.incidentRecipient.update({ where: { id: recipients[0]!.id }, data: { sendAt: new Date(Date.now() + 180_000) } });
      up = report("up");
      await Bun.sleep(300);
      expect((await incident()).resolvedAt).toBeNull();
    });
    await up;
    expect((await incident()).recipients[0]!.pending).toMatchObject({ kind: "up", held: true });
  });

  test("and was on its way when someone took it, is still followed by the end", async () => {
    await setLevels([{ users: [p.lead.id, p.responder.id] }]);
    let release = () => {};
    slow = new Promise((resolve) => (release = resolve));
    await report("down");
    await until(async () => (await incident()).recipients.every((row) => row.sendAt! > new Date(Date.now() + 60_000)));
    expect((await call(p.lead, "POST", `/incident/${(await incident()).id}/ack`)).status).toBe(200);
    await report("up");
    release();
    await allSent();
    expect(got()).toEqual(["lead Back up", "lead Down", "responder Back up", "responder Down"]);
  });

  test("and was on its way when someone took it, brings no news of that to people", async () => {
    await setLevels([{ users: [p.responder.id] }]);
    let release = () => {};
    slow = new Promise((resolve) => (release = resolve));
    await report("down");
    await until(async () => (await incident()).recipients[0]!.sendAt! > new Date(Date.now() + 60_000));
    expect((await call(p.lead, "POST", `/incident/${(await incident()).id}/ack`)).status).toBe(200);
    release();
    await allSent();
    await later(10);
    expect(got()).toEqual(["responder Down"]);
    await go("up");
    expect(got()).toEqual(["responder Back up", "responder Down"]);
  });

  test("and is on its way when the next level names the same person, is not sent twice", async () => {
    await setLevels([{ users: [p.responder.id] }, { afterMinutes: 1, users: [p.responder.id, p.lead.id] }]);
    let release = () => {};
    slow = new Promise((resolve) => (release = resolve));
    await report("down");
    await until(async () => (await incident()).recipients[0]!.sendAt! > new Date(Date.now() + 60_000));
    await escalateDue(new Date(Date.now() + 61_000));
    release();
    await allSent();
    await later(3);
    expect(got()).toEqual(["lead Down", "responder Down"]);
    expect((await incident()).recipients.map((row) => row.level)).toEqual([2, 2]);
  });

  test("does not count as told for someone who was away from the team and came back", async () => {
    await setLevels([{ users: [p.responder.id] }]);
    mailDown = () => true;
    await go("down");
    await db.teamMember.deleteMany({ where: { team_id: team, user_id: p.responder.id } });
    await later(2);
    await db.teamMember.create({ data: { team_id: team, user_id: p.responder.id, role: "RESPONDER" } });
    mailDown = (to) => to !== p.responder.email;
    for (const minutes of [5, 30, 60]) await later(minutes);
    expect(got()).toEqual(["responder Down"]);
  });

  test("is given up when it can wait", async () => {
    await go("down");
    mailDown = () => true;
    await go("up");
    for (const minutes of [2, 5, 11, 30, 60]) await later(minutes);
    mailDown = () => false;
    await later(120);
    expect(got()).toEqual(["lead Down", "responder Down"]);
    expect((await incident()).recipients.every((row) => row.sendAt === null)).toBe(true);
  });

  test("is not sent after a pause", async () => {
    mailDown = () => true;
    await go("down");
    await closeQuietly({ id: website });
    mailDown = () => false;
    await later(60);
    expect(mails).toEqual([]);
    expect(await kinds()).toEqual(["opened", "told", "failed", "told", "failed", "resolved"]);
  });

  test("because the day's emails are used up, holds up no channel and goes out when there is room", async () => {
    const channel = (await call(p.lead, "POST", `/team/${team}/channels`, { kind: "WEBHOOK", name: "ops", url: `http://127.0.0.1:${outside.port}/hook` })).data.id;
    await setLevels([{ users: [p.lead.id], channels: [channel] }, { afterMinutes: 30, users: [p.responder.id] }]);
    process.env.MAILS_PER_ORG_A_DAY = "1";
    try {
      await db.mailCount.updateMany({ where: { org_id: orgId }, data: { sent: 1 } });
      await go("down");
      expect([mails.length, events.length, (await incident()).level]).toEqual([0, 1, 1]);
    } finally {
      delete process.env.MAILS_PER_ORG_A_DAY;
    }
    await later(2);
    expect(got()).toEqual(["lead Down"]);
    await db.channel.deleteMany({ where: { id: channel } });
  });
});

test("an incident from before levels were kept goes on, and repeats nothing", async () => {
  await setLevels([{ users: [p.lead.id] }, { afterMinutes: 30, users: [p.responder.id] }]);
  await db.incident.create({ data: { website_id: website, ackToken: `old-${website}`, level: 1, policy: Prisma.DbNull, notified: [p.lead.email, "older@example.test"], recipients: { create: { email: p.lead.email, name: "lead", token: `old-r-${website}`, level: 1 } } } });
  await later(10);
  expect(mails).toEqual([]);
  await later(31);
  expect(got()).toEqual(["responder Still down"]);
  await go("up");
  expect(mails.slice(1).map((mail) => mail.to).sort()).toEqual([p.lead.email, p.responder.email, "older@example.test"].sort());
});

describe("levels", () => {
  test("wait from when it opened, not from the first failed check", async () => {
    await setLevels([{ users: [p.lead.id] }, { afterMinutes: 2, users: [p.responder.id] }]);
    const since = new Date(Date.now() - 3 * 3_600_000).toISOString();
    await go("down", { since });
    expect(got()).toEqual(["lead Down"]);
    const { id, openedAt } = await incident();
    const seen = (await call(p.lead, "GET", `/incident/${id}`)).data;
    expect([seen.startedAt, seen.next.at]).toEqual([since, new Date(openedAt.getTime() + 120_000).toISOString()]);
    await later(3);
    expect(got()).toEqual(["lead Down", "responder Still down"]);
  });

  test("stay as they were when it opened", async () => {
    await setLevels([{ users: [p.lead.id] }, { afterMinutes: 10, users: [p.responder.id] }]);
    await go("down");
    await setLevels([{ users: [p.responder.id] }]);
    expect((await call(p.lead, "GET", `/incident/${(await incident()).id}`)).data.next.who).toEqual(["dlresponder"]);
    const shown = async () => (await call(p.lead, "GET", `/website/${website}/incident`)).data;
    expect(await shown()).toMatchObject({ levels: 2, open: { level: 1 }, who: [{ who: [{ name: "dlresponder" }] }] });
    await later(11);
    expect(got()).toEqual(["lead Down", "responder Still down"]);
    expect(await shown()).toMatchObject({ levels: 2, open: { level: 2 } });
  });

  test("when the first is empty, the next hears that it is down", async () => {
    await setLevels([{ roles: ["VIEWER"] }, { afterMinutes: 10, users: [p.lead.id] }]);
    await go("down");
    expect(got()).toEqual(["lead Down"]);
  });

  test("pass on when the current one is unavailable, whoever stayed silent before", async () => {
    await setLevels([{ users: [p.lead.id] }, { afterMinutes: 10, users: [p.responder.id] }, { afterMinutes: 60, emails: ["last@example.test"] }]);
    await go("down");
    await later(11);
    await away(p.responder);
    expect(mails.at(-1)!.to).toBe("last@example.test");
  });

  test("end with whoever runs the organization, and say so when nobody is left", async () => {
    await go("down");
    await away(p.lead);
    expect(mails).toHaveLength(2);
    await away(p.responder);
    expect(got()).toEqual(["admin Needs someone", "lead Down", "owner Needs someone", "responder Down"]);
    await away(p.owner);
    expect(mails).toHaveLength(4);
    await away(p.admin);
    expect(mails).toHaveLength(4);
    expect((await incident()).events.at(-1)).toMatchObject({ kind: "failed", text: expect.stringContaining("Nobody is left") });
  });

  test("tell only people who can see the team", async () => {
    await setLevels([{ users: [p.responder.id, p.admin.id] }]);
    await db.teamMember.deleteMany({ where: { team_id: team, user_id: p.responder.id } });
    await go("down");
    expect(got()).toEqual(["admin Down"]);
    expect((await call(p.lead, "PUT", `/team/${team}/alerts`, { steps: [{ users: [p.responder.id] }] })).status).toBe(400);
    // Typed in, it is an address like any other: no button that would lead nowhere.
    await go("up");
    mails.length = 0;
    await setLevels([{ emails: [p.responder.email] }]);
    await go("down");
    expect(got()).toEqual(["responder Down"]);
    expect(mails[0]!.text).not.toContain("View incident");
  });

  test("stop trying someone who left the team meanwhile", async () => {
    mailDown = () => true;
    await go("down");
    await db.teamMember.deleteMany({ where: { team_id: team, user_id: p.responder.id } });
    mailDown = () => false;
    await later(5);
    expect(got()).toEqual(["admin Down", "lead Down", "owner Down"]);
  });

  test("whose people were all removed go on to the rest of the team", async () => {
    await setLevels([{ users: [p.responder.id] }]);
    await go("down");
    await db.teamMember.deleteMany({ where: { team_id: team, user_id: p.responder.id } });
    await later(1);
    await later(2);
    expect(got()).toEqual(["lead Needs someone", "responder Down"]);
  });

  test("are climbed however many other incidents are open", async () => {
    await setLevels([{ users: [p.lead.id] }, { afterMinutes: 10, users: [p.responder.id] }]);
    await go("down");
    const ids = Array.from({ length: 230 }, (_, index) => `00000000-dead-${String(index).padStart(4, "0")}-${website}`);
    await db.website.createMany({ data: ids.map((id) => ({ id, name: "Dead", url: "https://dead.example.com", project_id: project })) });
    await db.incident.createMany({ data: ids.map((id) => ({ id, website_id: id, ackToken: id, level: 99, teamToldAt: new Date() })) });
    // Its id is after all of theirs.
    await db.incident.updateMany({ where: { website_id: website }, data: { id: `ffffffff-${website}` } });
    await later(11);
    await db.website.deleteMany({ where: { id: { in: ids } } });
    expect(got()).toEqual(["lead Down", "responder Still down"]);
  });
});

describe("someone removed from the team during an incident", () => {
  const remove = () => db.teamMember.deleteMany({ where: { team_id: team, user_id: p.responder.id } });

  for (const [how, steps] of [
    ["by role", () => [{ roles: ["LEAD", "RESPONDER"] }]],
    ["typed in while they were in it", () => [{ emails: [p.lead.email, p.responder.email] }]],
  ] as const) {
    test(`can do nothing with their link and hears nothing more: ${how}`, async () => {
      await setLevels(steps());
      await go("down");
      const link = `/incident/ack/${linkOf(p.responder)}`;
      await remove();
      expect((await call(null, "GET", link)).status).toBe(404);
      for (const action of ["acknowledge", "unavailable"]) expect((await call(null, "POST", link, { action })).status).toBe(404);
      expect(await kinds()).toEqual(["opened", "told"]);
      await go("up");
      expect(got()).toEqual(["lead Back up", "lead Down", "responder Down"]);
    });
  }

  test("does not concern an address from outside", async () => {
    await setLevels([{ emails: ["dlguest@example.test"] }]);
    await go("down");
    const link = mails[0]!.text.match(/\/ack\/([\w-]+)/)![1]!;
    await setLevels([{ users: [p.lead.id] }]);
    expect((await call(null, "POST", `/incident/ack/${link}`)).status).toBe(200);
    await go("up");
    expect(mails.map((mail) => [mail.to, mail.subject])).toEqual([["dlguest@example.test", "Down: Shop"], ["dlguest@example.test", "Back up: Shop"]]);
  });
});

describe("a monitor that rests", () => {
  test("tells nobody, and what is open is closed, however it came to rest", async () => {
    for (const rest of [
      (pausedAt: Date | null) => db.project.update({ where: { id: project }, data: { pausedAt } }),
      (pausedAt: Date | null) => db.website.update({ where: { id: website }, data: { pausedAt } }),
    ]) {
      await db.incident.deleteMany({ where: { website_id: website } });
      mails.length = 0;
      mailDown = () => true;
      await go("down");
      mailDown = () => false;
      try {
        await rest(new Date());
        await later(60);
      } finally {
        await rest(null);
      }
      expect(mails).toEqual([]);
      expect((await incident()).events.at(-1)).toMatchObject({ kind: "resolved", text: "The monitor was paused" });
    }
  });

  test("can still try out its alerts", async () => {
    await db.website.update({ where: { id: website }, data: { pausedAt: new Date() } });
    try {
      expect((await call(p.lead, "POST", `/website/${website}/test-alert`)).status).toBe(201);
      await allSent();
      await later(1);
      expect(mails.map((mail) => mail.subject)).toEqual(Array(2).fill("Test: Down: Shop"));
      expect((await incident()).resolvedAt).toBeNull();
    } finally {
      await db.website.update({ where: { id: website }, data: { pausedAt: null } });
    }
  });
});

test("whoever was unavailable and takes it after all is told when it is over", async () => {
  await go("down");
  await away(p.responder);
  await call(null, "POST", `/incident/ack/${linkOf(p.responder)}`, { action: "acknowledge" });
  await go("up");
  expect(got()).toEqual(["lead Back up", "lead Down", "responder Back up", "responder Down"]);
  mails.length = 0;
  await go("down");
  await away(p.responder);
  expect((await call(p.responder, "POST", `/incident/${(await incident()).id}/ack`)).status).toBe(200);
  await go("up");
  expect(got()).toContain("responder Back up");
});

test("a certificate warning that reached nobody is tried again", async () => {
  const now = new Date();
  await db.website.update({ where: { id: website }, data: { certExpiresAt: new Date(now.getTime() + 43_200_000), certWarned: 7 } });
  mailDown = () => true;
  await warnCertificates(now);
  expect((await db.website.findUniqueOrThrow({ where: { id: website } })).certWarned).toBe(7);
  mailDown = () => false;
  await warnCertificates(now);
  await warnCertificates(now);
  expect(mails.map((mail) => mail.to).sort()).toEqual([p.lead.email, p.responder.email].sort());
});

test("a process that is stopped sends what is on its way first", async () => {
  let release = () => {};
  slow = new Promise((resolve) => (release = resolve));
  let asked = 0;
  mailDown = () => (asked++, false);
  const free = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = free.port;
  free.stop(true);
  // Started elsewhere, so that it reads no .env.
  const api = Bun.spawn([process.execPath, join(import.meta.dir, "../index.ts")], { cwd: tmpdir(), env: { ...process.env, PORT: String(port) }, stdout: "ignore", stderr: "ignore" });
  try {
    await until(() => fetch(`http://127.0.0.1:${port}/health`).then((answer) => answer.ok, () => false));
    await fetch(`http://127.0.0.1:${port}/api/v1/incident/report`, { method: "POST", headers: { "content-type": "application/json", "x-notify-secret": "test-secret" }, body: JSON.stringify({ websiteId: website, event: "down" }) });
    await until(async () => (await incident()).recipients.every((row) => row.sendAt! > new Date(Date.now() + 60_000)));
    api.kill("SIGTERM");
    await Bun.sleep(200);
    expect(api.exitCode).toBeNull();
    release();
    expect(await api.exited).toBe(0);
    expect([got(), asked]).toEqual([["lead Down", "responder Down"], 2]);
    expect((await incident()).recipients.every((row) => row.sendAt === null)).toBe(true);
  } finally {
    release();
    api.kill("SIGKILL");
  }
}, 30_000);
