import { afterAll, expect, mock, test } from "bun:test";
import * as dns from "node:dns/promises";
import { brotliCompressSync, gzipSync } from "node:zlib";

process.env.ALLOW_PRIVATE_TARGETS = "1";

// A name only the checked lookup can find: whoever asks for it again fails.
const lookup = dns.lookup;
mock.module("node:dns/promises", () => ({
  ...dns,
  lookup: (host: string, options: object) => (host === "rebind.test" ? Promise.resolve([{ address: "127.0.0.1", family: 4 }]) : lookup(host, options)),
}));
const { parse, readSiteMeta } = await import("../utils/site-meta");

const page = (title: string, rest = "") => `<!doctype html><html><head><title>${title}</title><meta property="og:image" content="/card.png">${rest}</head><body></body></html>`;
const long = page("Long", "") + `<p>${Array.from({ length: 200_000 }, () => Math.random().toString(36)).join(" ")}</p>`;
const html = (body: BodyInit, headers = {}) => new Response(body, { headers: { "content-type": "text/html; charset=utf-8", ...headers } });
const paths: string[] = [];
const site = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(request): Response {
    const { pathname } = new URL(request.url);
    paths.push(pathname);
    if (pathname === "/moved") return new Response(null, { status: 302, headers: { location: "/page" } });
    if (pathname === "/page") return html(page("Caf&eacute; &amp; Bar"));
    if (pathname === "/long") return html(long);
    if (pathname === "/gzip") return html(new Uint8Array(gzipSync(long)), { "content-encoding": "gzip" });
    if (pathname === "/br") return html(new Uint8Array(brotliCompressSync(long)), { "content-encoding": "br" });
    if (pathname === "/json") return Response.json({ ok: true });
    if (pathname === "/inside") {
      // From here on the guard is on, as in production.
      delete process.env.ALLOW_PRIVATE_TARGETS;
      return new Response(null, { status: 302, headers: { location: `http://127.0.0.1:${site.port}/secret` } });
    }
    if (pathname === "/secret") return html(page("Secret"));
    if (pathname === "/") return html(page("Front"));
    return new Response("no", { status: 404 });
  },
});
const at = (path: string) => `http://127.0.0.1:${site.port}${path}`;
afterAll(() => {
  site.stop(true);
  mock.restore();
});

test("title, description and image are read", () => {
  const read = (head: string) => parse(`<html><head>${head}</head><body><meta name="description" content="no"></body>`, "https://a.example/x/");
  expect(read(`<TITLE data-x="1">One &#38;\n two</TITLE><meta name=description content='It&apos;s "it"'><META content="card.png" property="og:image" />`)).toEqual({
    title: "One & two",
    description: `It's "it"`,
    image: "https://a.example/x/card.png",
  });
  expect(read(`<title>Plain</title><meta property="og:title" content="Shared"><meta property="og:title" content="Second"><meta property="og:image" content="javascript:alert(1)">`)).toEqual({ title: "Shared", description: null, image: null });
  // Too long to be one of them, or cut off.
  expect(read(`<meta name="x" content="${"a".repeat(9_000)}"><title>After</title>`).title).toBe("After");
  expect(parse(`<title>Whole</title><meta property="og:title" content="cut o`, "https://a.example").title).toBe("Whole");
});

test("no page takes long to go through, whatever is in it", () => {
  const size = 2_000_000;
  const fill = (text: string, end = "") => text.repeat(Math.ceil(size / text.length)) + end;
  const inTags = (text: string) => fill(`<meta ${text.repeat(Math.floor(3_900 / text.length))}>`);
  const hostile: string[] = [
    ...["<meta", "<title", "<link", "<meta ", "<title ", "</head", "<", "<meta>", "<title>", "<title></title>", "<meta name=a content=b>", "&", "&a", "&#x1", "&#1", '"', "'", '<meta content="', "<meta content='", '<title a="', " ", "\n"].flatMap((text) => [fill(text), fill(text, ">")]),
    ...["content", "content ", "content=", "content = ", 'content="', "content='", "property=", "name=\"'", " ", "a", "a=", "a =", '"', "'"].map(inTags),
    ...["&", "&a", "&#", "&#1", "&#x", "&#xf", " ", "a ", "&amp"].flatMap((text) => [
      `<title>${fill(text)}</title>`,
      `<title>${text.repeat(1_000)}</title>`,
      `<meta name="description" content="${text.repeat(900)}"><meta property="og:image" content="${text.repeat(900)}">`,
    ]),
    `<meta content="${fill("a")}`,
    `<meta content="${fill(" ")}">`,
  ];
  for (const text of hostile) {
    const from = performance.now();
    parse(text, "https://a.example");
    expect([text.slice(0, 40), performance.now() - from < 500]).toEqual([text.slice(0, 40), true]);
  }
});

test("a page is found through a redirect, compressed, or cut off", async () => {
  expect(await readSiteMeta(at("/moved"))).toMatchObject({ title: "Caf&eacute; & Bar", image: at("/card.png") });
  for (const path of ["/long", "/gzip", "/br"]) expect([path, await readSiteMeta(at(path))]).toMatchObject([path, { title: "Long", image: at("/card.png") }]);
  // What has no page of its own is shown by the site's front page.
  for (const path of ["/json", "/missing"]) expect([path, (await readSiteMeta(at(path))).title]).toEqual([path, "Front"]);
});

test("it connects to the address that was checked", async () => {
  expect((await readSiteMeta(`http://rebind.test:${site.port}/page`)).title).toBe("Caf&eacute; & Bar");
});

test("a redirect into the private network is not followed", async () => {
  const meta = await readSiteMeta(at("/inside"));
  process.env.ALLOW_PRIVATE_TARGETS = "1";
  expect(meta).toMatchObject({ title: null, image: null });
  expect(paths).not.toContain("/secret");
});
