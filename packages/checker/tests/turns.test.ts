import { describe, expect, test } from "bun:test";
import { Turns } from "../turns";

const turn = (org: string, n: number | string) => ({ id: `${org}${n}`, org });
const startAll = (turns: Turns<{ id: string; org: string }>) => {
  const started: string[] = [];
  for (let next = turns.next(); next; next = turns.next()) started.push(next.id);
  return started;
};

describe("whose check runs next", () => {
  test("organizations take turns, and one alone leaves places free", () => {
    const turns = new Turns(9);
    for (let n = 0; n < 20; n++) turns.add(turn("a", n));
    expect(startAll(turns)).toEqual(["a0", "a1", "a2", "a3", "a4", "a5"]);
    for (let n = 0; n < 5; n++) turns.add(turn("b", n));
    turns.add(turn("c", 0));
    expect(startAll(turns)).toEqual(["b0", "c0", "b1"]);
    // As they finish, the places are shared evenly, and some are free again.
    for (let n = 0; n < 4; n++) turns.done(turn("a", n));
    expect(startAll(turns)).toEqual(["a6", "b2"]);
  });

  test("everyone gets a turn when there are more organizations than places", () => {
    const turns = new Turns(2);
    for (const org of "abcde") for (let n = 0; n < 2; n++) turns.add(turn(org, n));
    const order: string[] = [];
    for (let next = turns.next(); next; next = turns.next()) {
      order.push(next.id);
      turns.done(next);
    }
    expect(order).toEqual(["a0", "b0", "c0", "d0", "e0", "a1", "b1", "c1", "d1", "e1"]);
  });

  test("a monitor waits once, keeps its place, and never runs twice at a time", () => {
    const turns = new Turns<{ id: string; org: string; queued: number }>(3);
    turns.add({ ...turn("a", 0), queued: 1 });
    turns.add({ ...turn("a", 1), queued: 1 });
    turns.add({ ...turn("a", 0), queued: 2 });
    const first = turns.next()!;
    expect(first).toEqual({ id: "a0", org: "a", queued: 2 });
    turns.add({ ...turn("a", 0), queued: 3 });
    expect(turns.next()?.id).toBe("a1");
    expect(turns.next()).toBeNull();
    turns.done(first);
    expect(turns.next()).toMatchObject({ id: "a0", queued: 3 });
  });

  test("when it stops, what waits and what runs are told apart", () => {
    const turns = new Turns(2);
    for (const org of "ab") for (let n = 0; n < 2; n++) turns.add(turn(org, n));
    startAll(turns);
    expect(turns.clear().map(({ id }) => id).sort()).toEqual(["a1", "b1"]);
    expect(turns.unfinished().map(({ id }) => id)).toEqual(["a0", "b0"]);
    turns.done(turn("a", 0));
    expect(turns.next()).toBeNull();
  });

  // An hour of the real schedule: due monitors are queued every 10 seconds,
  // one still queued or running is not queued again.
  test("fifty monitors that time out do not delay another organization's", () => {
    const turns = new Turns(20);
    const monitors = [
      ...Array.from({ length: 50 }, (_, n) => ({ ...turn("dead", n), takes: 30, next: 0, queued: null as number | null, runs: 0 })),
      ...Array.from({ length: 5 }, (_, n) => ({ ...turn("fine", n), takes: 1, next: 0, queued: null as number | null, runs: 0 })),
    ];
    const running: { monitor: (typeof monitors)[number]; until: number }[] = [];
    let worst = 0;
    for (let second = 0; second < 3600; second++) {
      for (const job of running.filter((entry) => entry.until === second)) {
        running.splice(running.indexOf(job), 1);
        turns.done(job.monitor);
        job.monitor.queued = null;
      }
      if (second % 10 === 0) {
        for (const monitor of monitors.filter((entry) => entry.next <= second && entry.queued === null)) {
          monitor.queued = second;
          monitor.next = Math.max(monitor.next + 60, second + 30);
          turns.add(monitor);
        }
      }
      for (let next = turns.next(); next; next = turns.next()) {
        const monitor = monitors.find((entry) => entry.id === next!.id)!;
        monitor.runs++;
        if (monitor.org === "fine") worst = Math.max(worst, second - monitor.queued!);
        running.push({ monitor, until: second + monitor.takes });
      }
    }
    expect(worst).toBe(0);
    expect(monitors.filter((entry) => entry.org === "fine").map((entry) => entry.runs)).toEqual(Array(5).fill(60));
    // And its own are all still checked, only less often.
    expect(Math.min(...monitors.map((entry) => entry.runs))).toBeGreaterThan(25);
  });
});
