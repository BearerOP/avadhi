import type { PauseSpan, PhaseTimes, PreviousPoint, SeriesPoint } from "./types";

/** One place on the response chart's time axis. */
export interface Row extends Record<string, unknown>, Record<keyof PhaseTimes, number | null> {
  date: Date;
  /** The bucket itself; null where only the period before had checks, or nothing did. */
  point: SeriesPoint | null;
  total: number | null;
  /** The total of a bucket whose checks were not split into phases. */
  plain: number | null;
  /** The period before, as its line is drawn here: between two of its buckets it is the way from one to the other. */
  previous: number | null;
  /** The bucket of the period before that is nearest, for reading; the average of them where several are. */
  before: number | null;
}

/** Buckets further apart than this many times the usual distance have a gap between them, as while paused. */
const GAP = 4;

const usualOf = (times: number[]) => {
  const between = times.slice(1).map((time, i) => time - times[i]!).sort((a, b) => a - b);
  return between[Math.floor(between.length / 2)] ?? 0;
};

/**
 * Joins this period's buckets with those of the period before, which need not
 * fall on the same times. Rows are this period's buckets; where it has a gap,
 * the earlier ones stand in, so their line goes on while this one stops. While
 * paused, the axis goes on to `until`, though there are no checks to show.
 */
export function rowsOf(series: SeriesPoint[], previous: PreviousPoint[], until?: number): Row[] {
  if (series.length === 0) return [];
  const times = series.map((point) => Date.parse(point.t));
  const early = previous.map((point) => Date.parse(point.t));
  const reach = usualOf(times) * GAP;
  const earlyReach = usualOf(early) * GAP;

  const spots: { at: number; point: SeriesPoint | null }[] = [];
  let next = 0;
  const addEarlier = (until: number) => {
    let added = false;
    for (; next < early.length && early[next]! < until; next++) {
      spots.push({ at: early[next]!, point: null });
      added = true;
    }
    return added;
  };
  const skipTo = (time: number) => {
    while (next < early.length && early[next]! <= time) next++;
  };

  times.forEach((time, i) => {
    const last = times[i - 1];
    if (last === undefined) addEarlier(time - reach / GAP);
    else if (reach > 0 && time - last > reach && !addEarlier(time)) spots.push({ at: (last + time) / 2, point: null });
    skipTo(time);
    spots.push({ at: time, point: series[i]! });
  });
  if (next < early.length && early[early.length - 1]! - times[times.length - 1]! > reach) addEarlier(Infinity);
  if (until !== undefined && until - spots[spots.length - 1]!.at >= Math.max(reach / GAP, 1)) spots.push({ at: until, point: null });

  // Every earlier bucket belongs to the row nearest to it, so none is passed
  // over where they lie closer together than the rows. Past the ends, only
  // those a row still stands for.
  const nearby = spots.map((): (number | null)[] => []);
  const usual = reach / GAP;
  let spot = 0;
  early.forEach((time, i) => {
    while (spot + 1 < spots.length && time >= (spots[spot]!.at + spots[spot + 1]!.at) / 2) spot++;
    const past = time - spots[spot]!.at;
    if (spot === 0 && past < 0 && -past >= usual) return;
    if (spot === spots.length - 1 && past > usual / 2) return;
    nearby[spot]!.push(previous[i]!.avgMs);
  });

  let left = -1;
  return spots.map(({ at, point }, i) => {
    while (left + 1 < early.length && early[left + 1]! <= at) left++;
    const phases = point?.avgMs != null ? point.phases : null;
    return {
      date: new Date(at),
      point,
      total: point?.avgMs ?? null,
      plain: phases ? null : (point?.avgMs ?? null),
      dns: phases?.dns ?? null,
      connect: phases?.connect ?? null,
      tls: phases?.tls ?? null,
      wait: phases?.wait ?? null,
      transfer: phases?.transfer ?? null,
      ...earlierFor(at, left, nearby[i]!),
    };
  });

  function earlierFor(at: number, i: number, own: (number | null)[]) {
    if (own.length > 1) return averageOf(own);
    const between = earlierAt(at, i);
    // The way to a failed or missing neighbour is unknown, the row's own bucket is not.
    return between.before === null && own.length > 0 ? averageOf(own) : between;
  }

  function averageOf(all: (number | null)[]): Pick<Row, "previous" | "before"> {
    const answered = all.filter((ms) => ms !== null);
    const avg = answered.length ? Math.round(answered.reduce((sum, ms) => sum + ms, 0) / answered.length) : null;
    return { previous: avg, before: avg };
  }

  function earlierAt(at: number, i: number): Pick<Row, "previous" | "before"> {
    const a = previous[i];
    if (a && early[i] === at) return { previous: a.avgMs, before: a.avgMs };
    const b = previous[i + 1];
    if (a?.avgMs == null || b?.avgMs == null || early[i + 1]! - early[i]! > earlyReach) return { previous: null, before: null };
    const share = (at - early[i]!) / (early[i + 1]! - early[i]!);
    return { previous: a.avgMs + (b.avgMs - a.avgMs) * share, before: share < 0.5 ? a.avgMs : b.avgMs };
  }
}

/** A stretch without any checks. */
export interface Break {
  /** The rows it lies between: the last with checks before it, the first with checks after it. */
  after: number | null;
  before: number | null;
  /** When it began and ended, as near as is known: a row stands for a whole bucket of checks. */
  from: number;
  to: number;
}

/** `lastCheck` is the exact time of the newest check, for a stretch that still lasts. */
export function breaksOf(rows: Row[], bucketMs: number, lastCheck?: number): Break[] {
  const breaks: Break[] = [];
  let after: number | null = null;
  let empty = false;
  for (const { date, point } of rows) {
    const at = date.getTime();
    if (!point) {
      empty = true;
      continue;
    }
    if (empty) breaks.push({ after, before: at, from: after === null ? rows[0]!.date.getTime() : Math.min(after + bucketMs, at), to: at });
    after = at;
    empty = false;
  }
  if (empty && after !== null) {
    const to = rows[rows.length - 1]!.date.getTime();
    breaks.push({ after, before: null, from: Math.min(Math.max(after, lastCheck ?? after + bucketMs), to), to });
  }
  return breaks;
}

export interface Paused {
  /** Whether a stretch without checks was a pause: all of it, or some. */
  how: "whole" | "partly" | "not";
  /** The pauses in it, joined where they overlap; `to` is Infinity for one that lasts. */
  spans: { from: number; to: number }[];
}

/**
 * How much of a stretch was a pause. The last check before one and the first
 * after it are up to an interval away, which `slackMs` allows for.
 */
export function pausedIn({ from, to }: Pick<Break, "from" | "to">, pauses: PauseSpan[], slackMs: number): Paused {
  const spans: Paused["spans"] = [];
  const all = pauses.map((pause) => ({ from: Date.parse(pause.from), to: pause.to === null ? Infinity : Date.parse(pause.to) })).sort((a, b) => a.from - b.from);
  for (const span of all) {
    if (span.to <= from || span.from >= to) continue;
    const last = spans[spans.length - 1];
    if (last && span.from <= last.to) last.to = Math.max(last.to, span.to);
    else spans.push(span);
  }
  const covered = spans.reduce((sum, span) => sum + Math.min(span.to, to) - Math.max(span.from, from), 0);
  return { how: spans.length === 0 ? "not" : to - from - covered <= slackMs ? "whole" : "partly", spans };
}
