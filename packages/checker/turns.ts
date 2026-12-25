// Whose check runs next. Organizations take turns, so one whose sites all time
// out waits for itself and does not hold up the others.

export interface Turn {
  /** The monitor. */
  id: string;
  org: string;
}

export class Turns<T extends Turn> {
  /** By organization, the one whose turn is next first; in each, by monitor, in order. */
  private readonly waiting = new Map<string, Map<string, T>>();
  private readonly running = new Map<string, T>();
  /** Places any organization may take. Beyond these it may only use what then still leaves as many free. */
  private readonly share: number;

  constructor(private readonly atOnce: number) {
    this.share = Math.max(2, Math.floor(atOnce / 3));
  }

  /** A monitor waits once: queued again, it keeps its place. */
  add(turn: T) {
    const own = this.waiting.get(turn.org) ?? new Map<string, T>();
    this.waiting.set(turn.org, own.set(turn.id, turn));
  }

  /** The next one to start, or null when it has to wait for one to finish. */
  next(): T | null {
    if (this.running.size >= this.atOnce) return null;
    const busy = new Map<string, number>();
    for (const { org } of this.running.values()) busy.set(org, (busy.get(org) ?? 0) + 1);

    let best: T | null = null;
    let least = Infinity;
    for (const [org, own] of this.waiting) {
      const count = busy.get(org) ?? 0;
      if (count >= least || (count >= this.share && this.running.size >= this.atOnce - this.share)) continue;
      // Never the same monitor twice at once.
      for (const turn of own.values()) {
        if (this.running.has(turn.id)) continue;
        [best, least] = [turn, count];
        break;
      }
    }
    if (!best) return null;

    const own = this.waiting.get(best.org)!;
    own.delete(best.id);
    // To the end of the line.
    this.waiting.delete(best.org);
    if (own.size > 0) this.waiting.set(best.org, own);
    this.running.set(best.id, best);
    return best;
  }

  done(turn: T) {
    this.running.delete(turn.id);
  }

  /** Forgets the ones that wait, and returns them. */
  clear(): T[] {
    const left = [...this.waiting.values()].flatMap((own) => [...own.values()]);
    this.waiting.clear();
    return left;
  }

  unfinished(): T[] {
    return [...this.running.values()];
  }
}
