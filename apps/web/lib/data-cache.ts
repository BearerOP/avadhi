// The last answer to each dashboard request, kept in localStorage so a return
// visit paints at once and refreshes behind it.
//
// Entries are filed under the signed-in user's id and removed on sign-out, so
// one account never sees another's data on a shared browser.

const PREFIX = "avadhi:data:";
const UID_KEY = "avadhi:uid";
const MAX_ENTRIES = 24;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface CachedEntry<T = unknown> {
  at: number;
  data: T;
}

// Parsed entries, so repeated reads return the very same object. React's
// useSyncExternalStore needs that to know nothing changed.
const parsed = new Map<string, CachedEntry | null>();

const storageKey = (userId: string, key: string) => `${PREFIX}${userId}:${key}`;

export function readEntry<T>(userId: string | null, key: string | null): CachedEntry<T> | undefined {
  if (!userId || !key) return undefined;
  const full = storageKey(userId, key);
  if (!parsed.has(full)) {
    let entry: CachedEntry | null = null;
    try {
      const raw = localStorage.getItem(full);
      const value = raw ? JSON.parse(raw) : null;
      if (value && typeof value.at === "number" && Date.now() - value.at < MAX_AGE_MS) entry = value;
    } catch {
      // Unreadable or blocked storage: behave as if nothing was saved.
    }
    parsed.set(full, entry);
  }
  return (parsed.get(full) as CachedEntry<T> | null) ?? undefined;
}

export function writeEntry(userId: string | null, key: string, data: unknown) {
  if (!userId) return;
  const full = storageKey(userId, key);
  const entry = { at: Date.now(), data };
  parsed.set(full, entry);
  try {
    localStorage.setItem(full, JSON.stringify(entry));
    prune(userId);
  } catch {
    // Storage is full or blocked. The page still works from memory.
  }
}

export function removeEntry(userId: string | null, key: string) {
  if (!userId) return;
  const full = storageKey(userId, key);
  parsed.set(full, null);
  try {
    localStorage.removeItem(full);
  } catch {
    // Blocked storage held nothing.
  }
}

// Keeps the newest entries only, so months of visited services cannot fill
// the browser's storage.
function prune(userId: string) {
  const mine: { key: string; at: number }[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(`${PREFIX}${userId}:`)) continue;
    try {
      mine.push({ key, at: JSON.parse(localStorage.getItem(key) ?? "{}").at ?? 0 });
    } catch {
      mine.push({ key, at: 0 });
    }
  }
  if (mine.length <= MAX_ENTRIES) return;
  mine.sort((a, b) => b.at - a.at);
  for (const { key } of mine.slice(MAX_ENTRIES)) {
    localStorage.removeItem(key);
    parsed.delete(key);
  }
}

export function clearSavedData() {
  parsed.clear();
  try {
    const doomed: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(PREFIX)) doomed.push(key);
    }
    doomed.forEach((key) => localStorage.removeItem(key));
    localStorage.removeItem(UID_KEY);
  } catch {
    // Nothing to clear.
  }
}

export function rememberUser(userId: string) {
  try {
    if (localStorage.getItem(UID_KEY) !== userId) {
      // Someone else's leftovers, if any, go first.
      clearSavedData();
      localStorage.setItem(UID_KEY, userId);
    }
  } catch {
    // No storage, no saved data.
  }
}

export function rememberedUser(): string | null {
  try {
    return localStorage.getItem(UID_KEY);
  } catch {
    return null;
  }
}
