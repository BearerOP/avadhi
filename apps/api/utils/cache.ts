// A small in-memory cache for the dashboard's figures.
//
// Checks arrive every five minutes, so numbers computed a few seconds ago are
// still right. Entries are grouped by user so that one user's change (adding,
// renaming or deleting a service) can drop exactly that user's entries.

interface Entry {
  value: unknown;
  expiresAt: number;
}

const byUser = new Map<string, Map<string, Entry>>();
const MAX_USERS = 500;

export async function cached<T>(
  userId: string,
  key: string,
  ttlMs: number,
  load: () => Promise<T>
): Promise<T> {
  const now = Date.now();
  const entries = byUser.get(userId);
  const hit = entries?.get(key);
  if (hit && hit.expiresAt > now) return hit.value as T;

  const value = await load();

  if (!byUser.has(userId)) {
    // Oldest user first: a Map keeps insertion order.
    if (byUser.size >= MAX_USERS) byUser.delete(byUser.keys().next().value as string);
    byUser.set(userId, new Map());
  }
  byUser.get(userId)!.set(key, { value, expiresAt: now + ttlMs });
  return value;
}

export function invalidate(userId: string): void {
  byUser.delete(userId);
}
