// Reads a monitored site's own title, description and share image, so its
// service page can show what the site looks like.
//
// This fetches an address a user typed in, from our server, so it goes through
// the checker's own client: http or https only, every hop checked for private
// or local hosts and connected to at exactly the address that was checked, a
// few redirects at most, a short timeout, and only the first part of a page.

import { Clock, request, textOf } from "checker/http";

export interface SiteMeta {
  title: string | null;
  description: string | null;
  image: string | null;
  fetchedAt: string;
}

const TIMEOUT_MS = 6_000;
const MAX_BYTES = 256 * 1024;
/** A longer tag or title is not one we want. */
const MAX_TAG = 4_000;
const FOUND_TTL_MS = 6 * 60 * 60 * 1000;
const EMPTY_TTL_MS = 30 * 60 * 1000;
const MAX_ENTRIES = 500;

const cache = new Map<string, { meta: SiteMeta; expiresAt: number }>();
const pending = new Map<string, Promise<SiteMeta>>();

/** The start of an HTML page, or null when the address does not serve one. */
async function fetchHtml(url: string): Promise<{ html: string; url: string } | null> {
  if (!/^https?:/i.test(url)) return null;
  const clock = new Clock(TIMEOUT_MS);
  try {
    const headers = [{ name: "Accept", value: "text/html,application/xhtml+xml" }];
    const answer = await request({ url, method: "GET", headers, followRedirects: true, maxBytes: MAX_BYTES }, clock);
    if (answer.status < 200 || answer.status > 299 || !/text\/html|application\/xhtml/i.test(answer.headers.get("content-type") ?? "")) return null;
    // The tags wanted are in <head>; the rest of a large page is not read.
    return { html: await textOf(answer, MAX_BYTES), url: answer.url };
  } finally {
    clock.stop();
  }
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

const attribute = (name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
const [PROPERTY, NAME, CONTENT] = [attribute("property"), attribute("name"), attribute("content")];
const read = (tag: string, wanted: RegExp) => tag.match(wanted)?.slice(1).find((value) => value !== undefined);

/**
 * The page is whatever its owner wants it to be, and this runs in the process
 * that does everything else. So it is gone through once, always onwards from
 * the end of the last tag: an expression that looks for the end of a tag from
 * each of its many starts can take minutes.
 */
export function parse(html: string, pageUrl: string): Omit<SiteMeta, "fetchedAt"> {
  const tags = new Map<string, string>();
  let titleTag: string | null = null;

  const starts = /<(?:meta\b|title\b|\/head>)/gi;
  for (let start = starts.exec(html); start; start = starts.exec(html)) {
    const what = start[0].toLowerCase();
    const end = html.indexOf(">", start.index);
    if (what === "</head>" || end < 0) break;
    starts.lastIndex = end + 1;

    if (what === "<title") {
      const close = html.indexOf("<", end);
      if (close < 0) break;
      starts.lastIndex = close;
      if (titleTag === null && close - end <= MAX_TAG) titleTag = html.slice(end + 1, close);
      continue;
    }
    if (end - start.index > MAX_TAG) continue;
    const tag = html.slice(start.index, end + 1);
    const key = (read(tag, PROPERTY) ?? read(tag, NAME))?.toLowerCase();
    const content = read(tag, CONTENT);
    if (key && content && !tags.has(key)) tags.set(key, content);
  }

  const pick = (...keys: string[]) => keys.map((key) => tags.get(key)).find(Boolean) ?? null;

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
