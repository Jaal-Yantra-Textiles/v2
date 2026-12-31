#!/usr/bin/env node
/**
 * Personal-details gate. This repository is public.
 *
 * Fails when a line ADDED by a change looks like a real Indian mobile number,
 * GSTIN or PAN. It reads the diff only, never the whole repository, so what is
 * already here does not fail it.
 *
 * Use these invented values instead (they pass our validators):
 *   phone   90000 00000 to 90000 99999, or 98765 43210
 *   GSTIN   <state code>ABCDE1234F1Z5, e.g. 29ABCDE1234F1Z5
 *   PAN     ABCDE1234F
 *
 * When a real value is needed, say why on the same line or the line above:
 *   // personal-details: allow our own GSTIN, printed on every invoice
 *
 *   node ./scripts/check-personal-details.mjs              # against origin/main
 *   node ./scripts/check-personal-details.mjs <diff range> # e.g. HEAD^1 HEAD
 *   git diff -U0 | node ./scripts/check-personal-details.mjs --stdin
 */
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"

const ALLOW = /personal-details: allow \S+/
// Generated or third-party text that cannot carry an allow comment.
const SKIP = /(^|\/)(pnpm-lock\.yaml|package-lock\.json|CHANGELOG\.md|workflow-schemas\.json)$|\.svg$/

const RULES = [
  {
    kind: "mobile number",
    find: /(?<![\w.+-])(?:(?:\+|00)?91[ -]?|0)?([6-9]\d{4}[ -]?\d{5}|[6-9]\d{2}[ -]\d{3}[ -]\d{4})(?![\w-]|\.\d)/g,
    fake: (m) => /^(90000\d{5}|9876543210)$/.test(m[1].replace(/\D/g, "")),
  },
  {
    kind: "GSTIN",
    find: /(?<![A-Za-z0-9])\d{2}([A-Z]{5}\d{4}[A-Z])[0-9A-Z]Z[0-9A-Z](?![A-Za-z0-9])/g,
    fake: (m) => m[1] === "ABCDE1234F",
  },
  {
    // The fourth letter of a PAN says who holds it, so only these ten occur.
    kind: "PAN",
    find: /(?<![A-Za-z0-9+/=_-])[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z](?![A-Za-z0-9+/=_-])/g,
    fake: (m) => m[0] === "ABCDE1234F",
  },
]

function findings(diff) {
  const out = []
  let file = null
  let line = 0
  let removedLeft = 0
  let addedLeft = 0
  let previous = ""
  let added = 0
  for (const raw of diff.split("\n")) {
    if (removedLeft <= 0 && addedLeft <= 0) {
      const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(raw)
      if (hunk) {
        removedLeft = Number(hunk[1] ?? 1)
        line = Number(hunk[2])
        addedLeft = Number(hunk[3] ?? 1)
        previous = ""
      } else if (raw.startsWith("+++ ")) {
        file = raw.slice(4).trim().replace(/^b\//, "")
      }
      continue
    }
    if (raw.startsWith("-")) {
      removedLeft--
      continue
    }
    if (raw.startsWith("\\")) continue
    const isAdded = raw.startsWith("+")
    if (!isAdded) removedLeft--
    addedLeft--
    const text = raw.slice(1)
    if (isAdded) {
      added++
      if (!SKIP.test(file) && !ALLOW.test(text) && !ALLOW.test(previous)) {
        for (const { kind, find, fake } of RULES) {
          if ([...text.matchAll(find)].some((m) => !fake(m))) out.push({ file, line, kind })
        }
      }
    }
    previous = text
    line++
  }
  return { out, added }
}

function readDiff(args) {
  if (args[0] === "--stdin") return readFileSync(0, "utf8")
  const range = args.length ? args : ["origin/main...HEAD"]
  const r = spawnSync("git", ["-c", "core.quotePath=false", "diff", "-U0", "--no-color", "--no-ext-diff", ...range], {
    encoding: "utf8",
    maxBuffer: 1024 ** 3,
  })
  if (r.status !== 0) {
    console.error(`Could not read the diff, so nothing was checked.\n${r.stderr || r.error}`)
    process.exit(2)
  }
  return r.stdout
}

const { out, added } = findings(readDiff(process.argv.slice(2)))
if (out.length) {
  // The value itself is not printed: CI logs are public too.
  for (const f of out) console.error(`✗ ${f.file}:${f.line} looks like a real ${f.kind}`)
  console.error(
    "\nThis repository is public. Use an invented value:\n" +
      "  phone  90000 00000 to 90000 99999, or 98765 43210\n" +
      "  GSTIN  29ABCDE1234F1Z5 (any state code)\n" +
      "  PAN    ABCDE1234F\n" +
      "If the real value is needed (or this is not one), add on the same line or the line above:\n" +
      "  personal-details: allow <why>"
  )
  process.exit(1)
}
console.log(`✓ no real-looking phone, GSTIN or PAN in ${added} added lines`)
