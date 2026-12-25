// A small in-memory cache for the dashboard's figures.
//
// Checks arrive every five minutes, so numbers computed a few seconds ago are
// still right. Entries are grouped by organization so that one change (adding,
// renaming or deleting a service) can drop exactly that organization's
// entries. Who may read an entry is decided before it is asked for.

interface Entry {
  value: unknown;
  expiresAt: number;
}

const byOrg = new Map<string, Map<string, Entry>>();
const MAX_ORGS = 500;

export async function cached<T>(
  orgId: string,
  key: string,
  /** A figure that is about to change can be given a shorter life. */
  ttlMs: number | ((value: T) => number),
  load: () => Promise<T>
): Promise<T> {
  const now = Date.now();
  const entries = byOrg.get(orgId);
  const hit = entries?.get(key);
  if (hit && hit.expiresAt > now) return hit.value as T;

  const value = await load();

  if (!byOrg.has(orgId)) {
    // Oldest organization first: a Map keeps insertion order.
    if (byOrg.size >= MAX_ORGS) byOrg.delete(byOrg.keys().next().value as string);
    byOrg.set(orgId, new Map());
  }
  byOrg.get(orgId)!.set(key, { value, expiresAt: now + (typeof ttlMs === "function" ? ttlMs(value) : ttlMs) });
  return value;
}

export function invalidate(orgId: string): void {
  byOrg.delete(orgId);
}
