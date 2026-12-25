// Remembers which sign-in button this browser last signed in with, so the
// sign-in modal can mark it "Last used".
//
// It lives in localStorage because it has to be readable while signed out, and
// because it is a fact about this browser, not about the account.

export type AuthProviderId = "google" | "github";

const LAST_KEY = "avadhi:last-provider";
const PENDING_KEY = "avadhi:pending-provider";
// A started sign-in that has not produced a session within this time was
// abandoned at the provider, and must not be counted later.
const PENDING_MAX_AGE_MS = 10 * 60 * 1000;

const isProvider = (value: unknown): value is AuthProviderId =>
  value === "google" || value === "github";

// A click only starts a sign-in: it can still be cancelled at the provider.
export function rememberSignInStarted(provider: AuthProviderId) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ provider, at: Date.now() }));
  } catch {
    // Storage is unavailable (private mode, blocked): there is just no badge.
  }
}

// Call when a session exists: the sign-in that was started went through.
export function confirmSignIn() {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return;
    localStorage.removeItem(PENDING_KEY);

    const pending = JSON.parse(raw);
    const fresh = Date.now() - Number(pending?.at) <= PENDING_MAX_AGE_MS;
    if (isProvider(pending?.provider) && fresh) {
      localStorage.setItem(LAST_KEY, pending.provider);
    }
  } catch {
    // Nothing to confirm.
  }
}

export function getLastProvider(): AuthProviderId | null {
  try {
    const value = localStorage.getItem(LAST_KEY);
    return isProvider(value) ? value : null;
  } catch {
    return null;
  }
}
