/**
 * Sitemap Generator
 *
 * Generates a static sitemap.xml for known routes.
 * Run after build: node scripts/run-postbuild.mjs
 *
 * For dynamic routes (events, instructors), this script would query
 * Supabase for slugs. When Supabase is not configured, it generates
 * only the static routes.
 */

import { writeFileSync } from "fs";
import { resolve } from "path";
import { BLOG_PUBLISHED, BLOG_CATEGORIES } from "../src/config/blog";
import { CALC_ROUTE } from "../src/content/studioCalculator";
import { loadPublishedPosts } from "./load-blog-posts";

const SITE_URL = process.env.VITE_APP_URL || "https://tandavastudio.com";

const staticRoutes = [
  { path: "/", priority: "1.0", changefreq: "daily" },
  // The three audience doors. /schedule, /events, /instructors and /on-demand
  // still render demo data, so they stay out of the map (and robots.txt).
  { path: "/discover", priority: "0.9", changefreq: "daily" },
  // "/" is the owner home on the hosted product; /for-studios renders the same
  // page with canonical "/", so it stays out of the map.
  { path: "/studio-app", priority: "0.9", changefreq: "weekly" },
  { path: "/yoga-studio-software", priority: "0.8", changefreq: "monthly" },
  { path: "/class-booking-software", priority: "0.8", changefreq: "monthly" },
  // Decision page. Prerendered by scripts/prerender-pages.ts like the landing pages.
  { path: "/mindbody-alternatives", priority: "0.8", changefreq: "monthly" },
  { path: "/open-source", priority: "0.6", changefreq: "monthly" },
  { path: "/demo", priority: "0.6", changefreq: "monthly" },
  // Public tools. Prerendered by scripts/prerender-tools.ts.
  { path: CALC_ROUTE, priority: "0.8", changefreq: "monthly" },
];

// Blog routes are only added once the blog is published (see src/config/blog.ts).
// While unpublished the pages render `noindex`, so they're kept out of the map.
const publishedPosts = BLOG_PUBLISHED ? loadPublishedPosts() : [];
const blogRoutes = BLOG_PUBLISHED
  ? [
      { path: "/blog", priority: "0.8", changefreq: "weekly" },
      // Only categories with posts: scripts/prerender-blog.ts skips empty ones,
      // so listing them sent crawlers to an empty app shell with no canonical.
      ...BLOG_CATEGORIES.filter((c) => publishedPosts.some((p) => p.category === c.slug)).map((c) => ({
        path: `/blog/category/${c.slug}`,
        priority: "0.6",
        changefreq: "weekly",
      })),
      ...publishedPosts.map((p) => ({
        path: `/blog/${p.slug}`,
        priority: "0.7",
        changefreq: "monthly",
      })),
    ]
  : [];

// No <lastmod>: the build date on every URL told crawlers that every page
// changed on every deploy, and Google ignores lastmod that is not accurate.
// Add it back per route only from a real "last edited" date.
function generateSitemap(routes: typeof staticRoutes): string {
  const urls = routes
    .map(
      (route) => `  <url>
    <loc>${SITE_URL}${route.path}</loc>
    <changefreq>${route.changefreq}</changefreq>
    <priority>${route.priority}</priority>
  </url>`
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>`;
}

const allRoutes = [...staticRoutes, ...blogRoutes];
const sitemap = generateSitemap(allRoutes);
const outputPath = resolve(process.cwd(), "dist", "sitemap.xml");

try {
  writeFileSync(outputPath, sitemap, "utf-8");
  console.log(`Sitemap generated: ${outputPath} (${allRoutes.length} URLs)`);
} catch {
  // dist/ may not exist yet — write to public/ as fallback
  const fallbackPath = resolve(process.cwd(), "public", "sitemap.xml");
  writeFileSync(fallbackPath, sitemap, "utf-8");
  console.log(`Sitemap generated: ${fallbackPath} (${allRoutes.length} URLs)`);
}
