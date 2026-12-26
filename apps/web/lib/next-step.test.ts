import { describe, expect, test } from "bun:test";
import { nextStep, testedKey, toldText, type Situation } from "./next-step";

const T = Date.UTC(2026, 11, 26, 10);
const who = (...names: string[]) => names.map((name) => ({ name, channel: name.startsWith("#") }));
const levels = [{ afterMinutes: 0, who: who("Ann") }, { afterMinutes: 10, who: who("Bo", "#ops") }];
const up = { status: "up", paused: null, confirming: false, lastError: null, type: "HTTP" } as const;
const at = (more: Omit<Partial<Situation>, "service"> & { service?: Partial<Situation["service"]> } = {}) =>
  nextStep({ teamId: "t", canOperate: true, now: T, pausedProject: null, levels, open: null, ...more, service: { ...up, ...more.service } });
const outage = { startedAt: new Date(T - 540_000).toISOString(), notified: 1, acknowledgedAt: null, acknowledgedBy: null };

describe("who is told", () => {
  test("reads as a sentence, and leaves out levels that reach nobody", () => {
    expect(toldText(levels)).toBe("Tells Ann at once, then Bo and #ops after 10 min");
    expect(toldText([{ afterMinutes: 0, who: who("A", "B", "C", "D") }])).toBe("Tells A, B and 2 more at once");
    expect(toldText([...levels, ...levels])).toBe("Tells Ann at once, then Bo and #ops after 10 min, then 2 more levels");
    expect(toldText([{ afterMinutes: 0, who: [] }])).toBe("Nobody is told yet");
  });
});

describe("the next step", () => {
  test("for a monitor that is up", () => {
    expect(at()).toMatchObject({ action: "test", tone: "hint", memory: testedKey("t", levels) });
    expect(at({ levels: [{ afterMinutes: 0, who: [] }] })).toMatchObject({ action: "alerts" });
    // Not known yet, or not theirs to do.
    expect(at({ levels: undefined })).toBeNull();
    expect(at({ canOperate: false })).toBeNull();
  });

  test("one test speaks for the same people only", () => {
    const [ann, bo] = [[{ afterMinutes: 0, who: who("Ann", "Bo") }], [{ afterMinutes: 0, who: who("Bo", "Ann") }]];
    expect(testedKey("t", ann)).toBe(testedKey("t", bo));
    expect(testedKey("t", ann)).not.toBe(testedKey("t", levels));
    expect(testedKey("t", ann)).not.toBe(testedKey("u", ann));
  });

  test("while it is down", () => {
    const service = { status: "down", lastError: "HTTP 503" } as const;
    expect(at({ service, open: outage })).toEqual({
      title: "Down for 9 min",
      text: "HTTP 503. 1 person or channel is told so far. Acknowledge it to say you are on it, and nobody further is told.",
      tone: "down",
      action: "acknowledge",
      second: "incident",
    });
    expect(at({ service, open: { ...outage, acknowledgedAt: "x", acknowledgedBy: "Ann" } })).toMatchObject({ text: "HTTP 503. Ann is on it.", action: "incident" });
    // Who may only look still reads why, and can open the incident.
    expect(at({ service, open: outage, canOperate: false })).toMatchObject({ text: "HTTP 503. 1 person or channel is told so far.", action: "incident" });
    expect(at({ service })).toMatchObject({ text: "HTTP 503.", action: "open-site" });
    expect(at({ service: { ...service, type: "TCP" } })!.action).toBeUndefined();
    expect(at({ service, open: undefined })!.action).toBeUndefined();
  });

  test("while it is paused, itself, with its project, or both", () => {
    const by = (by: "monitor" | "project") => ({ status: "paused", paused: { since: "x", by } }) as const;
    const shop = { name: "Shop", others: 2 };
    expect(at({ service: by("monitor") })).toMatchObject({ action: "resume", text: "It is not checked and alerts nobody until it is resumed." });
    expect(at({ service: by("monitor"), pausedProject: shop })!.text).toContain("Shop is paused too");
    expect(at({ service: by("project"), pausedProject: shop })).toMatchObject({ title: "Shop is paused", action: "resume-project" });
    expect(at({ service: by("project"), pausedProject: shop })!.text).toContain("the other 2 monitors");
    expect(at({ service: by("project"), canOperate: false })!.action).toBeUndefined();
  });

  test("a failed check that is being made sure of alerts nobody yet", () => {
    expect(at({ service: { confirming: true, lastError: "Timed out" } })).toMatchObject({ title: "Checking again", tone: "plain" });
  });
});
