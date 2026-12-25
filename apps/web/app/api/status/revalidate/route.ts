import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";
import { authOptions } from "../../../../lib/auth";
import { SLUG_PATTERN } from "../../../../lib/status-page";

// Called by the status page editor after a save, so the public page and the
// widget show the change at once instead of up to a minute later.
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ message: "Sign in first" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const slugs: unknown[] = Array.isArray(body?.slugs) ? body.slugs.slice(0, 4) : [];
  const valid = slugs.filter(
    (slug): slug is string => typeof slug === "string" && slug.length <= 40 && SLUG_PATTERN.test(slug)
  );

  // Refreshing a page only makes it be read again from the database, so a
  // signed-in user asking for someone else's address changes nothing there.
  for (const slug of valid) {
    revalidatePath(`/status/${slug}`);
    revalidatePath(`/embed/${slug}`);
  }

  return NextResponse.json({ revalidated: valid });
}
