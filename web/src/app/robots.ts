import type { MetadataRoute } from "next";

const SITE = "https://linedrift.app";

/** Public pages are crawlable; member pages and APIs are not. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/dashboard", "/account", "/api/", "/auth/"] }],
    sitemap: `${SITE}/sitemap.xml`,
    host: SITE,
  };
}
