import { MetadataRoute } from "next"
import { getBaseURL } from "@lib/util/env"

// AI-training and AI-search crawlers. Google, Bing, Apple and Meta's link
// preview bot (facebookexternalhit) stay allowed under "*". Keep in sync with
// apps/storefront-starter/src/app/robots.ts.
const BLOCKED_CRAWLERS = [
  "meta-webindexer",
  "meta-externalagent",
  "GPTBot",
  "ClaudeBot",
  "Amazonbot",
  "CCBot",
  "Bytespider",
  "ReflectionBot",
  "ElevenLabsCrawler",
]

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getBaseURL()

  return {
    rules: [
      // Crawlers that read every product page but send no shoppers. On
      // 2026-12-04, meta-webindexer alone was 86% of this site's Vercel origin
      // transfer (820 MB in ~5 h). The Vercel firewall also denies these;
      // this rule asks well-behaved ones to stop before they get there.
      {
        userAgent: BLOCKED_CRAWLERS,
        disallow: "/",
      },
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/*/checkout",
          "/*/checkout/*",
          "/*/cart",
          "/*/account",
          "/*/account/*",
          "/*/order/*",
          // #859 — private artisan product review links (unpublished, noindex).
          "/*/products/preview/*",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  }
}
