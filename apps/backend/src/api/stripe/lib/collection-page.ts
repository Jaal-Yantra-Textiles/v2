import type { MedusaResponse } from "@medusajs/framework/http"

import { escapeHtml, formatAmount } from "./payment-page"

// Allow Stripe.js + our inline bootstrap; keep everything else self-only.
// The same as the cart and balance pages: if one drifts it silently stops
// loading Stripe. No `form-action`: PayU redirects between its own hosts.
const PAY_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://js.stripe.com",
  "style-src 'self' 'unsafe-inline'",
  "frame-src https://js.stripe.com https://hooks.stripe.com",
  "connect-src 'self' https://api.stripe.com",
  "img-src 'self' data:",
].join("; ")

export const sendPayHtml = (res: MedusaResponse, status: number, html: string) => {
  res.status(status)
  res.setHeader("Content-Type", "text/html; charset=utf-8")
  res.setHeader("Content-Security-Policy", PAY_CSP)
  res.setHeader("Cache-Control", "no-store")
  res.send(html)
}

/** Only PayU's own hosts are ever posted to. */
export const isPayuUrl = (url: string): boolean => {
  try {
    const u = new URL(url)
    return u.protocol === "https:" && /(^|\.)payu\.in$/.test(u.hostname)
  } catch {
    return false
  }
}

/** A page that sends the buyer straight on to PayU, with a button for when scripts are off. */
export const payuRedirectHtml = (action: string, fields: Record<string, string>): string => {
  const inputs = Object.entries(fields)
    .map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}" />`)
    .join("")
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>PayU</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; text-align: center;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; padding: 24px; }
  button { padding: 12px 20px; border: 0; border-radius: 8px; background: #1c1c1c; color: #fff; font-size: 15px; font-weight: 600; }
</style>
</head>
<body>
<form id="payu" method="post" action="${escapeHtml(action)}">${inputs}
  <p>Taking you to PayU to pay ${escapeHtml(formatAmount(fields.amount, "inr"))}</p>
  <button type="submit">Continue to PayU</button>
</form>
<script>document.getElementById("payu").submit()</script>
</body>
</html>`
}
