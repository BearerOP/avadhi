// One small wrapper around fetch for the Avadhi API.
//
// The browser calls this site's own /api/v1, which next.config.ts passes on to
// the API server, so the sign-in cookie goes along by itself. Set
// NEXT_PUBLIC_API_BASE_URL only to call an API on another origin directly.
const BASE = (process.env.NEXT_PUBLIC_API_BASE_URL ?? "").replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** The form field the problem belongs to, when the API names one. */
    readonly field?: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Sent on the window when the API says that nobody is signed in any more. */
export const SIGNED_OUT = "avadhi:signed-out";
// Its words for a session it could not look up, which says nothing about it.
const COULD_NOT_LOOK = "Session validation failed";

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE}/api/v1${path}`, {
      ...init,
      credentials: "include",
      headers: {
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new ApiError("Could not reach Avadhi. Check your connection and try again.", 0);
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) {
    if (response.status === 401 && body?.message !== COULD_NOT_LOOK) window.dispatchEvent(new Event(SIGNED_OUT));
    const fallback =
      response.status === 401
        ? "Your session has ended. Sign in again."
        : "Something went wrong. Try again in a moment.";
    throw new ApiError(body?.message ?? fallback, response.status, body?.field);
  }

  return body?.data as T;
}

export const send = <T,>(method: "POST" | "PATCH" | "PUT" | "DELETE", path: string, data?: unknown) =>
  api<T>(path, { method, body: data === undefined ? undefined : JSON.stringify(data) });
