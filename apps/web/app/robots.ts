import type { MetadataRoute } from "next";
import { SITE_ORIGIN } from "../lib/site-pages";

export default function robots(): MetadataRoute.Robots {
  return {
    // The dashboard is behind a sign-in, and the links in emails are one person's own.
    rules: [{ userAgent: "*", allow: "/", disallow: ["/o/", "/dashboard", "/setup", "/ack/", "/invite/", "/api/"] }],
    sitemap: `${SITE_ORIGIN}/sitemap.xml`,
  };
}
