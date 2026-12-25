import { cache } from "react";
import { getPublicStatusPage } from "store/metrics";

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** One database read per request, however many parts of the page ask. */
export const loadStatusPage = cache(async (slug: string) => {
  if (slug.length > 40 || !SLUG_PATTERN.test(slug)) return null;
  return getPublicStatusPage(slug);
});
