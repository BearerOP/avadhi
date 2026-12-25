import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { call, cleanUp, db, mails, person, RUN, type Person } from "./setup";

const p = {} as Record<"owner" | "admin" | "lead" | "responder" | "viewer" | "otherTeam" | "outsider" | "guest", Person>;
let org = "";
let general = "";
let second = "";
let website = "";
let project = "";
let page = "";
let incident = "";

const linkIn = (text: string) => text.match(/\/invite\/([\w-]+)/)?.[1] ?? "";
const lastMail = (to: string) => mails.filter((mail) => mail.to === to).at(-1);

async function join(who: Person, body: object) {
  const sent = await call(p.owner, "POST", `/org/${org}/invitations`, { email: who.email, ...body });
  expect(sent.status).toBe(201);
  const accepted = await call(who, "POST", `/invite/${linkIn(lastMail(who.email)!.text)}/accept`);
  expect(accepted).toMatchObject({ status: 200, data: { org } });
}

beforeAll(async () => {
  for (const name of ["owner", "admin", "lead", "responder", "viewer", "otherTeam", "outsider", "guest"] as const) p[name] = await person(name);
  org = (await call(p.owner, "POST", "/org", { name: "Acme & Söhne" })).data.slug;
  await call(p.outsider, "POST", "/org", { name: "Elsewhere" });
  general = (await call(p.owner, "GET", "/org")).data[0].teams[0].id;
  second = (await call(p.owner, "POST", `/org/${org}/teams`, { name: "Second" })).data.id;

  await join(p.admin, { orgRole: "ADMIN" });
  await join(p.lead, { teamId: general, teamRole: "LEAD" });
  await join(p.responder, { teamId: general, teamRole: "RESPONDER" });
  await join(p.viewer, { teamId: general, teamRole: "VIEWER" });
  await join(p.otherTeam, { teamId: second, teamRole: "LEAD" });

  const created = await call(p.owner, "POST", "/website", { name: "Site", url: "https://example.com", teamId: general, projectName: "Shop" });
  website = created.data.id;
  project = created.data.project_id;
  page = (await call(p.owner, "POST", "/status-page", { title: "Shop", slug: `s-${Date.now().toString(36)}`, services: [website], teamId: general })).data.id;
  incident = (await db.incident.create({ data: { website_id: website, ackToken: `ack-${Date.now()}` } })).id;
});
afterAll(cleanUp);

describe("a team's things", () => {
  // [method, path, body, may a responder, may a viewer]. Those that change
  // something are sent so that doing them for real is harmless.
  const routes = (): [string, string, unknown, number, number][] => [
    ["GET", `/website/${website}/summary`, undefined, 200, 200],
    ["GET", `/website/${website}/incident`, undefined, 200, 200],
    ["GET", `/website/${website}/place`, undefined, 200, 200],
    ["GET", `/website/${website}/settings`, undefined, 200, 403],
    ["PUT", `/website/${website}/paused`, { paused: false }, 200, 403],
    ["PUT", `/project/${project}/paused`, { paused: false }, 200, 403],
    ["POST", `/website/test`, { id: website, url: "" }, 400, 403],
    ["GET", `/project/${project}/escalation`, undefined, 200, 200],
    ["PATCH", `/website/${website}`, { name: "Site" }, 200, 403],
    ["PATCH", `/project/${project}`, { name: "Shop" }, 200, 403],
    ["PUT", `/project/${project}/escalation`, { steps: [] }, 200, 403],
    ["PATCH", `/status-page/${page}`, { title: "Shop" }, 200, 403],
    ["POST", `/incident/${incident}/ack`, undefined, 200, 403],
    ["GET", `/incident/${incident}`, undefined, 200, 200],
    ["POST", `/incident/${incident}/comments`, { text: "" }, 400, 403],
    ["POST", `/incident/${incident}/unavailable`, undefined, 400, 400],
    ["GET", `/team/${general}/alerts`, undefined, 200, 200],
    ["PUT", `/team/${general}/alerts`, { steps: [] }, 200, 403],
    ["POST", `/team/${general}/channels`, { kind: "SLACK", name: "" }, 400, 403],
    ["DELETE", `/team/${general}/channels/none`, undefined, 404, 403],
    ["POST", `/team/${general}/channels/none/test`, undefined, 404, 403],
    ["POST", `/website`, { name: "", url: "", projectId: project }, 400, 400],
    ["POST", `/website/bulk`, { ids: [website], action: "resume" }, 200, 403],
  ];

  test("work for the team and for owners and admins", async () => {
    for (const [method, path, body, responder, viewer] of routes()) {
      for (const who of ["owner", "admin", "lead", "responder"] as const) {
        expect([who, method, path, (await call(p[who], method, path, body)).status]).toEqual([who, method, path, responder]);
      }
      expect(["viewer", method, path, (await call(p.viewer, method, path, body)).status]).toEqual(["viewer", method, path, viewer]);
    }
  });

  test("do not exist for another team, another organization or nobody", async () => {
    const all = [
      ...routes().filter(([, path]) => path !== "/website"),
      ["GET", `/website/${website}/meta`, undefined],
      ["DELETE", `/website/${website}`, undefined],
      ["DELETE", `/project/${project}`, undefined],
      ["DELETE", `/status-page/${page}`, undefined],
      ["POST", `/website`, { name: "X", url: "https://x.example", projectId: project }],
      ["POST", `/website`, { name: "X", url: "https://x.example", teamId: general }],
      ["POST", `/status-page`, { title: "X", slug: "x-x-x", services: [], teamId: general }],
    ] as [string, string, unknown][];
    for (const [method, path, body] of all) {
      for (const who of ["otherTeam", "outsider"] as const) {
        expect([who, method, path, (await call(p[who], method, path, body)).status]).toEqual([who, method, path, 404]);
      }
      expect(["nobody", method, path, (await call(null, method, path, body)).status]).toEqual(["nobody", method, path, 401]);
    }
    expect((await db.website.count({ where: { id: website } })) + (await db.statusPage.count({ where: { id: page } }))).toBe(2);
  });

  test("lists hold only what the person's teams own", async () => {
    const names = async (who: Person) => (await call(who, "GET", `/website/overview?org=${org}`)).data.services.map((service: any) => service.name);
    expect(await names(p.viewer)).toEqual(["Site"]);
    expect(await names(p.admin)).toEqual(["Site"]);
    expect(await names(p.otherTeam)).toEqual([]);
    expect((await call(p.otherTeam, "GET", `/status-page?org=${org}`)).data).toEqual([]);
    expect((await call(p.outsider, "GET", `/website/overview?org=${org}`)).status).toBe(404);
    expect((await call(p.outsider, "GET", `/status-page?org=${org}`)).status).toBe(404);
  });

  test("a status page takes only its own team's services", async () => {
    const foreign = await call(p.otherTeam, "POST", "/status-page", { title: "X", slug: "x-y-z", services: [website], teamId: second });
    expect(foreign).toMatchObject({ status: 400, field: "services" });
  });

  test("moving a project to another team takes it off the first team's pages", async () => {
    expect((await call(p.lead, "PATCH", `/project/${project}`, { teamId: second })).status).toBe(404);
    expect((await call(p.admin, "PATCH", `/project/${project}`, { teamId: second })).status).toBe(200);
    expect((await call(p.viewer, "GET", `/website/${website}/summary`)).status).toBe(404);
    expect((await call(p.otherTeam, "GET", `/website/${website}/summary`)).status).toBe(200);
    expect(await db.statusPageService.count({ where: { website_id: website } })).toBe(0);
    expect((await call(p.admin, "PATCH", `/project/${project}`, { teamId: general })).status).toBe(200);
  });
});

describe("people and roles", () => {
  test("only owners and admins manage the organization", async () => {
    for (const who of ["lead", "responder", "viewer"] as const) {
      expect((await call(p[who], "PATCH", `/org/${org}`, { name: "Mine" })).status).toBe(403);
      expect((await call(p[who], "POST", `/org/${org}/teams`, { name: "Mine" })).status).toBe(403);
      expect((await call(p[who], "PATCH", `/org/${org}/members/${p[who].id}`, { role: "OWNER" })).status).toBe(403);
      expect((await call(p[who], "DELETE", `/org/${org}/members/${p.admin.id}`)).status).toBe(403);
      expect((await call(p[who], "GET", `/org/${org}/audit`)).status).toBe(403);
    }
    for (const path of [`/org/${org}/people`, `/org/${org}/audit`]) expect((await call(p.outsider, "GET", path)).status).toBe(404);
  });

  test("an admin cannot make, unmake or remove an owner", async () => {
    expect((await call(p.admin, "PATCH", `/org/${org}/members/${p.admin.id}`, { role: "OWNER" })).status).toBe(403);
    expect((await call(p.admin, "PATCH", `/org/${org}/members/${p.owner.id}`, { role: "MEMBER" })).status).toBe(403);
    expect((await call(p.admin, "DELETE", `/org/${org}/members/${p.owner.id}`)).status).toBe(403);
    expect((await call(p.admin, "POST", `/org/${org}/invitations`, { email: "x@example.test", orgRole: "OWNER" })).status).toBe(403);
  });

  test("the last owner stays, even when two owners leave at once", async () => {
    expect((await call(p.owner, "DELETE", `/org/${org}/members/${p.owner.id}`)).status).toBe(409);
    expect((await call(p.owner, "PATCH", `/org/${org}/members/${p.owner.id}`, { role: "ADMIN" })).status).toBe(409);
    expect((await call(p.owner, "PATCH", `/org/${org}/members/${p.admin.id}`, { role: "OWNER" })).status).toBe(200);
    const both = await Promise.all([
      call(p.owner, "PATCH", `/org/${org}/members/${p.owner.id}`, { role: "ADMIN" }),
      call(p.admin, "PATCH", `/org/${org}/members/${p.admin.id}`, { role: "ADMIN" }),
    ]);
    expect(both.map((answer) => answer.status).sort()).toEqual([200, 409]);
    await db.orgMember.updateMany({ where: { user_id: p.owner.id }, data: { role: "OWNER" } });
    await db.orgMember.updateMany({ where: { user_id: p.admin.id }, data: { role: "ADMIN" } });
  });

  test("a lead invites members to their own team and nothing wider", async () => {
    const invite = (body: object) => call(p.lead, "POST", `/org/${org}/invitations`, { email: p.guest.email, ...body });
    expect((await invite({ teamId: second })).status).toBe(404);
    expect((await invite({})).status).toBe(403);
    expect((await invite({ teamId: general, orgRole: "ADMIN" })).status).toBe(403);
    expect((await call(p.responder, "POST", `/org/${org}/invitations`, { email: p.guest.email, teamId: general })).status).toBe(403);
    expect((await invite({ teamId: general, teamRole: "VIEWER" })).status).toBe(201);
    expect((await invite({ teamId: general })).status).toBe(409);
  });

  test("an invitation opens for its own address, once, and not after it is replaced", async () => {
    const first = linkIn(lastMail(p.guest.email)!.text);
    expect(lastMail(p.guest.email)!.html).toContain("Acme &amp; Söhne");
    expect((await call(null, "GET", `/invite/${first}`)).data).toMatchObject({ organization: "Acme & Söhne", team: "General" });
    expect((await call(null, "POST", `/invite/${first}/accept`)).status).toBe(401);
    expect((await call(p.outsider, "POST", `/invite/${first}/accept`)).status).toBe(403);

    const id = (await call(p.lead, "GET", `/org/${org}/people`)).data.invitations[0].id;
    expect((await call(p.otherTeam, "DELETE", `/org/${org}/invitations/${id}`)).status).toBe(404);
    expect((await call(p.lead, "POST", `/org/${org}/invitations/${id}/resend`)).status).toBe(429);
    await db.invitation.update({ where: { id }, data: { sentAt: new Date(0) } });
    expect((await call(p.lead, "POST", `/org/${org}/invitations/${id}/resend`)).status).toBe(200);
    expect((await call(p.guest, "POST", `/invite/${first}/accept`)).status).toBe(404);

    const latest = linkIn(lastMail(p.guest.email)!.text);
    await db.invitation.update({ where: { id }, data: { expiresAt: new Date(0) } });
    expect((await call(p.guest, "POST", `/invite/${latest}/accept`)).status).toBe(410);
    await db.invitation.update({ where: { id }, data: { expiresAt: new Date(Date.now() + 60_000) } });
    const twice = await Promise.all([1, 2].map(() => call(p.guest, "POST", `/invite/${latest}/accept`)));
    expect(twice.map((answer) => answer.status).sort()).toEqual([200, 404]);
    expect(await db.invitation.findFirst({ where: { tokenHash: latest } })).toBeNull();
  });

  test("a removed member loses access at once and leaves the alert levels", async () => {
    await call(p.owner, "PUT", `/project/${project}/escalation`, {
      steps: [{ emails: [p.guest.email] }, { afterMinutes: 10, emails: [p.guest.email, p.lead.email] }],
    });
    expect((await call(p.guest, "GET", `/website/${website}/summary`)).status).toBe(200);
    expect((await call(p.owner, "DELETE", `/org/${org}/members/${p.guest.id}`)).status).toBe(200);
    expect((await call(p.guest, "GET", `/website/${website}/summary`)).status).toBe(404);
    expect((await call(p.guest, "GET", "/org")).data).toEqual([]);
    expect(await db.teamMember.count({ where: { user_id: p.guest.id } })).toBe(0);
    expect((await call(p.owner, "GET", `/project/${project}/escalation`)).data.policy.steps).toEqual([{ afterMinutes: 0, emails: [p.lead.email], users: [], roles: [], channels: [] }]);
    await call(p.owner, "PUT", `/project/${project}/escalation`, { steps: [] });
  });

  test("with no levels saved, the team's leads and responders are told", async () => {
    const { levels, custom } = (await call(p.owner, "GET", `/project/${project}/escalation`)).data;
    expect(custom).toBe(false);
    expect(levels).toHaveLength(1);
    expect(levels[0].who.map((who: { name: string }) => who.name).sort()).toEqual(["lead", "owner", "responder"]);
  });

  test("a team with projects, and the last team, cannot be deleted", async () => {
    expect((await call(p.owner, "DELETE", `/org/${org}/teams/${general}`)).status).toBe(409);
    expect((await call(p.lead, "DELETE", `/org/${org}/teams/${general}`)).status).toBe(403);
    expect((await call(p.admin, "DELETE", `/org/${org}/teams/${second}`)).status).toBe(200);
  });

  test("invitations stop at the daily limit, however many are revoked", async () => {
    const o = await db.organization.findUniqueOrThrow({ where: { slug: org } });
    const sent = await db.auditEntry.count({ where: { org_id: o.id, action: { startsWith: "invitation." }, NOT: { action: "invitation.accepted" } } });
    await db.auditEntry.createMany({ data: Array.from({ length: 20 - sent }, () => ({ org_id: o.id, actor: "x", action: "invitation.sent" })) });
    expect((await call(p.owner, "POST", `/org/${org}/invitations`, { email: "late@example.test", teamId: general })).status).toBe(429);
  });
});

test("the old open sign-up routes are gone", async () => {
  for (const [method, path] of [["POST", "/user/auth/register"], ["POST", "/user/auth/login"], ["GET", "/auth/google"], ["POST", "/notify/email"]] as const) {
    expect((await call(null, method, path, method === "POST" ? {} : undefined)).status).toBe(404);
  }
});

describe("an organization as a whole", () => {
  test("is exported by who manages it, without anything secret", async () => {
    const boss = await person("exporter");
    const slug = (await call(boss, "POST", "/org", { name: "Export" })).data.slug;
    const teamId = (await call(boss, "GET", "/org")).data[0].teams[0].id;
    await call(boss, "POST", "/website", { name: "Api", url: "https://example.com", teamId, auth: { user: "ann", password: "hunter2" }, headers: [{ name: "X-Key", value: "s3cret" }] });
    await call(boss, "POST", `/team/${teamId}/channels`, { kind: "WEBHOOK", name: "ops", url: "http://127.0.0.1:9/hidden-path" });
    const answer = await call(boss, "GET", `/org/${slug}/export`);
    expect(answer.status).toBe(200);
    expect(answer.data).toMatchObject({ organization: { slug }, monitors: [{ name: "Api", authUser: "ann", headers: ["X-Key"] }], teams: [{ channels: [{ name: "ops" }] }] });
    expect(answer.data.monitors[0].days.length).toBe(90);
    const text = JSON.stringify(answer.data);
    for (const hidden of ["hunter2", "s3cret", "hidden-path", "authSecret", "token", "Token"]) expect([hidden, text.includes(hidden)]).toEqual([hidden, false]);
    expect((await call(p.lead, "GET", `/org/${org}/export`)).status).toBe(403);
    expect((await call(p.outsider, "GET", `/org/${org}/export`)).status).toBe(404);
  });

  test("is deleted by an owner who types its name, with everything in it", async () => {
    const boss = await person("deleter");
    const slug = (await call(boss, "POST", "/org", { name: "Short lived" })).data.slug;
    const teamId = (await call(boss, "GET", "/org")).data[0].teams[0].id;
    const site = (await call(boss, "POST", "/website", { name: "Gone", url: "https://example.com", teamId })).data.id;
    await db.incident.create({ data: { website_id: site, ackToken: `del-${Date.now()}` } });
    expect((await call(boss, "DELETE", `/org/${slug}`, { name: "short" })).status).toBe(400);
    expect((await call(p.outsider, "DELETE", `/org/${slug}`, { name: "Short lived" })).status).toBe(404);
    expect((await call(p.admin, "DELETE", `/org/${org}`, { name: "Acme & Söhne" })).status).toBe(403);
    expect((await call(boss, "DELETE", `/org/${slug}`, { name: "Short lived" })).status).toBe(200);
    expect(await Promise.all([db.website.count({ where: { id: site } }), db.team.count({ where: { id: teamId } }), db.incident.count({ where: { website_id: site } })])).toEqual([0, 0, 0]);
    expect((await call(boss, "GET", "/org")).data).toEqual([]);
  });

  test("shows its usage to everyone in it, and to nobody else", async () => {
    expect((await call(p.viewer, "GET", `/org/${org}/usage`)).data.monitors).toMatchObject({ limit: 50 });
    expect((await call(p.outsider, "GET", `/org/${org}/usage`)).status).toBe(404);
  });
});

describe("authority that ends", () => {
  let count = 0;
  /** An organization of its own: a boss, and people with the roles asked for. */
  async function make(roles: Record<string, { org?: "OWNER" | "ADMIN"; team?: "LEAD" | "RESPONDER" | "VIEWER" }>) {
    const prefix = `a${++count}`;
    const boss = await person(`${prefix}boss`);
    const slug: string = (await call(boss, "POST", "/org", { name: `Authority ${prefix}` })).data.slug;
    const { id: orgId, teams } = await db.organization.findUniqueOrThrow({ where: { slug }, include: { teams: true } });
    const team = teams[0]!.id;
    const who: Record<string, Person> = { boss };
    for (const [name, role] of Object.entries(roles)) {
      who[name] = await person(`${prefix}${name}`);
      await db.orgMember.create({ data: { org_id: orgId, user_id: who[name].id, role: role.org ?? "MEMBER" } });
      if (role.team) await db.teamMember.create({ data: { team_id: team, user_id: who[name].id, role: role.team } });
    }
    let guests = 0;
    const invite = async (from: string, body: object) => {
      const guest = await person(`${prefix}guest${++guests}`);
      const sent = await call(who[from]!, "POST", `/org/${slug}/invitations`, { email: guest.email, ...body });
      expect(sent.status).toBe(201);
      return { guest, id: sent.data.id as string, token: linkIn(lastMail(guest.email)!.text) };
    };
    const open = async () => (await db.invitation.findMany({ where: { org_id: orgId }, orderBy: { createdAt: "asc" } })).map((invitation) => invitation.id);
    return { who, slug, orgId, team, invite, open };
  }

  test("invitations go with whoever sent them, and only those", async () => {
    const { who, slug, orgId, team, invite, open } = await make({ mallory: { org: "ADMIN" }, leaver: { org: "ADMIN" } });
    const back = await invite("mallory", { orgRole: "ADMIN" });
    const plain = await invite("mallory", { teamId: team });
    const left = await invite("leaver", { teamId: team });
    const kept = await invite("boss", { orgRole: "ADMIN" });
    expect((await call(who.boss!, "DELETE", `/org/${slug}/members/${who.mallory!.id}`)).status).toBe(200);
    expect((await call(back.guest, "POST", `/invite/${back.token}/accept`)).status).toBe(404);
    expect(await open()).toEqual([left.id, kept.id]);
    expect((await call(who.leaver!, "DELETE", `/org/${slug}/members/${who.leaver!.id}`)).status).toBe(200);
    expect(await open()).toEqual([kept.id]);
    const revoked = await db.auditEntry.findMany({ where: { org_id: orgId, action: "invitation.revoked" }, select: { target: true } });
    expect(revoked.map((entry) => entry.target).sort()).toEqual([back.guest.email, plain.guest.email, left.guest.email].sort());
  });

  test("a demotion takes back only what it no longer covers", async () => {
    const { who, slug, team, invite, open } = await make({ second: { org: "OWNER", team: "LEAD" } });
    const owner = await invite("second", { orgRole: "OWNER" });
    const admin = await invite("second", { orgRole: "ADMIN" });
    const loose = await invite("second", {});
    const inTeam = await invite("second", { teamId: team, teamRole: "LEAD" });
    const role = (next: string) => call(who.boss!, "PATCH", `/org/${slug}/members/${who.second!.id}`, { role: next });
    expect(await open()).toEqual([owner.id, admin.id, loose.id, inTeam.id]);
    expect((await role("ADMIN")).status).toBe(200);
    expect(await open()).toEqual([admin.id, loose.id, inTeam.id]);
    expect((await role("MEMBER")).status).toBe(200);
    expect(await open()).toEqual([inTeam.id]);
    // Still a lead, until they are not.
    expect((await call(who.boss!, "PUT", `/org/${slug}/teams/${team}/members/${who.second!.id}`, { role: "RESPONDER" })).status).toBe(200);
    expect(await open()).toEqual([]);
  });

  test("a lead who leaves the team takes their invitations along", async () => {
    const { who, slug, team, invite, open } = await make({ lead: { team: "LEAD" } });
    await invite("lead", { teamId: team, teamRole: "LEAD" });
    expect((await call(who.lead!, "DELETE", `/org/${slug}/teams/${team}/members/${who.lead!.id}`)).status).toBe(200);
    expect(await open()).toEqual([]);
  });

  test("accepting asks again whether the sender may still invite", async () => {
    const { who, orgId, team, invite } = await make({ admin: { org: "ADMIN" } });
    const [wide, plain, orphanAdmin, orphan] = [await invite("admin", { orgRole: "ADMIN" }), await invite("boss", { teamId: team }), await invite("boss", { orgRole: "ADMIN" }), await invite("boss", { teamId: team })];
    // Straight in the database, past the routes that withdraw them.
    await db.orgMember.update({ where: { org_id_user_id: { org_id: orgId, user_id: who.admin!.id } }, data: { role: "MEMBER" } });
    await db.invitation.updateMany({ where: { id: { in: [orphanAdmin.id, orphan.id] } }, data: { invited_by: null } });
    const accept = async ({ guest, token }: typeof wide) => (await call(guest, "POST", `/invite/${token}/accept`)).status;
    expect([await accept(wide), await accept(plain), await accept(orphanAdmin), await accept(orphan)]).toEqual([410, 200, 410, 200]);
    expect(await db.orgMember.count({ where: { user_id: { in: [wide.guest.id, orphanAdmin.guest.id] } } })).toBe(0);
  });

  test("only who could send an invitation may renew or withdraw it", async () => {
    const { who, slug, team, invite, open } = await make({ admin: { org: "ADMIN" }, lead: { team: "LEAD" } });
    const owner = await invite("boss", { orgRole: "OWNER", teamId: team });
    const admin = await invite("boss", { orgRole: "ADMIN", teamId: team });
    const member = await invite("boss", { teamId: team });
    await db.invitation.updateMany({ where: { id: { in: await open() } }, data: { sentAt: new Date(0), expiresAt: new Date(0) } });

    const mine = async (from: string) => Object.fromEntries((await call(who[from]!, "GET", `/org/${slug}/people`)).data.invitations.map((entry: any) => [entry.id, entry.canManage]));
    expect(await mine("boss")).toEqual({ [owner.id]: true, [admin.id]: true, [member.id]: true });
    expect(await mine("admin")).toEqual({ [owner.id]: false, [admin.id]: true, [member.id]: true });
    expect(await mine("lead")).toEqual({ [owner.id]: false, [admin.id]: false, [member.id]: true });

    const path = (id: string) => `/org/${slug}/invitations/${id}`;
    for (const [from, id] of [["lead", admin.id], ["lead", owner.id], ["admin", owner.id]] as const) {
      expect((await call(who[from]!, "POST", `${path(id)}/resend`)).status).toBe(403);
      expect((await call(who[from]!, "DELETE", path(id))).status).toBe(403);
    }
    expect((await call(who.lead!, "POST", `${path(member.id)}/resend`)).status).toBe(200);
    // It is the lead's now, and goes when they do.
    expect((await db.invitation.findUniqueOrThrow({ where: { id: member.id } })).invited_by).toBe(who.lead!.id);
    expect((await call(who.admin!, "DELETE", path(admin.id))).status).toBe(200);
    await call(who.boss!, "DELETE", `/org/${slug}/members/${who.lead!.id}`);
    expect(await open()).toEqual([owner.id]);
  });

  test("who no longer sees a team leaves its levels and its projects' levels", async () => {
    const { who, slug, orgId, team } = await make({ bob: { team: "RESPONDER" }, wide: { org: "ADMIN" } });
    const other = (await call(who.boss!, "POST", `/org/${slug}/teams`, { name: "Other" })).data.id as string;
    await db.teamMember.create({ data: { team_id: other, user_id: who.bob!.id } });
    const projects = await Promise.all(["Own", "Mixed"].map((name) => db.project.create({ data: { name, team_id: team } })));
    const [bob, wide, boss] = [who.bob!.id, who.wide!.id, who.boss!.id];
    const set = async (path: string, steps: object[]) => expect((await call(who.boss!, "PUT", path, { steps })).status).toBe(200);
    await set(`/team/${team}/alerts`, [{ users: [bob] }, { afterMinutes: 5, users: [bob, wide] }, { afterMinutes: 9, users: [boss] }]);
    await set(`/project/${projects[0]!.id}/escalation`, [{ users: [bob] }]);
    await set(`/project/${projects[1]!.id}/escalation`, [{ users: [wide] }, { afterMinutes: 5, emails: ["x@example.test"], users: [bob] }]);
    await set(`/team/${other}/alerts`, [{ users: [bob] }]);
    const levels = async (owner: object) => (await db.escalationStep.findMany({ where: owner, orderBy: { position: "asc" } })).map((step) => [step.position, step.afterMinutes, step.users]);

    expect((await call(who.boss!, "DELETE", `/org/${slug}/teams/${team}/members/${bob}`)).status).toBe(200);
    expect(await levels({ team_id: team })).toEqual([[1, 0, [wide]], [2, 9, [boss]]]);
    expect(await levels({ project_id: projects[0]!.id })).toEqual([]);
    expect(await levels({ project_id: projects[1]!.id })).toEqual([[1, 0, [wide]], [2, 5, []]]);
    // They are still in the other team.
    expect(await levels({ team_id: other })).toEqual([[1, 0, [bob]]]);

    // An admin outside the team sees it, until they are no admin.
    expect((await call(who.boss!, "GET", `/team/${team}/alerts`)).data.people.map((entry: any) => entry.id)).toContain(wide);
    expect((await call(who.boss!, "PATCH", `/org/${slug}/members/${wide}`, { role: "MEMBER" })).status).toBe(200);
    expect(await levels({ team_id: team })).toEqual([[1, 0, [boss]]]);
    expect(await levels({ project_id: projects[1]!.id })).toEqual([[1, 0, []]]);
    expect((await call(who.boss!, "GET", `/team/${team}/alerts`)).data.people.map((entry: any) => entry.id)).toEqual([boss]);
    expect(await db.escalationStep.count({ where: { OR: [{ team: { org_id: orgId } }, { project: { team: { org_id: orgId } } }], users: { has: wide } } })).toBe(0);
  });
});

describe("pausing and resuming", () => {
  const down = { failStreak: 3, failingSince: new Date("2026-01-01T00:00:00Z"), nextCheckAt: new Date("2099-01-01T00:00:00Z") };
  const make = async (name: string) => {
    const { id, project_id } = (await call(p.owner, "POST", "/website", { name, url: "https://example.com", teamId: general })).data;
    await db.website.update({ where: { id }, data: down });
    await db.incident.create({ data: { website_id: id, ackToken: `${name}-${RUN}`, acknowledgedAt: new Date() } });
    return { id, project_id } as { id: string; project_id: string };
  };
  const openOf = (id: string) => db.incident.count({ where: { website_id: id, resolvedAt: null } });
  const row = (id: string) => db.website.findUniqueOrThrow({ where: { id } });

  test("resuming what runs leaves its outage alone, and what was paused starts afresh", async () => {
    const [running, resting] = [await make("Running"), await make("Resting")];
    expect((await call(p.responder, "PUT", `/website/${resting.id}/paused`, { paused: true })).status).toBe(200);
    expect(await openOf(resting.id)).toBe(0);
    // A check that ended after the pause, and one that never ran.
    await db.website.update({ where: { id: resting.id }, data: { ...down, queuedAt: new Date() } });

    expect((await call(p.responder, "POST", "/website/bulk", { ids: [running.id, resting.id], action: "resume" })).data).toEqual({ changed: 1, held: 0 });
    await call(p.responder, "PUT", `/website/${running.id}/paused`, { paused: false });
    await call(p.responder, "PUT", `/project/${running.project_id}/paused`, { paused: false });
    expect(await openOf(running.id)).toBe(1);
    expect(await row(running.id)).toMatchObject({ ...down, pausedAt: null });
    const fresh = await row(resting.id);
    expect(fresh).toMatchObject({ pausedAt: null, failStreak: 0, failingSince: null, queuedAt: null });
    expect(fresh.nextCheckAt.getTime()).toBeLessThanOrEqual(Date.now());

    expect((await call(p.responder, "POST", "/website/bulk", { ids: [running.id, resting.id], action: "pause" })).data).toEqual({ changed: 2, held: 0 });
    expect(await openOf(running.id)).toBe(0);
  });

  test("pausing once more closes what a pause that failed left open", async () => {
    const { id, project_id } = await make("Halfway");
    const press = [["PUT", `/website/${id}/paused`, { paused: true }], ["POST", "/website/bulk", { ids: [id], action: "pause" }], ["PUT", `/project/${project_id}/paused`, { paused: true }]] as const;
    await db.website.update({ where: { id }, data: { pausedAt: new Date() } });
    await db.project.update({ where: { id: project_id }, data: { pausedAt: new Date() } });
    for (const [method, path, body] of press) {
      await db.incident.updateMany({ where: { website_id: id }, data: { resolvedAt: null } });
      expect((await call(p.responder, method, path, body)).status).toBe(200);
      expect(await openOf(id)).toBe(0);
    }
  });

  test("a project resumes its own, and not a monitor paused by itself", async () => {
    const [a, b] = [await make("Together A"), await make("Together B")];
    await call(p.owner, "PATCH", `/website/${b.id}`, { projectId: a.project_id });
    const project = (paused: boolean) => call(p.responder, "PUT", `/project/${a.project_id}/paused`, { paused });
    await call(p.responder, "PUT", `/website/${b.id}/paused`, { paused: true });
    expect(await openOf(a.id)).toBe(1);
    expect((await project(true)).status).toBe(200);
    expect(await openOf(a.id)).toBe(0);
    await db.website.updateMany({ where: { id: { in: [a.id, b.id] } }, data: down });
    expect((await project(false)).status).toBe(200);
    expect(await row(a.id)).toMatchObject({ failStreak: 0, failingSince: null });
    expect((await row(b.id)).pausedAt).not.toBeNull();
  });
});

test("a new address starts the certificate warnings over, other changes do not", async () => {
  const { id } = (await call(p.owner, "POST", "/website", { name: "Cert", url: "https://example.com", teamId: general })).data;
  const old = { certExpiresAt: new Date(), certWarned: 1 };
  const change = async (body: object) => {
    await db.website.update({ where: { id }, data: old });
    expect((await call(p.owner, "PATCH", `/website/${id}`, body)).status).toBe(200);
    return db.website.findUniqueOrThrow({ where: { id } });
  };
  expect(await change({ url: "https://example.com", intervalSeconds: 60 })).toMatchObject(old);
  expect(await change({ url: "https://example.org" })).toMatchObject({ certExpiresAt: null, certWarned: null });
  expect(await change({ type: "TCP", url: "example.org", port: 443 })).toMatchObject({ certExpiresAt: null, certWarned: null });
});
