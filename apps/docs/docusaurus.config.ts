import { themes as prismThemes } from "prism-react-renderer"
import type { Config } from "@docusaurus/types"
import type * as Preset from "@docusaurus/preset-classic"

const config: Config = {
  title: "JYT Commerce Docs",
  tagline: "Documentation for the JYT textile commerce platform",
  favicon: "img/favicon.ico",

  url: "https://docs.jaalyantra.com",
  baseUrl: "/",

  organizationName: "jaalyantra",
  projectName: "jyt-commerce-api",

  onBrokenLinks: "warn",
  onBrokenMarkdownLinks: "warn",

  i18n: {
    defaultLocale: "en",
    locales: ["en"],
  },

  markdown: {
    format: "md",
  },

  // Mermaid diagrams: see src/client/mermaid.js.
  scripts: [
    {
      src: "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js",
      defer: true,
    },
  ],
  clientModules: ["./src/client/mermaid.js"],

  plugins: [
    "./src/plugins/tailwind-config.js",
    // Second docs instance: publish a CURATED set of notes/ at /notes.
    // ALLOWLIST (default-deny): only the grounded module behaviour analyses are
    // public — internal handoffs / daemon runbooks / infra & root-cause notes
    // stay private. Add a filename here to publish another analysis/reference doc.
  ],

  presets: [
    [
      "classic",
      {
        docs: {
          sidebarPath: "./sidebars.ts",
          routeBasePath: "docs",
          showLastUpdateTime: true,
          /**
           * #2722 — PUBLIC ALLOWLIST. This site is public, and until 2026-12-01
           * it published everything under docs/: implementation notes,
           * platform references and prod debugging with real ids. Only
           * user-facing guides that were checked are built now. Everything
           * else stays in the repo as plain markdown for the team.
           *
           * 🔴 New pages are NOT public by default: add a path here only after
           * checking it has no ids, emails, keys or internal notes.
           */
          include: [
            "intro.md",
            "guides/intro.md",
            "guides/partner-portal/**/*.md",
            "guides/inventory/**/*.md",
            "guides/inbound-emails/usage.md",
            "guides/media/design-to-product.md",
            "guides/ai/virtual-try-on.md",
            "guides/ad-planning/**/*.md",
          ],
        },
        blog: false,
        theme: {
          customCss: "./src/css/custom.css",
        },
      } satisfies Preset.Options,
    ],
  ],

  themeConfig: {
    colorMode: {
      respectPrefersColorScheme: true,
    },
    navbar: {
      title: "JYT Commerce",
      logo: {
        alt: "JYT Logo",
        src: "img/logo.svg",
      },
      items: [
        {
          type: "docSidebar",
          sidebarId: "guidesSidebar",
          position: "left",
          label: "Guides",
        },
      ],
    },
    footer: {
      style: "dark",
      links: [
        {
          title: "Docs",
          items: [
            { label: "Guides", to: "/docs/guides/intro" },
          ],
        },
      ],
      copyright: `Copyright ${new Date().getFullYear()} JYT / Jaal Yantra Textiles.`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
      additionalLanguages: ["bash", "json", "typescript"],
    },
  } satisfies Preset.ThemeConfig,
}

export default config
