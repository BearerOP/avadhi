import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { createServer, type Server, type Socket } from "node:net";
import { brotliCompressSync, deflateRawSync, deflateSync, gzipSync } from "node:zlib";
import { runCheck, specOf, type CheckSpec } from "../index";
import { isPrivateAddress, isPrivateHost } from "../guard";
import { textOf } from "../http";
import { open, seal } from "../secrets";

process.env.ALLOW_PRIVATE_TARGETS = "1";
process.env.SECRETS_KEY = "test-key-test-key-test-key-test-key";

// Answers byte by byte as each test wants, which a real HTTP server would tidy up.
const seen: { path: string; head: string; body: string }[] = [];
const servers: Server[] = [];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A page of 5 MB, or of more than 1 MB when compressed, with the word on its first line. */
const large = `<h1>needle</h1>${"All is well. ".repeat(400_000)}`;
const dense = Buffer.concat([Buffer.from("needle "), randomBytes(1_500_000)]);
const send = (encoding: string, body: Buffer) => (s: Socket) => {
  s.write(`HTTP/1.1 200 OK\r\nContent-Encoding: ${encoding}\r\nContent-Length: ${body.length}\r\n\r\n`);
  s.end(body);
};

const answers: Record<string, (socket: Socket) => unknown> = {
  "/ok": (s) => s.end("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello"),
  "/slow": async (s) => {
    await sleep(120);
    s.write("HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\nhello");
    await sleep(120);
    s.end("world");
  },
  "/chunked": async (s) => {
    s.write("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n6;x=1\r\nhel");
    await sleep(10);
    s.write("lo \r");
    await sleep(10);
    s.end("\n5\r\nworld\r\n0\r\n\r\n");
  },
  "/gzip": (s) => {
    const body = gzipSync("The magic word is Sésame");
    s.write(`HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\nContent-Length: ${body.length}\r\n\r\n`);
    s.end(body);
  },
  "/br": (s) => {
    const body = brotliCompressSync("The magic word is Sésame");
    s.write(`HTTP/1.1 200 OK\r\nContent-Encoding: br\r\nContent-Length: ${body.length}\r\n\r\n`);
    s.end(body);
  },
  "/bomb": (s) => {
    const body = gzipSync(Buffer.alloc(50 * 1024 * 1024));
    s.write(`HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\nContent-Length: ${body.length}\r\n\r\n`);
    s.end(body);
  },
  "/until-close": (s) => s.end("HTTP/1.0 200 OK\r\n\r\nno length given"),
  "/endless": async (s) => {
    s.write("HTTP/1.1 200 OK\r\n\r\n");
    while (!s.destroyed) {
      s.write(Buffer.alloc(64 * 1024, 97));
      await sleep(1);
    }
  },
  "/large-gzip": send("gzip", gzipSync(large)),
  "/large-br": send("br", brotliCompressSync(large)),
  "/large-deflate": send("deflate", deflateSync(large)),
  "/large-raw": send("deflate", deflateRawSync(large)),
  "/large-twice": send("gzip, br", brotliCompressSync(gzipSync(large))),
  "/dense-gzip": send("gzip", gzipSync(dense)),
  "/dense-br": send("br", brotliCompressSync(dense)),
  "/dense-deflate": send("deflate", deflateSync(dense)),
  "/dense-raw": send("deflate", deflateRawSync(dense)),
  "/not-gzip": send("gzip", Buffer.from("needle, but not compressed")),
  "/many-times": send(Array(50).fill("gzip").join(", "), gzipSync("needle")),
  "/nul": (s) => s.end("HTTP/1.1 500 Err\0or\x07\x7f!\r\nContent-Length: 0\r\n\r\n"),
  "/continue": (s) => s.end("HTTP/1.1 103 Early Hints\r\nLink: </a>\r\n\r\nHTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n"),
  "/503": (s) => s.end("HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\n\r\n"),
  "/empty": (s) => s.end(),
  "/half": (s) => s.end("HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\nhalf"),
  "/garbage": (s) => s.end("SSH-2.0-OpenSSH_9.6\r\n\r\n"),
  "/hang": () => undefined,
  "/loop": (s) => s.end("HTTP/1.1 302 Found\r\nLocation: /loop\r\nContent-Length: 0\r\n\r\n"),
  "/relative": (s) => s.end("HTTP/1.1 302 Found\r\nLocation: ok\r\nContent-Length: 0\r\n\r\n"),
  "/file": (s) => s.end("HTTP/1.1 302 Found\r\nLocation: file:///etc/passwd\r\n\r\n"),
  "/elsewhere": (s) => s.end(`HTTP/1.1 307 Temporary Redirect\r\nLocation: http://127.0.0.1:${ports[1]}/ok\r\n\r\n`),
  "/back": (s) => s.end(`HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:${ports[1]}/return\r\n\r\n`),
  "/return": (s) => s.end(`HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:${ports[0]}/ok\r\n\r\n`),
  "/inside": (s) => {
    // From here on the guard is on, as in production.
    delete process.env.ALLOW_PRIVATE_TARGETS;
    s.end("HTTP/1.1 302 Found\r\nLocation: http://169.254.169.254/latest/meta-data\r\n\r\n");
  },
};
const ports: number[] = [];

beforeAll(async () => {
  for (let index = 0; index < 2; index++) {
    const server = createServer((socket) => {
      socket.on("error", () => undefined);
      let text = "";
      let answered = false;
      socket.on("data", (chunk) => {
        text += chunk.toString("latin1");
        const end = text.indexOf("\r\n\r\n");
        if (end < 0 || answered) return;
        const head = text.slice(0, end);
        const body = text.slice(end + 4);
        if (body.length < Number(head.match(/content-length: (\d+)/i)?.[1] ?? 0)) return;
        answered = true;
        const path = head.split(" ")[1]!;
        seen.push({ path: `${index}${path}`, head, body });
        answers[path]?.(socket);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    ports.push((server.address() as { port: number }).port);
    servers.push(server);
  }
});
afterAll(() => servers.forEach((server) => server.close()));

const check = (path: string, over: Partial<CheckSpec> = {}) =>
  runCheck({
    type: "HTTP",
    url: `http://127.0.0.1:${ports[0]}${path}`,
    keyword: null,
    statuses: [],
    dnsType: null,
    dnsExpected: null,
    method: "GET",
    body: null,
    auth: null,
    headers: [],
    timeoutSeconds: 2,
    followRedirects: true,
    ...over,
  });

describe("answers", () => {
  test("a plain page is up, and its phases are known", async () => {
    const result = await check("/ok");
    expect(result).toMatchObject({ up: true, cause: null, statusCode: 200, statusText: "OK" });
    expect(result.phases.connect).not.toBeNull();
    expect(result.phases.tls).toBeNull();
  });
  test("waiting and transfer are told apart", async () => {
    const { phases, ms, up } = await check("/slow");
    expect(up).toBe(true);
    for (const phase of [phases.wait!, phases.transfer!]) {
      expect(phase).toBeGreaterThan(100);
      expect(phase).toBeLessThan(200);
    }
    const sum = Object.values(phases).reduce<number>((total, value) => total + (value ?? 0), 0);
    expect(Math.abs(sum - ms)).toBeLessThan(15);
  });
  test("odd but valid ways of answering", async () => {
    for (const path of ["/chunked", "/until-close", "/continue", "/relative", "/endless"]) expect([path, (await check(path)).up]).toEqual([path, true]);
  });
  test("what is wrong is said", async () => {
    const causes: Record<string, string> = {
      "/503": "HTTP 503",
      "/empty": "The connection was closed without an answer",
      "/half": "The connection was closed before the page was complete",
      "/garbage": "The answer is not HTTP",
      "/loop": "Redirected more than 5 times",
      "/file": "Redirected to something that is not a web page",
    };
    for (const [path, cause] of Object.entries(causes)) expect([path, await check(path)]).toMatchObject([path, { up: false, cause }]);
  });
  test("a page that never answers is given up on in time", async () => {
    const result = await check("/hang", { timeoutSeconds: 0.3 });
    expect(result).toMatchObject({ up: false, cause: expect.stringContaining("No answer within") });
    expect(result.ms).toBeLessThan(400);
  });
  test("a closed port", async () => {
    expect(await check("", { url: "http://127.0.0.1:1/" })).toMatchObject({ up: false, cause: "The connection was refused" });
  });
});

describe("conditions", () => {
  test("a keyword is found in plain, chunked and compressed pages", async () => {
    expect((await check("/chunked", { type: "KEYWORD", keyword: "HELLO world" })).up).toBe(true);
    expect((await check("/gzip", { type: "KEYWORD", keyword: "sésame" })).up).toBe(true);
    expect((await check("/br", { type: "KEYWORD", keyword: "sésame" })).up).toBe(true);
    expect(await check("/gzip", { type: "KEYWORD", keyword: "nope" })).toMatchObject({ up: false, cause: "The page does not contain “nope”" });
    expect((await check("/gzip", { type: "KEYWORD_ABSENT", keyword: "nope" })).up).toBe(true);
    expect(await check("/ok", { type: "KEYWORD_ABSENT", keyword: "hello" })).toMatchObject({ up: false, cause: "The page contains “hello”" });
  });
  test("only the start of a large compressed page is unpacked, and it is searched", async () => {
    for (const path of ["/large-gzip", "/large-br", "/large-deflate", "/large-raw", "/large-twice", "/dense-gzip", "/dense-br", "/dense-deflate", "/dense-raw"])
      expect([path, await check(path, { type: "KEYWORD", keyword: "needle" })]).toMatchObject([path, { up: true, cause: null }]);
    for (const path of ["/not-gzip", "/many-times"]) expect([path, (await check(path, { type: "KEYWORD", keyword: "needle" })).up]).toEqual([path, false]);
  });
  test("a page that unpacks to something huge is read no further than any other", async () => {
    const answer = { status: 200, statusText: "", url: "", headers: new Map([["content-encoding", "gzip"]]), body: gzipSync(Buffer.alloc(50 * 1024 * 1024)), truncated: false, certExpiresAt: null };
    expect((await textOf(answer)).length).toBe(1024 * 1024);
    expect((await check("/bomb", { type: "KEYWORD", keyword: "x" })).up).toBe(false);
  });
  test("what is kept of an answer can be stored", async () => {
    // Postgres refuses a NUL and half a character, and the check would be lost.
    expect(await check("/nul")).toMatchObject({ up: false, statusCode: 500, statusText: "Err or !" });
    const { cause } = await check("/ok", { type: "KEYWORD", keyword: `a\0${"b".repeat(36)}😀 and more` });
    expect(cause).toStartWith("The page does not contain “a bbb");
    expect([/\p{Cc}/u.test(cause!), cause!.isWellFormed()]).toEqual([false, true]);
  });
  test("status codes", async () => {
    expect((await check("/503", { type: "STATUS", statuses: [200, 503] })).up).toBe(true);
    expect(await check("/ok", { type: "STATUS", statuses: [404] })).toMatchObject({ up: false, cause: "HTTP 200, expected 404" });
    expect((await check("/relative", { type: "STATUS", statuses: [302], followRedirects: false })).up).toBe(true);
    expect((await check("/relative", { followRedirects: false })).up).toBe(true);
  });
  test("a TCP port", async () => {
    expect((await check("", { type: "TCP", url: `tcp://127.0.0.1:${ports[0]}` })).up).toBe(true);
    expect((await check("", { type: "TCP", url: "tcp://127.0.0.1:1" })).up).toBe(false);
  });
});

describe("what is sent", () => {
  const secret = { auth: { user: "ann", password: "pä:ss" }, headers: [{ name: "X-Key", value: "k1" }, { name: "Host", value: "evil.example" }] };
  const last = (path: string) => seen.filter((entry) => entry.path === path).at(-1)!;

  test("login, headers and body reach the site; Host cannot be changed", async () => {
    await check("/ok", { ...secret, method: "POST", body: '{"a":1}' });
    const { head, body } = last("0/ok");
    expect(head).toContain(`Authorization: Basic ${Buffer.from("ann:pä:ss").toString("base64")}`);
    expect(head).toContain("X-Key: k1");
    expect(head).toContain("Content-Type: application/json");
    expect(head).toContain(`Host: 127.0.0.1:${ports[0]}`);
    expect(head).not.toContain("evil.example");
    expect(body).toBe('{"a":1}');
  });
  test("they follow a redirect on the same site only", async () => {
    await check("/relative", secret);
    expect(last("0/ok").head).toContain("X-Key: k1");
    await check("/elsewhere", { ...secret, method: "POST", body: "secret" });
    expect(last("1/ok").head).not.toMatch(/X-Key|Authorization/);
    expect(last("1/ok").body).toBe("");
    // Not even back on the first site: the other one chose that address.
    await check("/back", secret);
    expect(last("0/ok").head).not.toMatch(/X-Key|Authorization/);
  });
  test("a header with a line break is refused", async () => {
    expect((await check("/ok", { headers: [{ name: "X", value: "a\r\nY: b" }] })).cause).toContain("line break");
  });
});

describe("the private network", () => {
  test("addresses", () => {
    const inside = ["127.0.0.1", "10.1.2.3", "172.31.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::7f00:1", "2002:7f00:1::", "nonsense"];
    const outside = ["1.1.1.1", "172.32.0.1", "8.8.8.8", "2606:4700:4700::1111", "::ffff:8.8.8.8"];
    expect(inside.filter((address) => !isPrivateAddress(address))).toEqual([]);
    expect(outside.filter(isPrivateAddress)).toEqual([]);
    expect(["localhost", "printer", "db.internal", "[::1]", "a.local."].every(isPrivateHost)).toBe(true);
    expect(isPrivateHost("example.com")).toBe(false);
  });
  test("a redirect into it is not followed", async () => {
    const result = await check("/inside");
    process.env.ALLOW_PRIVATE_TARGETS = "1";
    expect(result).toMatchObject({ up: false, cause: "The address leads to a private network" });
  });
  test("it is never allowed in production", async () => {
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    const result = await check("/ok");
    process.env.NODE_ENV = before;
    expect(result.cause).toBe("The address leads to a private network");
  });
});

describe("secrets", () => {
  test("open only for the row and the key they were sealed with", () => {
    const sealed = seal("pässword", "row-1");
    expect(open(sealed, "row-1")).toBe("pässword");
    expect(sealed).not.toContain("ssword");
    expect(() => open(sealed, "row-2")).toThrow();
    const key = process.env.SECRETS_KEY;
    process.env.SECRETS_KEY = "another-key-another-key-another-key-1";
    expect(() => open(sealed, "row-1")).toThrow();
    process.env.SECRETS_KEY = key;
  });
  test("a stored monitor becomes a check", () => {
    const row = { id: "m", type: "HTTP", url: "https://a.example", keyword: null, statuses: [], dnsType: null, dnsExpected: null, method: "GET", body: null, authUser: "ann", authSecret: seal("pw", "m"), headers: seal('[{"name":"X","value":"1"}]', "m"), timeoutSeconds: 5, followRedirects: true } as const;
    expect(specOf({ ...row, statuses: [] })).toMatchObject({ auth: { user: "ann", password: "pw" }, headers: [{ name: "X", value: "1" }] });
  });
});
