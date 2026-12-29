import fs from "node:fs"
import path from "node:path"

// Tag what authenticate() returns, so a rule built in code shows who it admits.
jest.mock("@medusajs/framework/http", () => {
  const real = jest.requireActual("@medusajs/framework/http")
  return {
    ...real,
    authenticate: (actor: string, ...rest: any[]) => Object.assign(real.authenticate(actor, ...rest), { actor }),
  }
})

import { partnerAdminParityRoutes } from "../partners/admin-parity-middlewares"

/**
 * Every partner route that reads the signed-in partner must have a
 * middlewares.ts matcher running authenticate("partner"). Without one,
 * req.auth_context is undefined, the route answers 401, and the partner apps
 * treat that 401 as "signed out" and log the partner out.
 *
 * Shipped twice: #2618 (shipment label + pickup) and the shipment-carriers
 * list from #2694 (signed a partner out while opening "Create shipment").
 *
 * The check reads middlewares.ts as text: it is a guard, not a router. The
 * rules middlewares.ts spreads in from admin-parity-middlewares.ts are built in
 * code, so those are called and inspected instead.
 */

const API = path.join(__dirname, "..")
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const

/** Routes that read auth claims on purpose WITHOUT a partner session. */
const NO_SESSION_ROUTES = new Set([
  "POST /partners/auth/refresh", // exchanges a refresh token; there is no session yet
  "POST /partners/designer-invites/:token/accept", // the invite token is the credential
])

type Entry = { re: RegExp; methods: string[] | null; partnerAuth: boolean }

const globToRegExp = (glob: string) =>
  new RegExp(
    "^" +
      glob
        .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
        .replace(/\*/g, ".*")
        .replace(/:[A-Za-z_]+/g, "[^/]+") +
      "/?$"
  )

const parityEntries = (): Entry[] =>
  partnerAdminParityRoutes(() => () => undefined).map((r) => ({
    re: globToRegExp(r.matcher),
    methods: [r.method],
    partnerAuth: r.middlewares.some((m: any) => m?.actor === "partner"),
  }))

function middlewareEntries(): Entry[] {
  const src = fs.readFileSync(path.join(API, "middlewares.ts"), "utf8")
  const out: Entry[] = []
  const re = /matcher:\s*("[^"]+"|'[^']+'|\/(?:\\\/|[^/\n])+\/[a-z]*)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) {
    const rest = src.slice(m.index + m[0].length)
    const next = rest.search(/matcher:/)
    const body = next >= 0 ? rest.slice(0, next) : rest
    const raw = m[1]
    let rx: RegExp
    if (raw.startsWith("/")) {
      const mm = raw.match(/^\/(.*)\/([a-z]*)$/)!
      rx = new RegExp(mm[1], mm[2])
    } else {
      rx = globToRegExp(raw.slice(1, -1))
    }
    const methodM = body.match(/method:\s*(\[[^\]]*\]|"[A-Z]+"|'[A-Z]+')/)
    out.push({
      re: rx,
      methods: methodM ? Array.from(methodM[1].matchAll(/[A-Z]+/g)).map((x) => x[0]) : null,
      partnerAuth: /authenticate\(\s*["']partner["']/.test(body),
    })
  }
  return out
}

function partnerRoutes(): Array<{ method: string; url: string }> {
  const walk = (d: string): string[] =>
    fs.readdirSync(d, { withFileTypes: true }).flatMap((x) =>
      x.isDirectory() ? walk(path.join(d, x.name)) : x.name === "route.ts" ? [path.join(d, x.name)] : []
    )
  const out: Array<{ method: string; url: string }> = []
  for (const file of walk(path.join(API, "partners"))) {
    const src = fs.readFileSync(file, "utf8")
    if (!/auth_context|getPartnerFromAuthContext/.test(src)) continue
    const rel = path.relative(API, path.dirname(file)).split(path.sep).join("/")
    const url = "/" + rel.replace(/\[([^\]]+)\]/g, ":$1")
    for (const method of METHODS) {
      if (new RegExp(`export (const|async function|function) ${method}\\b`).test(src)) {
        out.push({ method, url })
      }
    }
  }
  return out
}

describe("partner routes run authenticate('partner')", () => {
  it("every partner route that reads the signed-in partner has a matcher", () => {
    // Only counted while middlewares.ts really spreads them in.
    const spread = fs.readFileSync(path.join(API, "middlewares.ts"), "utf8").includes("...partnerAdminParityRoutes(")
    const entries = [...middlewareEntries(), ...(spread ? parityEntries() : [])]
    const routes = partnerRoutes()
    expect(routes.length).toBeGreaterThan(50) // the walk found the tree

    const missing = routes
      .filter(({ method, url }) => !NO_SESSION_ROUTES.has(`${method} ${url}`))
      .filter(({ method, url }) => {
        const concrete = url.replace(/:[A-Za-z_]+/g, "x1")
        return !entries.some(
          (e) => e.partnerAuth && (!e.methods || e.methods.includes(method)) && e.re.test(concrete)
        )
      })
      .map(({ method, url }) => `${method} ${url}`)

    expect(missing).toEqual([])
  })
})
