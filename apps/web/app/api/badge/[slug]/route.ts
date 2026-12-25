import { loadStatusPage } from "../../../../lib/status-page";
import type { OverallState } from "../../../../lib/types";

// A small SVG badge for a README or a footer: "status | operational".
export const dynamic = "force-dynamic";

const STATE: Record<OverallState | "unknown", { text: string; color: string }> = {
  operational: { text: "operational", color: "#0d9488" },
  partial: { text: "partial outage", color: "#ea580c" },
  major: { text: "major outage", color: "#dc2626" },
  pending: { text: "pending", color: "#737373" },
  paused: { text: "paused", color: "#737373" },
  unknown: { text: "not found", color: "#737373" },
};

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

// Verdana 11px averages a little over 6px a character; close enough to size
// the two halves without measuring text on the server.
const widthOf = (text: string) => Math.round(text.length * 6.4) + 12;

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = await loadStatusPage(slug);
  const state = STATE[page?.overall ?? "unknown"];

  const wanted = new URL(request.url).searchParams.get("label") ?? "status";
  const label = escape(wanted.slice(0, 30)) || "status";
  const left = widthOf(wanted.slice(0, 30) || "status");
  const right = widthOf(state.text);
  const total = left + right;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="20" role="img" aria-label="${label}: ${state.text}">
<title>${label}: ${state.text}</title>
<clipPath id="r"><rect width="${total}" height="20" rx="4"/></clipPath>
<g clip-path="url(#r)"><rect width="${left}" height="20" fill="#262626"/><rect x="${left}" width="${right}" height="20" fill="${state.color}"/></g>
<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">
<text x="${left / 2}" y="14">${label}</text><text x="${left + right / 2}" y="14">${state.text}</text>
</g>
</svg>`;

  return new Response(svg, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=300",
      // The badge is an image; nothing in it may ever run.
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
