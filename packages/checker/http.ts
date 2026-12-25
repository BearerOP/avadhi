import { connect as netConnect, isIP, type Socket } from "node:net";
import { connect as tlsConnect, type TLSSocket } from "node:tls";
import { constants, createBrotliDecompress, createGunzip, createInflate, createInflateRaw } from "node:zlib";
import { publicAddresses } from "./guard";

// A small HTTP/1.1 client over plain sockets. fetch and node:https in Bun do
// not say when the name was found, the connection made or the TLS handshake
// done, and they look the name up again after it was checked. This one does
// each step itself, so every phase is timed and it connects to exactly the
// address that was found to be public.

export interface Phases {
  dns: number | null;
  connect: number | null;
  tls: number | null;
  wait: number | null;
  transfer: number | null;
}

export type Phase = keyof Phases;

export interface HttpRequest {
  url: string;
  method: string;
  headers: { name: string; value: string }[];
  /** Sent as basic authentication. */
  auth?: { user: string; password: string } | null;
  body?: string | null;
  followRedirects: boolean;
  /** How much of the page to read. */
  maxBytes: number;
}

export interface HttpAnswer {
  status: number;
  statusText: string;
  url: string;
  headers: Map<string, string>;
  /** As received, before decompression. */
  body: Buffer;
  truncated: boolean;
  certExpiresAt: Date | null;
}

export class CheckError extends Error {
  constructor(
    message: string,
    readonly code: string
  ) {
    super(message);
  }
}

const MAX_REDIRECTS = 5;
const MAX_HEAD_BYTES = 64 * 1024;
/** How much of a page is unpacked: as much as is read of one that is not compressed. */
const MAX_INFLATED_BYTES = 1024 * 1024;
const MAX_ENCODINGS = 3;
const USER_AGENT = "Mozilla/5.0 (compatible; AvadhiBot/1.0; +https://avadhi.bearerop.in)";

/** Times the phases, and ends everything when the check has taken too long. */
export class Clock {
  readonly phases: Phases = { dns: null, connect: null, tls: null, wait: null, transfer: null };
  readonly startedAt = performance.now();
  private readonly undo = new Set<() => void>();
  private readonly timer: ReturnType<typeof setTimeout>;
  private readonly expired: Promise<never>;

  constructor(readonly timeoutMs: number) {
    let fail!: (error: Error) => void;
    this.expired = new Promise<never>((_, reject) => (fail = reject));
    // Nobody may be waiting on it at the moment it fires.
    this.expired.catch(() => undefined);
    this.timer = setTimeout(() => {
      fail(new CheckError(`No answer within ${Math.round(timeoutMs / 1000)} seconds`, "TIMEOUT"));
      this.stop();
    }, timeoutMs);
  }

  /** Runs one phase. A phase met again, after a redirect, adds to its time. */
  async phase<T>(name: Phase, work: () => Promise<T>): Promise<T> {
    const from = performance.now();
    try {
      return await Promise.race([work(), this.expired]);
    } finally {
      this.phases[name] = (this.phases[name] ?? 0) + (performance.now() - from);
    }
  }

  onStop(undo: () => void) {
    this.undo.add(undo);
  }

  stop() {
    clearTimeout(this.timer);
    for (const undo of this.undo) undo();
    this.undo.clear();
  }

  get elapsed() {
    return performance.now() - this.startedAt;
  }
}

/** Opens a TCP connection to the first of a host's addresses that answers. */
export async function openSocket(host: string, port: number, clock: Clock): Promise<Socket> {
  const addresses = await clock.phase("dns", () => publicAddresses(host));
  return clock.phase("connect", async () => {
    let last: unknown;
    for (const { address, family } of addresses.slice(0, 3)) {
      try {
        return await new Promise<Socket>((resolve, reject) => {
          const socket = netConnect({ host: address, port, family });
          clock.onStop(() => socket.destroy());
          socket.setNoDelay(true);
          socket.once("connect", () => {
            socket.off("error", reject);
            // A later failure is reported to whoever reads; it must have a listener.
            socket.on("error", () => undefined);
            resolve(socket);
          });
          socket.once("error", reject);
        });
      } catch (error) {
        last = error;
      }
    }
    throw last ?? new CheckError("The name has no address", "ENOTFOUND");
  });
}

async function secure(socket: Socket, host: string, clock: Clock): Promise<{ socket: TLSSocket; expires: Date | null }> {
  return clock.phase(
    "tls",
    () =>
      new Promise((resolve, reject) => {
        const secured = tlsConnect({ socket, servername: isIP(host) ? undefined : host, ALPNProtocols: ["http/1.1"], rejectUnauthorized: true });
        clock.onStop(() => secured.destroy());
        secured.once("secureConnect", () => {
          secured.off("error", reject);
          secured.on("error", () => undefined);
          const until = secured.getPeerCertificate()?.valid_to;
          const expires = until ? new Date(until) : null;
          resolve({ socket: secured, expires: expires && !Number.isNaN(expires.getTime()) ? expires : null });
        });
        secured.once("error", reject);
      })
  );
}

/** Reads a socket piece by piece, without losing what arrives in between. */
class Reader {
  private chunks: Buffer[] = [];
  private wake: (() => void) | null = null;
  private ended = false;
  private failure: Error | null = null;
  buffer: Buffer = Buffer.alloc(0);

  constructor(socket: Socket) {
    socket.on("data", (chunk: Buffer) => {
      this.chunks.push(chunk);
      this.wake?.();
    });
    const end = () => {
      this.ended = true;
      this.wake?.();
    };
    socket.on("end", end);
    socket.on("close", end);
    socket.on("error", (error: Error) => {
      this.failure = error;
      end();
    });
  }

  /** Waits for more bytes. False when there will be none. */
  async more(): Promise<boolean> {
    while (this.chunks.length === 0) {
      if (this.failure) throw this.failure;
      if (this.ended) return false;
      await new Promise<void>((resolve) => (this.wake = resolve));
      this.wake = null;
    }
    this.buffer = Buffer.concat([this.buffer, ...this.chunks]);
    this.chunks = [];
    return true;
  }

  take(count: number): Buffer {
    const taken = this.buffer.subarray(0, count);
    this.buffer = this.buffer.subarray(count);
    return taken;
  }
}

function parseHead(text: string) {
  const [first = "", ...lines] = text.split(/\r?\n/);
  const match = first.match(/^HTTP\/1\.[01] (\d{3})(?: (.*))?$/);
  if (!match) throw new CheckError("The answer is not HTTP", "BAD_RESPONSE");
  const headers = new Map<string, string>();
  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    if (!headers.has(name)) headers.set(name, line.slice(colon + 1).trim());
  }
  return { status: Number(match[1]), statusText: (match[2] ?? "").slice(0, 100), headers };
}

async function readHead(reader: Reader) {
  for (;;) {
    const text = reader.buffer.toString("latin1");
    const end = text.search(/\r?\n\r?\n/);
    if (end >= 0) {
      const head = parseHead(text.slice(0, end));
      reader.take(end + text.slice(end).match(/^\r?\n\r?\n/)![0].length);
      // 1xx only announces the real answer.
      if (head.status >= 200) return head;
      continue;
    }
    if (reader.buffer.length > MAX_HEAD_BYTES) throw new CheckError("The answer's headers are too long", "BAD_RESPONSE");
    if (!(await reader.more())) throw new CheckError("The connection was closed without an answer", "EMPTY_RESPONSE");
  }
}

async function readBody(reader: Reader, headers: Map<string, string>, maxBytes: number): Promise<{ body: Buffer; truncated: boolean }> {
  const cut = () => new CheckError("The connection was closed before the page was complete", "INCOMPLETE");

  if (/\bchunked\b/i.test(headers.get("transfer-encoding") ?? "")) {
    const parts: Buffer[] = [];
    let size = 0;
    for (;;) {
      let line = reader.buffer.indexOf("\r\n");
      while (line < 0) {
        if (reader.buffer.length > 1024) throw new CheckError("The answer is not valid HTTP", "BAD_RESPONSE");
        if (!(await reader.more())) throw cut();
        line = reader.buffer.indexOf("\r\n");
      }
      const length = parseInt(reader.take(line + 2).toString("latin1"), 16);
      if (!Number.isFinite(length) || length < 0) throw new CheckError("The answer is not valid HTTP", "BAD_RESPONSE");
      if (length === 0) return { body: Buffer.concat(parts), truncated: false };
      const wanted = Math.min(length, maxBytes - size);
      while (reader.buffer.length < wanted) if (!(await reader.more())) throw cut();
      parts.push(Buffer.from(reader.take(wanted)));
      size += wanted;
      if (size >= maxBytes) return { body: Buffer.concat(parts), truncated: true };
      while (reader.buffer.length < 2) if (!(await reader.more())) throw cut();
      reader.take(2);
    }
  }

  const declared = headers.has("content-length") ? Number(headers.get("content-length")) : null;
  if (declared !== null && Number.isInteger(declared) && declared >= 0) {
    const wanted = Math.min(declared, maxBytes);
    while (reader.buffer.length < wanted) if (!(await reader.more())) throw cut();
    return { body: Buffer.from(reader.take(wanted)), truncated: declared > maxBytes };
  }

  // No length: the page ends with the connection.
  while (reader.buffer.length < maxBytes) if (!(await reader.more())) break;
  return { truncated: reader.buffer.length > maxBytes, body: Buffer.from(reader.take(maxBytes)) };
}

/**
 * Unpacks the start of a page and stops at `maxBytes`, so neither a large page
 * nor a small one that unpacks to something huge is a problem. The flush makes
 * it give what it has when the page itself was cut off.
 */
function unpack(body: Buffer, encoding: "gzip" | "br" | "zlib" | "raw", maxBytes: number): Promise<Buffer> {
  const options = { finishFlush: constants.Z_SYNC_FLUSH };
  const stream =
    encoding === "br"
      ? createBrotliDecompress({ finishFlush: constants.BROTLI_OPERATION_FLUSH })
      : encoding === "gzip"
        ? createGunzip(options)
        : encoding === "zlib"
          ? createInflate(options)
          : createInflateRaw(options);
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let size = 0;
    const done = () => resolve(Buffer.concat(parts).subarray(0, maxBytes));
    stream.on("data", (part: Buffer) => {
      parts.push(part);
      size += part.length;
      if (size < maxBytes) return;
      done();
      stream.destroy();
    });
    stream.on("end", done);
    stream.on("error", reject);
    stream.end(body);
  });
}

/** The start of the page as text. What was cut off is left out. */
export async function textOf(answer: HttpAnswer, maxBytes = MAX_INFLATED_BYTES): Promise<string> {
  let body = answer.body;
  const encodings = (answer.headers.get("content-encoding") ?? "").toLowerCase().split(",").map((part) => part.trim()).reverse();
  if (encodings.length > MAX_ENCODINGS) throw new CheckError("The page is compressed too many times", "BAD_RESPONSE");
  for (const encoding of encodings) {
    if (encoding === "gzip" || encoding === "x-gzip") body = await unpack(body, "gzip", maxBytes);
    else if (encoding === "br") body = await unpack(body, "br", maxBytes);
    // Some servers leave out the header that belongs around it.
    else if (encoding === "deflate") body = await unpack(body, "zlib", maxBytes).catch(() => unpack(body, "raw", maxBytes));
    else if (encoding && encoding !== "identity") throw new CheckError(`The page is compressed in a way that cannot be read (${encoding.slice(0, 20)})`, "BAD_RESPONSE");
  }
  const charset = answer.headers.get("content-type")?.match(/charset=["']?([\w-]+)/i)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset as "utf-8").decode(body);
  } catch {
    return new TextDecoder().decode(body);
  }
}

function writeRequest(url: URL, method: string, request: HttpRequest, trusted: boolean, body: string | null): string {
  const headers = new Map<string, [string, string]>();
  const set = (name: string, value: string) => headers.set(name.toLowerCase(), [name, value]);
  set("User-Agent", USER_AGENT);
  set("Accept", "*/*");
  set("Accept-Encoding", "gzip, deflate, br");
  if (trusted) {
    if (request.auth) set("Authorization", `Basic ${Buffer.from(`${request.auth.user}:${request.auth.password}`).toString("base64")}`);
    for (const { name, value } of request.headers) set(name, value);
  }
  if (body !== null) {
    if (!headers.has("content-type")) set("Content-Type", /^\s*[[{]/.test(body) ? "application/json" : "text/plain; charset=utf-8");
    set("Content-Length", String(Buffer.byteLength(body)));
  }
  // Last, so nothing a user typed can change them.
  set("Host", url.host);
  set("Connection", "close");
  const lines = [...headers.values()].map(([name, value]) => {
    if (/[\r\n\0]/.test(name + value)) throw new CheckError("A header has a line break in it", "BAD_REQUEST");
    return `${name}: ${value}`;
  });
  return `${method} ${url.pathname}${url.search} HTTP/1.1\r\n${lines.join("\r\n")}\r\n\r\n${body ?? ""}`;
}

/** The same site: headers and passwords given for one may go to the other. */
const sameSite = (from: URL, to: URL) =>
  from.origin === to.origin || (from.hostname === to.hostname && from.protocol === "http:" && to.protocol === "https:" && !from.port && !to.port);

export async function request(input: HttpRequest, clock: Clock): Promise<HttpAnswer> {
  let url = new URL(input.url);
  let method = input.method;
  let body = method === "GET" || method === "HEAD" ? null : (input.body ?? null);
  let trusted = true;
  let certExpiresAt: Date | null = null;

  for (let hop = 0; ; hop++) {
    const https = url.protocol === "https:";
    const plain = await openSocket(url.hostname, Number(url.port) || (https ? 443 : 80), clock);
    let socket: Socket = plain;
    if (https) {
      const secured = await secure(plain, url.hostname.replace(/^\[|\]$/g, ""), clock);
      socket = secured.socket;
      // The monitored site's own certificate, not the one it redirects to.
      if (hop === 0) certExpiresAt = secured.expires;
    }

    const reader = new Reader(socket);
    const head = await clock.phase("wait", async () => {
      socket.write(writeRequest(url, method, input, trusted, body));
      return readHead(reader);
    });

    const location = head.headers.get("location");
    if (input.followRedirects && location && [301, 302, 303, 307, 308].includes(head.status)) {
      socket.destroy();
      if (hop >= MAX_REDIRECTS) throw new CheckError(`Redirected more than ${MAX_REDIRECTS} times`, "TOO_MANY_REDIRECTS");
      let next: URL;
      try {
        next = new URL(location, url);
      } catch {
        throw new CheckError("Redirected to an address that is not valid", "BAD_REDIRECT");
      }
      if (next.protocol !== "http:" && next.protocol !== "https:") throw new CheckError("Redirected to something that is not a web page", "BAD_REDIRECT");
      // Once left, a site is not trusted again: what follows is not ours to say.
      trusted &&= sameSite(url, next);
      if (head.status === 303 || ((head.status === 301 || head.status === 302) && method === "POST")) {
        if (method !== "HEAD") method = "GET";
        body = null;
      }
      // What a request carries was meant for the first site only.
      if (!trusted) body = null;
      url = next;
      continue;
    }

    const empty = method === "HEAD" || head.status === 204 || head.status === 304;
    const read = empty ? { body: Buffer.alloc(0), truncated: false } : await clock.phase("transfer", () => readBody(reader, head.headers, input.maxBytes));
    socket.destroy();
    return { status: head.status, statusText: head.statusText, url: url.toString(), headers: head.headers, certExpiresAt, ...read };
  }
}
