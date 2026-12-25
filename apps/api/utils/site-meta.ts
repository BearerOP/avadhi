// Reads a monitored site's own title, description and share image, so its
// service page can show what the site looks like.
//
// This fetches an address a user typed in, from our server. Every hop is
// therefore checked before it is requested: http or https only, no private
// or local hosts (by name and by what the name resolves to), a few redirects
// at most, a short timeout, and only the first part of an HTML page is read.

import { lookup } from "node:dns/promises";
import { isPrivateHost } from "./validate";

export interface SiteMeta {
  title: string | null;
  description: string | null;
  image: string | null;
  fetchedAt: string;
}

const TIMEOUT_MS = 6_000;
const MAX_BYTES = 400_000;
const MAX_REDIRECTS = 4;
const FOUND_TTL_MS = 6 * 60 * 60 * 1000;
const EMPTY_TTL_MS = 30 * 60 * 1000;
const MAX_ENTRIES = 500;

const cache = new Map<string, { meta: SiteMeta; expiresAt: number }>();
const pending = new Map<string, Promise<SiteMeta>>();

const guarded = process.env.NODE_ENV === "production";

async function assertPublic(url: URL) {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("protocol");
  if (url.username || url.password) throw new Error("credentials");
  if (!guarded) return;

  const host = url.hostname.toLowerCase();
  if (isPrivateHost(host) || !host.includes(".")) throw new Error("private host");

  // A public name can still point at a private address.
  const addresses = await lookup(host, { all: true });
  for (const { address, family } of addresses) {
    if (isPrivateHost(family === 6 ? `[${address}]` : address)) throw new Error("private address");
  }
}

/** The start of an HTML page, or null when the address does not serve one. */
async function fetchHtml(start: string): Promise<{ html: string; url: string } | null> {
  let current = new URL(start);
  const deadline = AbortSignal.timeout(TIMEOUT_MS);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublic(current);
    const response = await fetch(current, {
      redirect: "manual",
      signal: deadline,
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "User-Agent": "AvadhiBot/1.0 (+https://avadhi.bearerop.in)",
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) return null;
      current = new URL(location, current);
      continue;
    }

    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !/text\/html|application\/xhtml/i.test(type) || !response.body) {
      await response.body?.cancel();
      return null;
    }

    // The tags wanted are in <head>; the rest of a large page is not read.
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
    }
    await reader.cancel().catch(() => undefined);
    return { html: Buffer.concat(chunks).toString("utf8"), url: current.toString() };
  }

  return null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

const decode = (text: string) =>
  text
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
      if (code[0] === "#") {
        const point = code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
      }
      return ENTITIES[code.toLowerCase()] ?? whole;
    })
    .replace(/\s+/g, " ")
    .trim();

const clip = (text: string | null, max: number) => {
  if (!text) return null;
  const clean = decode(text);
  if (!clean) return null;
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
};

function parse(html: string, pageUrl: string): Omit<SiteMeta, "fetchedAt"> {
  const head = html.slice(0, (html.search(/<\/head>/i) + 1 || html.length + 1) - 1);
  const tags = new Map<string, string>();

  for (const [tag] of head.matchAll(/<meta\b[^>]*>/gi)) {
    const attribute = (name: string) =>
      tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"))?.slice(1).find((v) => v !== undefined);
    const key = (attribute("property") ?? attribute("name"))?.toLowerCase();
    const content = attribute("content");
    if (key && content && !tags.has(key)) tags.set(key, content);
  }

  const pick = (...keys: string[]) => keys.map((key) => tags.get(key)).find(Boolean) ?? null;
  const titleTag = head.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? null;

  let image: string | null = null;
  const rawImage = pick("og:image:secure_url", "og:image", "twitter:image", "twitter:image:src");
  if (rawImage) {
    try {
      const resolved = new URL(decode(rawImage), pageUrl);
      if (resolved.protocol === "https:" || resolved.protocol === "http:") image = resolved.toString().slice(0, 2000);
    } catch {
      // Not an address: there is no image.
    }
  }

  return {
    title: clip(pick("og:title", "twitter:title") ?? titleTag, 120),
    description: clip(pick("og:description", "twitter:description", "description"), 240),
    image,
  };
}

async function load(url: string): Promise<SiteMeta> {
  const empty = { title: null, description: null, image: null };
  let found: Omit<SiteMeta, "fetchedAt"> = empty;

  try {
    // The monitored address is often a health endpoint; the site's front page
    // is what carries the title and image.
    const candidates = [url, new URL("/", url).toString()].filter((value, index, all) => all.indexOf(value) === index);
    for (const candidate of candidates) {
      const page = await fetchHtml(candidate);
      if (!page) continue;
      found = parse(page.html, page.url);
      if (found.title || found.image) break;
    }
  } catch {
    // Unreachable, refused or too slow: the service page simply has no preview.
    found = empty;
  }

  return { ...found, fetchedAt: new Date().toISOString() };
}

export async function readSiteMeta(url: string): Promise<SiteMeta> {
  const hit = cache.get(url);
  if (hit && hit.expiresAt > Date.now()) return hit.meta;

  // Several requests for the same site share one fetch.
  let request = pending.get(url);
  if (!request) {
    request = load(url).finally(() => pending.delete(url));
    pending.set(url, request);
  }
  const meta = await request;

  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
  cache.set(url, { meta, expiresAt: Date.now() + (meta.title || meta.image ? FOUND_TTL_MS : EMPTY_TTL_MS) });
  return meta;
}
