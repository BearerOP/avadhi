import { describe, expect, test } from "bun:test";
import { breaksOf, pausedIn, rowsOf } from "./response-rows";

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 25, 10);
const at = (minutes: number) => new Date(T0 + minutes * MIN).toISOString();
const phases = { dns: 1, connect: 2, tls: 3, wait: 4, transfer: 5 };
const now = (minutes: number, avgMs: number | null = 100, split = true) => ({ t: at(minutes), avgMs, minMs: avgMs, maxMs: avgMs, up: avgMs === null ? 0 : 1, down: avgMs === null ? 1 : 0, phases: avgMs !== null && split ? phases : null });
const then = (minutes: number, avgMs: number | null = 200) => ({ t: at(minutes), avgMs });
const minutesOf = (rows: ReturnType<typeof rowsOf>) => rows.map((row) => (row.date.getTime() - T0) / MIN);

describe("rows of the response chart", () => {
  test("nothing now is nothing to draw, whatever was before", () => {
    expect(rowsOf([], [then(0), then(5)])).toEqual([]);
  });

  test("without a period before, only this one is there", () => {
    const rows = rowsOf([now(0), now(5, null), now(10, 90, false)], []);
    expect(rows.map((row) => [row.total, row.plain, row.wait, row.previous, row.before])).toEqual([
      [100, null, 4, null, null],
      [null, null, null, null, null],
      [90, 90, null, null, null],
    ]);
  });

  test("equal times are compared as they are, a failed one with nothing", () => {
    const rows = rowsOf([now(0), now(5), now(10)], [then(0, 10), then(5, null), then(10, 30)]);
    expect(rows.map((row) => row.previous)).toEqual([10, null, 30]);
  });

  test("times in between are on the line, and read as the nearest", () => {
    const rows = rowsOf([now(2), now(12), now(22)], [then(0, 100), then(10, 200), then(20, 300), then(30, 400)]);
    expect(rows.map((row) => row.previous)).toEqual([120, 220, 320]);
    expect(rows.map((row) => row.before)).toEqual([100, 200, 300]);
    expect(minutesOf(rows)).toEqual([2, 12, 22]);
  });

  test("a gap breaks the line, once, and the period before goes on through it", () => {
    const alone = rowsOf([now(0), now(5), now(10), now(60), now(65)], []);
    expect(minutesOf(alone)).toEqual([0, 5, 10, 35, 60, 65]);
    expect(alone[3]).toMatchObject({ point: null, total: null });
    const both = rowsOf([now(0), now(5), now(10), now(60), now(65)], Array.from({ length: 14 }, (_, i) => then(i * 5)));
    expect(minutesOf(both)).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65]);
    expect(both.every((row) => row.previous === 200)).toBe(true);
    expect(both.filter((row) => row.total === null)).toHaveLength(9);
  });

  test("one missed bucket is no gap", () => {
    expect(minutesOf(rowsOf([now(0), now(5), now(15), now(20)], [then(0), then(5), then(10), then(15), then(20)]))).toEqual([0, 5, 15, 20]);
  });

  test("the period before may start earlier and end later", () => {
    const rows = rowsOf([now(20), now(25), now(30)], Array.from({ length: 13 }, (_, i) => then(i * 5)));
    expect(minutesOf(rows)[0]).toBe(0);
    expect(minutesOf(rows).at(-1)).toBe(60);
    expect(new Set(minutesOf(rows)).size).toBe(rows.length);
  });

  test("a gap in the period before stays one", () => {
    const rows = rowsOf(Array.from({ length: 13 }, (_, i) => now(i * 5)), [then(0), then(5), then(10), then(50), then(55), then(60)]);
    expect(rows.filter((row) => row.previous === null).map((row) => (row.date.getTime() - T0) / MIN)).toEqual([15, 20, 25, 30, 35, 40, 45]);
  });

  test("checked more often before, every earlier bucket still counts", () => {
    const early = Array.from({ length: 19 }, (_, i) => then(i * 5, i * 5 >= 10 && i * 5 <= 25 ? 3000 : 200));
    const rows = rowsOf([now(0), now(30), now(60), now(90)], early);
    expect(minutesOf(rows)).toEqual([0, 30, 60, 90]);
    // 0: minutes 0 to 10; 30: minutes 15 to 40.
    expect(rows.map((row) => row.previous)).toEqual([Math.round((200 * 2 + 3000) / 3), 1600, 200, 200]);
    expect(rows.map((row) => row.before)).toEqual(rows.map((row) => row.previous));
  });

  test("an interval changed halfway keeps the times right", () => {
    // Every 30 minutes, then every 5; before, every 5 and every 10.
    const rows = [0, 30, 60, 90, 120, 125, 130, 135, 140, 145, 150].map((m) => now(m));
    const spike = rowsOf(rows, Array.from({ length: 31 }, (_, i) => then(i * 5, i * 5 === 140 ? 3000 : 200)));
    expect(spike.filter((row) => row.previous !== 200).map((row) => [(row.date.getTime() - T0) / MIN, row.previous])).toEqual([[140, 3000]]);
    expect(rowsOf(rows, Array.from({ length: 16 }, (_, i) => then(i * 10))).every((row) => row.previous === 200)).toBe(true);
  });

  test("no earlier bucket is lost where a row is missing or late", () => {
    for (const times of [[0, 30, 90, 120], [0, 30, 65, 95, 120]])
      for (let at = 0; at <= 120; at += 5) {
        const rows = rowsOf(times.map((m) => now(m)), Array.from({ length: 25 }, (_, i) => then(i * 5, i * 5 === at ? 3000 : 200)));
        expect([at, rows.some((row) => row.previous! > 200)]).toEqual([at, true]);
      }
  });

  test("a failed neighbour does not hide the row's own earlier bucket", () => {
    const rows = rowsOf([5, 35, 65, 95, 125, 155].map((m) => now(m)), [then(0), then(30), then(60, null), then(90, 3000), then(120, null), then(150)]);
    expect(rows.map((row) => row.previous)).toEqual([200, 200, null, 3000, null, 200]);
  });

  test("stretches without checks are found, a failed check is none", () => {
    const list = [now(0), now(5, null), now(10), now(60), now(65)];
    const minutes = (rows: ReturnType<typeof rowsOf>, bucket = 5, last?: number) =>
      breaksOf(rows, bucket * MIN, last === undefined ? undefined : T0 + last * MIN).map(({ from, to, before }) => [(from - T0) / MIN, (to - T0) / MIN, before === null]);
    expect(minutes(rowsOf(list, []))).toEqual([[15, 60, false]]);
    expect(minutes(rowsOf(list, Array.from({ length: 14 }, (_, i) => then(i * 5))))).toEqual([[15, 60, false]]);
    // Paused since the last check, now at minute 120.
    expect(minutes(rowsOf(list, [], T0 + 120 * MIN), 5, 67)).toEqual([[15, 60, false], [67, 120, true]]);
    expect(minutes(rowsOf([now(0)], [], T0 + 30 * MIN))).toEqual([[5, 30, true]]);
    expect(minutes(rowsOf(list, [], T0 + 66 * MIN))).toEqual([[15, 60, false]]);
  });

  test("a stretch that still lasts begins at the last check, not at its bucket", () => {
    // Half a day to a bucket; checked until minute 710 of it.
    const rows = rowsOf([now(-1440), now(-720), now(0)], [], T0 + 1500 * MIN);
    expect(breaksOf(rows, 720 * MIN, T0 + 710 * MIN)).toEqual([{ after: T0, before: null, from: T0 + 710 * MIN, to: T0 + 1500 * MIN }]);
  });

  test("a stretch before the first check is found where the axis covers it", () => {
    const rows = rowsOf([now(60), now(65), now(70)], Array.from({ length: 10 }, (_, i) => then(i * 5)));
    expect(breaksOf(rows, 5 * MIN)).toEqual([{ after: null, before: T0 + 60 * MIN, from: T0, to: T0 + 60 * MIN }]);
  });

  test("a stretch is a pause where pauses cover it", () => {
    const stretch = { from: T0 + 15 * MIN, to: T0 + 120 * MIN };
    const told = (...spans: [number, number | null][]) => {
      const { how, spans: joined } = pausedIn(stretch, spans.map(([from, to]) => ({ from: at(from), to: to === null ? null : at(to) })), 10 * MIN);
      return [how, ...joined.map(({ from, to }) => [(from - T0) / MIN, (to - T0) / MIN])];
    };
    expect(told()).toEqual(["not"]);
    // Ended before, or began after.
    expect(told([0, 15], [120, 130])).toEqual(["not"]);
    expect(told([14, 121])).toEqual(["whole", [14, 121]]);
    // The checks around it are up to an interval away.
    expect(told([20, 115])).toEqual(["whole", [20, 115]]);
    expect(told([20, 114])).toEqual(["partly", [20, 114]]);
    // It and its project, in any order, one inside the other.
    expect(told([60, 119], [12, 70], [20, 30])).toEqual(["whole", [12, 119]]);
    expect(told([20, 40], [60, 80])).toEqual(["partly", [20, 40], [60, 80]]);
    expect(told([16, null])).toEqual(["whole", [16, Infinity]]);
    expect(told([80, null])).toEqual(["partly", [80, Infinity]]);
  });

  test("times only go forward", () => {
    for (let seed = 1; seed < 60; seed++) {
      let n = seed;
      const random = () => (n = (n * 16807) % 2147483647) / 2147483647;
      const some = (step: number) => Array.from({ length: 60 }, (_, i) => i * step).filter(() => random() > 0.4);
      const list = minutesOf(rowsOf(some(5).map((m) => now(m)), some(seed % 2 ? 5 : 7).map((m) => then(m))));
      expect(list.every((value, i) => i === 0 || value > list[i - 1]!)).toBe(true);
    }
  });
});
