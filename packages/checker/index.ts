import { Resolver } from "node:dns/promises";
import { Clock, openSocket, request, textOf, type Phases } from "./http";
import { open } from "./secrets";

export type { Phases } from "./http";

export type MonitorType = "HTTP" | "KEYWORD" | "KEYWORD_ABSENT" | "STATUS" | "TCP" | "DNS";
export const DNS_TYPES = ["A", "AAAA", "CNAME", "MX", "NS", "TXT"] as const;
export type DnsType = (typeof DNS_TYPES)[number];

/** Everything a check needs to know, with its secrets readable. */
export interface CheckSpec {
  type: MonitorType;
  /** https://…, tcp://host:port or dns://name. */
  url: string;
  keyword: string | null;
  statuses: number[];
  dnsType: string | null;
  dnsExpected: string | null;
  method: string;
  body: string | null;
  auth: { user: string; password: string } | null;
  headers: { name: string; value: string }[];
  timeoutSeconds: number;
  followRedirects: boolean;
}

export interface CheckResult {
  up: boolean;
  /** Why it counts as down, in words a person can use. */
  cause: string | null;
  statusCode: number | null;
  statusText: string;
  ms: number;
  phases: Phases;
  certExpiresAt: Date | null;
}

/** Enough to time the transfer of a page without downloading all of a large one. */
const READ_BYTES = 256 * 1024;
const READ_BYTES_KEYWORD = 1024 * 1024;

const CAUSES: Record<string, string> = {
  ENOTFOUND: "The name could not be found",
  EAI_AGAIN: "The name server did not answer",
  DNS_ENOTFOUND: "The name could not be found",
  ENODATA: "The name has no address",
  ECONNREFUSED: "The connection was refused",
  ConnectionRefused: "The connection was refused",
  ECONNRESET: "The connection was reset",
  EPIPE: "The connection was reset",
  ETIMEDOUT: "The connection timed out",
  EHOSTUNREACH: "The server cannot be reached",
  ENETUNREACH: "The server cannot be reached",
  CERT_HAS_EXPIRED: "The SSL certificate has expired",
  CERT_NOT_YET_VALID: "The SSL certificate is not valid yet",
  ERR_TLS_CERT_ALTNAME_INVALID: "The SSL certificate is for another address",
  DEPTH_ZERO_SELF_SIGNED_CERT: "The SSL certificate is self-signed",
  SELF_SIGNED_CERT_IN_CHAIN: "The SSL certificate is self-signed",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "The SSL certificate cannot be verified",
  UNABLE_TO_GET_ISSUER_CERT: "The SSL certificate cannot be verified",
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: "The SSL certificate cannot be verified",
};

function causeOf(error: unknown): string {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  if (code && CAUSES[code]) return CAUSES[code];
  return (message || code || "The check failed").slice(0, 200);
}

const clip = (text: string) => (text.length > 40 ? `${text.slice(0, 39)}…` : text);

async function checkHttp(spec: CheckSpec, clock: Clock): Promise<Omit<CheckResult, "ms" | "phases">> {
  const reads = spec.type === "KEYWORD" || spec.type === "KEYWORD_ABSENT";
  const answer = await request(
    {
      url: spec.url,
      method: spec.method,
      headers: spec.headers,
      auth: spec.auth,
      body: spec.body,
      followRedirects: spec.followRedirects,
      maxBytes: reads ? READ_BYTES_KEYWORD : READ_BYTES,
    },
    clock
  );
  const { status } = answer;
  const say = (cause: string | null) => ({ up: cause === null, cause, statusCode: status, statusText: answer.statusText, certExpiresAt: answer.certExpiresAt });

  if (spec.type === "STATUS") return say(spec.statuses.includes(status) ? null : `HTTP ${status}, expected ${spec.statuses.join(", ")}`);
  // A redirect that is not followed is itself the answer that was asked for.
  if (status >= 400 || (status >= 300 && spec.followRedirects)) return say(`HTTP ${status}`);
  if (reads) {
    const has = (await textOf(answer)).toLowerCase().includes((spec.keyword ?? "").toLowerCase());
    if (spec.type === "KEYWORD" && !has) return say(`The page does not contain “${clip(spec.keyword ?? "")}”`);
    if (spec.type === "KEYWORD_ABSENT" && has) return say(`The page contains “${clip(spec.keyword ?? "")}”`);
  }
  return say(null);
}

/**
 * Text from outside as it can be stored: Postgres refuses a NUL, and half a
 * character, and with it the whole check.
 */
const clean = (text: string) => text.replace(/\p{Cc}+/gu, " ").toWellFormed();

const tidy = (value: string) => value.trim().toLowerCase().replace(/\.$/, "");

async function checkDns(spec: CheckSpec, clock: Clock): Promise<Omit<CheckResult, "ms" | "phases">> {
  const name = new URL(spec.url).hostname;
  const type = (spec.dnsType ?? "A") as DnsType;
  const resolver = new Resolver();
  clock.onStop(() => resolver.cancel());
  const say = (cause: string | null) => ({ up: cause === null, cause, statusCode: null, statusText: "", certExpiresAt: null });

  let values: string[];
  try {
    values = await clock.phase("dns", async () => {
      if (type === "MX") return (await resolver.resolveMx(name)).map((record) => record.exchange);
      if (type === "TXT") return (await resolver.resolveTxt(name)).map((parts) => parts.join(""));
      if (type === "A") return resolver.resolve4(name);
      if (type === "AAAA") return resolver.resolve6(name);
      if (type === "CNAME") return resolver.resolveCname(name);
      return resolver.resolveNs(name);
    });
  } catch (error) {
    const code = String((error as { code?: string }).code ?? "");
    if (/ENOTFOUND|ENODATA/.test(code)) return say(`There is no ${type} record`);
    if (code === "TIMEOUT") throw error;
    // Refused, reset or broken: that is the name server, not the record.
    return say("The name server did not answer");
  }
  if (values.length === 0) return say(`There is no ${type} record`);
  if (spec.dnsExpected) {
    const wanted = tidy(spec.dnsExpected);
    // A TXT record is matched by what it contains, the others whole.
    const found = values.some((value) => (type === "TXT" ? tidy(value).includes(wanted) : tidy(value) === wanted));
    if (!found) return say(`The ${type} record is ${clip(values.join(", "))}, expected ${clip(spec.dnsExpected)}`);
  }
  return say(null);
}

/** Runs one check. It never throws: whatever goes wrong is the result. */
export async function runCheck(spec: CheckSpec): Promise<CheckResult> {
  const clock = new Clock(spec.timeoutSeconds * 1000);
  let outcome: Omit<CheckResult, "ms" | "phases">;
  try {
    if (spec.type === "DNS") outcome = await checkDns(spec, clock);
    else if (spec.type === "TCP") {
      const url = new URL(spec.url);
      await openSocket(url.hostname, Number(url.port), clock);
      outcome = { up: true, cause: null, statusCode: null, statusText: "", certExpiresAt: null };
    } else outcome = await checkHttp(spec, clock);
  } catch (error) {
    outcome = { up: false, cause: causeOf(error), statusCode: null, statusText: "", certExpiresAt: null };
  }
  const ms = Math.round(clock.elapsed);
  clock.stop();
  const { phases } = clock;
  for (const name of Object.keys(phases) as (keyof Phases)[]) if (phases[name] !== null) phases[name] = Math.round(phases[name]!);
  return { ...outcome, statusText: clean(outcome.statusText), cause: outcome.cause === null ? null : clean(outcome.cause), ms, phases };
}

/** The columns of a stored monitor that a check needs. */
export interface StoredMonitor {
  id: string;
  type: MonitorType;
  url: string;
  keyword: string | null;
  statuses: number[];
  dnsType: string | null;
  dnsExpected: string | null;
  method: string;
  body: string | null;
  authUser: string | null;
  authSecret: string | null;
  headers: string | null;
  timeoutSeconds: number;
  followRedirects: boolean;
}

/** Opens a stored monitor's secrets. Throws when the key is not the one they were stored with. */
export function specOf(monitor: StoredMonitor): CheckSpec {
  const { id, authUser, authSecret, headers, ...rest } = monitor;
  return {
    ...rest,
    auth: authUser !== null ? { user: authUser, password: authSecret ? open(authSecret, id) : "" } : null,
    headers: headers ? (JSON.parse(open(headers, id)) as CheckSpec["headers"]) : [],
  };
}
