import { isPrivateHost, privateAllowed } from "checker/guard";
import { HttpError } from "./http";

// Checks on what users type in: the address of a service to monitor, its name,
// and the address of a public status page.

/**
 * The address as it is stored: http or https, no fragment, and no trailing
 * slash on a bare domain. Addresses on private networks are refused, because the worker would fetch them from inside our own network.
 */
export function normalizeUrl(input: unknown): { url: string } | { error: string } {
  if (typeof input !== "string" || !input.trim()) return { error: "Enter the address to monitor" };

  let raw = input.trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = `https://${raw}`;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { error: "That does not look like a web address" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { error: "Only http and https addresses can be monitored" };
  }
  if (parsed.username || parsed.password) {
    return { error: "Leave the user name and password out of the address" };
  }

  const host = parsed.hostname.toLowerCase();
  if (!privateAllowed() && isPrivateHost(host)) {
    return { error: "That address cannot be reached from the internet" };
  }

  parsed.hash = "";
  let url = parsed.toString();
  if (parsed.pathname === "/" && !parsed.search) url = url.replace(/\/$/, "");
  if (url.length > 2000) return { error: "That address is too long" };

  return { url };
}

export function cleanName(input: unknown, max = 60): { name: string } | { error: string } {
  if (typeof input !== "string" || !input.trim()) return { error: "Enter a name" };
  const name = input.trim().replace(/\s+/g, " ");
  if (name.length > max) return { error: `Keep the name under ${max} characters` };
  return { name };
}

const RESERVED_SLUGS = new Set([
  "new", "edit", "api", "embed", "status", "admin", "dashboard", "avadhi", "demo", "www", "app", "settings",
]);

/** A status page's address: lowercase letters, digits and single hyphens. */
export function cleanSlug(input: unknown): { slug: string } | { error: string } {
  if (typeof input !== "string" || !input.trim()) return { error: "Choose an address for the page" };
  const slug = input.trim().toLowerCase();
  if (slug.length < 3 || slug.length > 40) return { error: "Use between 3 and 40 characters" };
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return { error: "Use lowercase letters, digits and single hyphens" };
  }
  if (RESERVED_SLUGS.has(slug)) return { error: "That address is reserved, choose another" };
  return { slug };
}

export function readPaused(body: unknown): boolean {
  const paused = (body as { paused?: unknown } | undefined)?.paused;
  if (typeof paused !== "boolean") throw new HttpError(400, "Send paused as true or false");
  return paused;
}
