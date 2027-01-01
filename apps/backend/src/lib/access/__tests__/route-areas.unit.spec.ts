/**
 * Every admin route has an area. A NEW route file with no place in
 * `route-areas.ts` fails here, so nothing reaches production unmapped
 * (and if it somehow did, only Full access could call it).
 */
import fs from "fs"
import path from "path"

import { MIXED, adminRelativePath, knownMixedSubfolder, lockFor, placeAdminRoute, routeShape } from "../route-areas"
import { ADMIN_MCP_TOOLS } from "../../../api/admin/mcp/lib/registry"
import { mcpToolTier } from "../../mcp-core/tiers"

const walk = (dir: string, file: string, out: string[] = []): string[] => {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, file, out)
    else if (entry.name === file) out.push(full)
  }
  return out
}

const OURS = path.resolve(__dirname, "../../../api/admin")
const CORE = path.join(path.dirname(require.resolve("@medusajs/medusa/package.json")), "dist/api/admin")

/** `partners/[id]/credits/route.ts` → `partners/01fake0000000000/credits` */
const toRel = (root: string, file: string): string =>
  path
    .relative(root, path.dirname(file))
    .split(path.sep)
    .map((seg) => (seg.startsWith("[") ? "01fake0000000000" : seg))
    .join("/")
    .toLowerCase()

const ourFiles = walk(OURS, "route.ts")
const coreFiles = walk(CORE, "route.js")

describe("route → area table", () => {
  it("finds the route files it is meant to check", () => {
    expect(ourFiles.length).toBeGreaterThan(800)
    expect(coreFiles.length).toBeGreaterThan(200)
  })

  it("places every one of OUR admin route files, for reads and for writes", () => {
    const unmapped = ourFiles
      .map((f) => toRel(OURS, f))
      .filter((rel) => ["GET", "POST", "DELETE"].some((m) => placeAdminRoute(m, rel).kind === "unmapped"))
    expect(unmapped).toEqual([])
  })

  it("places every Medusa admin route file", () => {
    const unmapped = coreFiles
      .map((f) => toRel(CORE, f))
      .filter((rel) => ["GET", "POST", "DELETE"].some((m) => placeAdminRoute(m, rel).kind === "unmapped"))
    expect(unmapped).toEqual([])
  })

  it("has every sub-folder of a mixed folder placed by hand (no silent catch-all for our routes)", () => {
    const missing: string[] = []
    for (const f of ourFiles) {
      const segs = path.relative(OURS, path.dirname(f)).split(path.sep)
      const [top, second, third] = segs
      if (!MIXED[top] || !second?.startsWith("[") || !third) continue
      if (!knownMixedSubfolder(top, third)) missing.push(`${top}/${second}/${third}`)
    }
    expect([...new Set(missing)]).toEqual([])
  })

  it("gives an unknown folder to nobody but Full access", () => {
    expect(placeAdminRoute("GET", "a-folder-nobody-placed/x")).toEqual({ kind: "unmapped" })
    expect(placeAdminRoute("POST", "partners/01fake0000000000/a-new-subfolder")).toEqual({ kind: "unmapped" })
  })

  it("reads need view, writes need manage, and the named writes need approve", () => {
    expect(placeAdminRoute("GET", "orders/01fake0000000000")).toEqual({ kind: "area", area: "orders", level: "view" })
    expect(placeAdminRoute("POST", "orders/01fake0000000000")).toEqual({ kind: "area", area: "orders", level: "manage" })
    expect(placeAdminRoute("POST", "payments/01fake0000000000/refund")).toEqual({ kind: "area", area: "money", level: "approve" })
    expect(placeAdminRoute("POST", "purchase-bills/01fake0000000000/waive")).toEqual({ kind: "area", area: "money", level: "approve" })
    expect(placeAdminRoute("POST", "store-credits")).toEqual({ kind: "area", area: "money", level: "approve" })
    expect(placeAdminRoute("POST", "price-lists/01fake0000000000/prices/batch")).toEqual({ kind: "area", area: "products", level: "approve" })
    expect(placeAdminRoute("DELETE", "partners/01fake0000000000")).toEqual({ kind: "area", area: "partners", level: "approve" })
    expect(placeAdminRoute("POST", "invites")).toEqual({ kind: "area", area: "team", level: "approve" })
  })

  it("puts a path in the area it means, not the folder it sits in", () => {
    expect(placeAdminRoute("GET", "orders/01fake0000000000/partner-payouts")).toMatchObject({ area: "money" })
    expect(placeAdminRoute("GET", "partners/01fake0000000000/admins")).toMatchObject({ area: "team" })
    expect(placeAdminRoute("GET", "partners/01fake0000000000/storefront/pages")).toMatchObject({ area: "storefronts" })
    expect(placeAdminRoute("GET", "production-runs/01fake0000000000/profit-share/sales")).toMatchObject({ area: "money" })
    expect(placeAdminRoute("GET", "mcp/scopes")).toMatchObject({ area: "team" })
    expect(placeAdminRoute("GET", "companies/01fake0000000000/cap-tables")).toMatchObject({ area: "company" })
  })

  it("keeps own profile and the dashboard's start-up calls open", () => {
    for (const rel of ["users/me", "access/me", "feature-flags", "stores", "views/orders/configurations"]) {
      expect(placeAdminRoute("GET", rel)).toEqual({ kind: "open" })
    }
    // Reading the store is open; changing it is not.
    expect(placeAdminRoute("POST", "stores/01fake0000000000")).toMatchObject({ area: "storefronts" })
    // `users/me` is open, another user is Team.
    expect(placeAdminRoute("GET", "users/01fake0000000000")).toMatchObject({ area: "team" })
  })

  it("locks Company & investors for reads and writes, and changing roles, scopes and keys", () => {
    expect(lockFor("GET", "companies")).toBe("company")
    expect(lockFor("POST", "cap-tables/01fake0000000000")).toBe("company")
    expect(lockFor("GET", "investors")).toBe("company")
    for (const rel of ["access/roles", "access/assignments", "mcp/scopes", "mcp/oauth-tokens/01fake0000000000", "api-keys", "api-keys/01fake0000000000/revoke"]) {
      expect(lockFor("POST", rel)).toBe("roles_and_keys")
      expect(lockFor("DELETE", rel)).toBe("roles_and_keys")
    }
    // Reading them is not locked, and neither is ordinary work.
    expect(lockFor("GET", "access/roles")).toBeNull()
    expect(lockFor("GET", "api-keys")).toBeNull()
    expect(lockFor("POST", "orders/01fake0000000000/cancel")).toBeNull()
    expect(lockFor("POST", "users/01fake0000000000/suspend")).toBeNull()
  })

  it("is not fooled by letter case, doubled slashes, a trailing slash or a query string", () => {
    expect(adminRelativePath("/admin/Companies//01FAKE/?fields=id")).toBe("companies/01fake")
    expect(lockFor("GET", adminRelativePath("/ADMIN/COMPANIES/")!)).toBe("company")
    expect(adminRelativePath("/store/products")).toBeNull()
  })

  it("replaces ids in the path it records", () => {
    expect(routeShape("orders/order_01fake0000000000/cancel")).toBe("orders/:id/cancel")
    expect(routeShape("companies")).toBe("companies")
  })

  it("asks approve for every route an MCP tool marks dangerous (one ladder, not two)", () => {
    const soft = ADMIN_MCP_TOOLS.filter((t: any) => !t.native && t.path && mcpToolTier(t) === "dangerous")
      .map((t: any) => ({ name: t.name, method: String(t.method || "GET").toUpperCase(), rel: adminRelativePath(t.path.replace(/:[A-Za-z_]+/g, "01fake0000000000"))! }))
      .filter((t: any) => {
        const place = placeAdminRoute(t.method, t.rel)
        return !(place.kind === "area" && place.level === "approve")
      })
      .map((t: any) => t.name)
    expect(soft).toEqual([])
  })
})
