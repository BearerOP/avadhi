import type { MetadataRoute } from "next";
import { SITE_ORIGIN, SITE_PAGES } from "../lib/site-pages";

// Every public page of the site. Status pages belong to their owners and are
// shared by them, so they are not listed here.
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE_ORIGIN}/`, changeFrequency: "weekly", priority: 1 },
    ...SITE_PAGES.map((page) => ({ url: `${SITE_ORIGIN}${page.href}`, changeFrequency: "monthly" as const, priority: 0.8 })),
  ];
}
