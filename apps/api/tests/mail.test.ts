import { describe, expect, test } from "bun:test";
import { lasting, mailFor, type Notice } from "../utils/alert-messages";

// What the emails say and link to. No database: these are only words.

const startedAt = new Date("2026-12-25T14:02:00Z");
const notice = (over: Partial<Notice> = {}): Notice => ({
  kind: "down",
  org: "acme",
  sender: { org: "Acme & Co", team: "Platform", teamId: "t1" },
  monitor: { id: "m1", name: "Shop <b>", url: "https://shop.example.test/a/b?x=1&y=2", project: "Store" },
  incident: { id: "i1", startedAt, cause: "It answered with 503", statusCode: 503, test: false },
  at: new Date("2026-12-25T15:14:00Z"),
  level: "1 of 2",
  actor: "Meera",
  certExpiresAt: undefined,
  ...over,
});
const member = { token: "tok", member: true };
const outside = { token: "tok", member: false };
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1]!);

describe("alert emails", () => {
  test("carry the icon, the state and the three actions, in that order", () => {
    const { html, text, subject } = mailFor(notice(), member);
    expect(subject).toBe("Down: Shop <b>");
    expect(html).toMatch(/<img src="https?:\/\/[^"]+\/mail-icon\.png"/);
    const places = ["mail-icon.png", ">Down<", "is down</h1>", ">Acknowledge<", ">View incident<", ">I&#39;m unavailable<"].map((part) => html.indexOf(part));
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(places).not.toContain(-1);
    expect(text).toContain("Level: 1 of 2");
  });

  test("escape names and addresses", () => {
    const { html } = mailFor(notice(), member);
    expect(html).not.toContain("<b>");
    expect(html).toContain("Shop &lt;b&gt;");
    expect(html).toContain("Acme &amp; Co");
    expect(hrefs(html)).toContain("https://shop.example.test/a/b?x=1&amp;y=2");
  });

  test("link an address only when it is a web page", () => {
    const at = (url: string) => mailFor(notice({ monitor: { id: "m1", name: "Db", url, project: null } }), member).html;
    expect(at("db.example.test:5432")).toContain("db.example.test:5432");
    expect(hrefs(at("db.example.test:5432")).join()).not.toContain("5432");
    expect(hrefs(at("javascript:alert(1)")).join()).not.toContain("javascript");
  });

  test("end with why they came, and links the reader can open", () => {
    const inside = mailFor(notice(), member);
    expect(inside.text).toContain("because the alerts of the Platform team at Acme & Co include you");
    expect(hrefs(inside.html).some((url) => url.endsWith("/o/acme/settings/teams/t1"))).toBe(true);
    const guest = mailFor(notice(), outside);
    expect(guest.text).toContain("added this address to its alerts");
    expect(guest.html + guest.text).not.toContain("/o/acme");
    for (const mail of [inside, guest]) expect(mail.text).toContain("Built by BearerOP: https://www.bearerop.in");
    expect(mailFor(notice({ sender: { org: "Acme", team: "Web team", teamId: "t1" } }), member).text).toContain("the Web team at Acme");
  });

  test("say when it ended only once it has", () => {
    expect(mailFor(notice(), member).text).not.toContain("Ended:");
    expect(mailFor(notice({ kind: "acknowledged" }), member).text).not.toContain("Ended:");
    for (const kind of ["up", "closed", "test-over"] as const) expect(mailFor(notice({ kind }), member).text).toMatch(/Ended: 25 Dec 2026\D+15:14 UTC/);
    expect(mailFor(notice({ kind: "up" }), member).text).toContain("It was down for 1 hour 12 minutes.");
  });

  test("write durations out", () => {
    const after = (minutes: number) => lasting(startedAt, new Date(startedAt.getTime() + minutes * 60_000));
    expect([0, 1, 59, 60, 61, 1440, 1500, 2940].map(after)).toEqual(["1 minute", "1 minute", "59 minutes", "1 hour", "1 hour 1 minute", "1 day", "1 day 1 hour", "2 days 1 hour"]);
  });
});
