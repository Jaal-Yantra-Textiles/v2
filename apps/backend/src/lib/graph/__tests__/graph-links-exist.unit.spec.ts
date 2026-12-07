import fs from "fs"
import path from "path"

/**
 * Every link a graph node or queue builds must open a real admin page.
 *
 * Found 2026-12-07: partner nodes linked to `/inventory-orders` and website
 * nodes to `/websites/:id/pages`, neither of which exists, so clicking them
 * opened nothing. This reads the links straight from the source and checks
 * each against the admin route folders (`[id]` = any value, `@name` = a
 * drawer under its parent) plus Medusa's own built-in pages.
 */

const SRC = path.resolve(__dirname, "../../..")
const GRAPH_DIR = path.join(SRC, "lib/graph")
const ROUTES_DIR = path.join(SRC, "admin/routes")

/** Pages Medusa's dashboard ships itself (no folder under admin/routes). */
const BUILT_IN = [
  "/orders",
  "/orders/X",
  "/products",
  "/products/X",
  "/customers",
  "/customers/X",
  "/inventory",
  "/inventory/X",
  "/payments",
]

function walk(dir: string, out: string[] = []): string[] {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name)
    if (fs.statSync(full).isDirectory()) {
      if (name === "__tests__") continue
      walk(full, out)
    } else if (/\.tsx?$/.test(name)) {
      out.push(full)
    }
  }
  return out
}

function adminRoutes(): string[][] {
  const routes: string[][] = []
  const visit = (dir: string, segs: string[]) => {
    const entries = fs.readdirSync(dir)
    if (entries.includes("page.tsx")) routes.push(segs)
    for (const name of entries) {
      const full = path.join(dir, name)
      if (!fs.statSync(full).isDirectory()) continue
      visit(full, [...segs, name.startsWith("@") ? name.slice(1) : name])
    }
  }
  visit(ROUTES_DIR, [])
  for (const b of BUILT_IN) routes.push(b.split("/").filter(Boolean).map((s) => (s === "X" ? "[id]" : s)))
  return routes
}

function linksInGraphSource(): Array<{ file: string; link: string }> {
  const found: Array<{ file: string; link: string }> = []
  // Every string that looks like a page path, not just `href: "..."`: links
  // are also built in ternaries (`n === 1 ? \`/x/${id}\` : \`/x\``).
  const re = /(?:`(\/[a-z][^`\s]*)`|"(\/[a-z][^"\s]*)")/g
  for (const file of walk(GRAPH_DIR)) {
    const text = fs.readFileSync(file, "utf8")
    for (const m of text.matchAll(re)) {
      const raw = (m[1] ?? m[2] ?? "").trim()
      // API paths (actions that POST) and fixtures are not pages.
      if (!raw.startsWith("/") || raw.startsWith("/admin/")) continue
      found.push({ file: path.relative(SRC, file), link: raw.split("?")[0] })
    }
  }
  return found
}

function opensAPage(link: string, routes: string[][]): boolean {
  const segs = link
    .replace(/\$\{[^}]*\}/g, "X")
    .split("/")
    .filter(Boolean)
  return routes.some(
    (r) => r.length === segs.length && r.every((seg, i) => seg === segs[i] || seg.startsWith("["))
  )
}

describe("graph links open real admin pages", () => {
  const routes = adminRoutes()
  const links = linksInGraphSource()

  it("finds the links it is checking", () => {
    expect(links.length).toBeGreaterThan(20)
  })

  it("has no link to a page that does not exist", () => {
    const dead = links.filter((l) => !opensAPage(l.link, routes)).map((l) => `${l.file}: ${l.link}`)
    expect(dead).toEqual([])
  })
})
