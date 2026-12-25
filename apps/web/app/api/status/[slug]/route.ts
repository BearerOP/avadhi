import { NextResponse } from "next/server";
import { loadStatusPage } from "../../../../lib/status-page";

// The same data the public status page shows, as JSON, for anyone who would
// sooner draw their own. Readable from any site.
export const dynamic = "force-dynamic";

const headers = {
  "Access-Control-Allow-Origin": "*",
  // Shared caches keep an answer for a minute, so this cannot be used to
  // hammer the database.
  "Cache-Control": "public, max-age=30, s-maxage=60, stale-while-revalidate=300",
};

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = await loadStatusPage(slug);
  if (!page) {
    return NextResponse.json({ message: "Status page not found" }, { status: 404, headers });
  }
  return NextResponse.json(page, { headers });
}
