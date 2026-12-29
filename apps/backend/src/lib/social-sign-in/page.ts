import type { MedusaResponse } from "@medusajs/framework/http"

/** A plain page for the two times a person sees this server itself. Fixed words only, never request text. */
export function sendPlainPage(res: MedusaResponse, status: number, title: string, lines: string[]) {
  res.setHeader("Content-Type", "text/html; charset=utf-8")
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("Referrer-Policy", "no-referrer")
  res.setHeader("X-Robots-Tag", "noindex")
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
  res.status(status).send(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>` +
      `<style>body{font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.25rem;color:#18181b;background:#fff}h1{font-size:1.25rem}</style></head>` +
      `<body><h1>${title}</h1>${lines.map((l) => `<p>${l}</p>`).join("")}</body></html>`
  )
}
