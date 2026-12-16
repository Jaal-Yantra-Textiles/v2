// Reads `vercel billing usage --json` (file in argv[2]) and prints an alert
// when a Vercel Hobby meter is at 70% or on pace to run out (jyt#2636).
// Prints nothing when all is well. Going over ANY Hobby meter pauses every
// Vercel project for 30 days (4 partner domains + stores.cicilabel.com).
//
// Limits: https://vercel.com/docs/plans/hobby (read 2026-12-16). The window
// is treated as the last 30 days, which is the cautious reading.
import { readFileSync } from "node:fs"

const LIMITS = {
  edgeRequest: [1_000_000, "CDN requests"],
  fastDataTransfer: [100, "Fast Data Transfer (GB)"],
  fastOriginTransfer: [10, "Fast Origin Transfer (GB)"],
  functionInvocation: [1_000_000, "Function invocations"],
  fluidCpuDuration: [4, "Active CPU (hours)"],
  fluidDuration: [360, "Provisioned memory (GB-hours)"],
  edgeConfigRead: [50_000, "Global Config reads"],
  edgeConfigWrite: [250, "Global Config writes"],
  imageOptimizationTransformation: [5_000, "Image transformations"],
  imageOptimizationCacheRead: [300_000, "Image cache reads"],
  imageOptimizationCacheWrite: [100_000, "Image cache writes"],
  webAnalyticsEvent: [50_000, "Web Analytics events"],
}
const WARN = 0.7

const usage = JSON.parse(readFileSync(process.argv[2], "utf8"))
const days = Number(process.argv[3])
const fmt = (n) => (n >= 100 ? Math.round(n).toLocaleString("en-US") : n.toFixed(2))

const rows = []
for (const s of usage.services || []) {
  const lim = LIMITS[s.product]
  if (!lim) continue
  const [limit, label] = lim
  const used = Number(s.quantity) || 0
  const pct = used / limit
  const pace = days > 0 ? (used / days) * 30 / limit : 0
  rows.push({ label, used, limit, pct, pace })
}
rows.sort((a, b) => Math.max(b.pct, b.pace) - Math.max(a.pct, a.pace))

const bad = rows.filter((r) => r.pct >= WARN || r.pace >= 1)
if (bad.length) {
  const lines = bad.map(
    (r) =>
      `${r.label}: ${fmt(r.used)} of ${fmt(r.limit)} (${Math.round(r.pct * 100)}%), ` +
      `pace ${Math.round(r.pace * 100)}% of the limit over 30 days`
  )
  console.log(
    `Vercel Hobby, last ${days} day(s): ${bad.length} meter(s) need attention.\n` +
      lines.join("\n") +
      "\nOver ANY meter pauses all Vercel projects for 30 days (4 partner domains + stores.cicilabel.com)."
  )
}
