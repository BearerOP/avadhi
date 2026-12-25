import { DNS_TYPES, specOf, type CheckSpec, type MonitorType, type StoredMonitor } from "checker";
import { isPrivateHost, privateAllowed } from "checker/guard";
import { canStoreSecrets, seal } from "checker/secrets";
import { HttpError, valid } from "./http";
import { normalizeUrl } from "./validate";

// What a monitor checks and how: read from a form, stored, and given back to
// the form. Passwords and header values go in but never come out; a form that
// leaves one out keeps what is stored.

export const TYPES: readonly MonitorType[] = ["HTTP", "KEYWORD", "KEYWORD_ABSENT", "STATUS", "TCP", "DNS"];
export const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
export const INTERVALS = [60, 180, 300, 600, 1800];
const MAX_HEADERS = 10;
const MAX_VALUE = 2000;
const MAX_BODY = 8000;
/** These describe the connection, which is ours to make. */
const OWN_HEADERS = new Set(["host", "content-length", "transfer-encoding", "connection", "keep-alive", "upgrade", "te", "trailer", "expect", "accept-encoding"]);

export interface Schedule {
  intervalSeconds: number;
  failuresToAlert: number;
  successesToClose: number;
}

/** Nothing counts from before, and the next check is due now. */
export const afresh = () => ({ failStreak: 0, passStreak: 0, failingSince: null, nextCheckAt: new Date() });

const isHttp = (type: MonitorType) => type !== "TCP" && type !== "DNS";

function refuse(message: string, field: string): never {
  throw new HttpError(400, message, field);
}

function whole(input: unknown, fallback: number, min: number, max: number, what: string, field: string): number {
  if (input === undefined || input === null || input === "") return fallback;
  const value = Number(input);
  if (!Number.isInteger(value) || value < min || value > max) refuse(`${what} must be between ${min} and ${max}`, field);
  return value;
}

const text = (input: unknown, max: number, what: string, field: string): string => {
  const value = typeof input === "string" ? input : "";
  if (value.length > max) refuse(`${what} is longer than ${max} characters`, field);
  return value;
};

/** A bare name or address, as typed for TCP and DNS. Pasting a whole URL works too. */
function hostName(input: unknown, field: string): URL {
  const typed = typeof input === "string" ? input.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, "") : "";
  if (!typed) refuse("Enter the host to monitor", field);
  try {
    // http, because the URL parser tidies the host of web addresses only.
    const url = new URL(`http://${typed}`);
    if (!url.hostname || url.username || url.password || url.hostname.length > 253) throw new Error();
    return url;
  } catch {
    return refuse("That does not look like a host name", field);
  }
}

function readTarget(type: MonitorType, body: any): string {
  if (isHttp(type)) return valid(normalizeUrl(body.url), "url").url;
  const url = hostName(body.url, "url");
  if (type === "DNS") {
    if (/^[\d.]+$|^\[/.test(url.hostname)) refuse("Enter a name, not an address", "url");
    return `dns://${url.hostname}`;
  }
  if (!privateAllowed() && isPrivateHost(url.hostname)) refuse("That address cannot be reached from the internet", "url");
  // The port may be typed with the host. 80 is dropped by the parser.
  const typed = body.port ?? (url.port || (/:80(\/|$)/.test(String(body.url)) ? 80 : undefined));
  if (typed === undefined || typed === "") refuse("Enter a port", "port");
  return `tcp://${url.hostname}:${whole(typed, 0, 1, 65535, "The port", "port")}`;
}

/** Whether stored secrets may be sent to this address: only where they already go. */
function sameTarget(before: string, after: string) {
  const [a, b] = [new URL(before), new URL(after)];
  return a.origin === b.origin || (a.hostname === b.hostname && a.protocol === "http:" && b.protocol === "https:" && !a.port && !b.port);
}

/**
 * Reads a monitor's settings from a request. `stored` is the monitor being
 * changed: a password or header value that is left out is taken from it, as
 * long as the monitor still points to the same site. Otherwise whoever may
 * edit a monitor could have its password sent to a server of their own.
 */
export function readMonitor(body: any, stored: StoredMonitor | null): { spec: CheckSpec; schedule: Schedule } {
  const type = (body?.type ?? "HTTP") as MonitorType;
  if (!TYPES.includes(type)) refuse("Choose what to monitor", "type");
  const url = readTarget(type, body);

  const interval = Number(body.intervalSeconds ?? 300);
  if (!INTERVALS.includes(interval)) refuse("Choose how often to check", "intervalSeconds");
  const schedule: Schedule = {
    intervalSeconds: interval,
    failuresToAlert: whole(body.failuresToAlert, 2, 1, 5, "Failed checks", "failuresToAlert"),
    successesToClose: whole(body.successesToClose, 1, 1, 5, "Good checks", "successesToClose"),
  };

  const spec: CheckSpec = {
    type,
    url,
    keyword: null,
    statuses: [],
    dnsType: null,
    dnsExpected: null,
    method: "GET",
    body: null,
    auth: null,
    headers: [],
    timeoutSeconds: whole(body.timeoutSeconds, 20, 1, 30, "The timeout", "timeoutSeconds"),
    followRedirects: body.followRedirects !== false,
  };

  if (type === "DNS") {
    if (!(DNS_TYPES as readonly unknown[]).includes(body.dnsType)) refuse("Choose a record type", "dnsType");
    spec.dnsType = body.dnsType;
    spec.dnsExpected = text(body.dnsExpected, 500, "The value", "dnsExpected").trim() || null;
  }
  if (!isHttp(type)) return { spec, schedule };

  if (type === "KEYWORD" || type === "KEYWORD_ABSENT") {
    spec.keyword = text(body.keyword, 200, "The text", "keyword").trim() || refuse("Enter the text to look for", "keyword");
  }
  if (type === "STATUS") {
    const codes = (Array.isArray(body.statuses) ? body.statuses : String(body.statuses ?? "").split(/[\s,]+/)).filter((code: unknown) => code !== "").map(Number);
    if (codes.length === 0) refuse("Enter at least one status code", "statuses");
    if (codes.length > 20 || codes.some((code: number) => !Number.isInteger(code) || code < 200 || code > 599)) {
      refuse("Use codes from 200 to 599, separated by commas", "statuses");
    }
    spec.statuses = [...new Set<number>(codes)].sort((a, b) => a - b);
  }

  spec.method = String(body.method ?? "GET").toUpperCase();
  if (!METHODS.includes(spec.method)) refuse("Choose a method", "method");
  if (spec.keyword && spec.method === "HEAD") refuse("A HEAD request has no page to look in", "method");
  if (spec.method !== "GET" && spec.method !== "HEAD") spec.body = text(body.body, MAX_BODY, "The body", "body") || null;

  const before = stored && isHttp(stored.type) && sameTarget(stored.url, url) ? specOf(stored) : null;
  const again = "The address changed, so enter this again";

  if (body.auth) {
    const user = text(body.auth.user, 200, "The user name", "authUser");
    if (!user) refuse("Enter the user name", "authUser");
    if (user.includes(":")) refuse("A user name cannot contain a colon", "authUser");
    let password: string;
    if (typeof body.auth.password === "string") password = text(body.auth.password, MAX_VALUE, "The password", "authPassword");
    else if (before?.auth) password = before.auth.password;
    else password = stored?.authUser ? refuse(again, "authPassword") : "";
    spec.auth = { user, password };
  }

  const headers: unknown[] = Array.isArray(body.headers) ? body.headers : [];
  if (headers.length > MAX_HEADERS) refuse(`Use at most ${MAX_HEADERS} headers`, "headers");
  for (const entry of headers as { name?: unknown; value?: unknown }[]) {
    const name = text(entry?.name, 100, "A header's name", "headers").trim();
    if (!/^[!#$%&'*+.^_`|~\w-]+$/.test(name)) refuse(name ? `“${name}” is not a valid header name` : "Give every header a name", "headers");
    if (OWN_HEADERS.has(name.toLowerCase())) refuse(`${name} is set by Avadhi and cannot be changed`, "headers");
    if (spec.headers.some((other) => other.name.toLowerCase() === name.toLowerCase())) refuse(`${name} is there twice`, "headers");
    if (spec.auth && name.toLowerCase() === "authorization") refuse("Use either basic authentication or an Authorization header", "headers");
    let value: string;
    if (typeof entry.value === "string") {
      value = text(entry.value, MAX_VALUE, `The value of ${name}`, "headers").trim();
      if (!/^[\t\x20-\x7e]*$/.test(value)) refuse(`The value of ${name} has characters a header cannot carry`, "headers");
    } else {
      const kept = before?.headers.find((other) => other.name.toLowerCase() === name.toLowerCase());
      if (!kept) refuse(before ? `Enter a value for ${name}` : again, "headers");
      value = kept.value;
    }
    spec.headers.push({ name, value });
  }

  return { spec, schedule };
}

/** The columns to store, with the secrets sealed for the monitor with this id. */
export function toRow(id: string, spec: CheckSpec, schedule: Schedule) {
  const { auth, headers, ...plain } = spec;
  if ((auth?.password || headers.length > 0) && !canStoreSecrets()) {
    throw new HttpError(503, "Passwords and headers cannot be stored right now: the server has no encryption key");
  }
  return {
    ...plain,
    ...schedule,
    authUser: auth?.user ?? null,
    authSecret: auth?.password ? seal(auth.password, id) : null,
    headerNames: headers.map((header) => header.name),
    headers: headers.length > 0 ? seal(JSON.stringify(headers), id) : null,
  };
}

/** A stored monitor as its form shows it: which secrets there are, not what they are. */
export function toForm(row: StoredMonitor & Schedule & { name: string; project_id: string | null; headerNames: string[] }) {
  const url = new URL(row.url);
  return {
    id: row.id,
    name: row.name,
    projectId: row.project_id,
    type: row.type,
    url: row.type === "TCP" || row.type === "DNS" ? url.hostname : row.url,
    port: row.type === "TCP" ? Number(url.port) : null,
    keyword: row.keyword,
    statuses: row.statuses,
    dnsType: row.dnsType,
    dnsExpected: row.dnsExpected,
    method: row.method,
    body: row.body,
    auth: row.authUser === null ? null : { user: row.authUser, hasPassword: row.authSecret !== null },
    headers: row.headerNames,
    timeoutSeconds: row.timeoutSeconds,
    followRedirects: row.followRedirects,
    intervalSeconds: row.intervalSeconds,
    failuresToAlert: row.failuresToAlert,
    successesToClose: row.successesToClose,
  };
}
