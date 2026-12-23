/**
 * Every proxy tool must wrap a route that actually EXISTS (#1907).
 *
 * `update_product_option` shipped in #1896 pointing at
 * `POST /admin/products/:id/options/:option_id`. No such route exists — not in
 * this repo, not in core. Core only ever exposed the values through
 * `/admin/products/:id/options/batch`.
 *
 * Every registry test stayed green the whole time, because every one of them
 * asked about the registry's own internal consistency: is the tool present, is
 * it `write`, does its schema agree with its forward list, is it in a slice,
 * does its prose carry the right warning. Not one asked the only question that
 * mattered — is anything listening on the other end. So the tool advertised
 * itself, passed review, deployed, and 404'd on the first real call, weeks
 * later, against a live inventory order.
 *
 * A check that never ran reads as a pass. This is the check.
 *
 * The path → route-file resolver lives in `lib/mcp-core/__tests__/route-files`
 * and is shared with the partner surface's guard, so the two cannot disagree
 * about what a route is. `previewPath` is checked as well as `path`.
 */
import fs from "fs"
import path from "path"
import {
  CORE_API,
  ROUTE_ROOTS as ROOTS,
  exportsMethod,
  findPhantomTools,
  resolveRouteFiles,
} from "../../../../../lib/mcp-core/__tests__/route-files"
import { ADMIN_MCP_TOOLS } from "../registry"

describe("every admin MCP tool wraps a route that exists (#1907)", () => {
  // Native tools run in-process and wrap no route at all.
  const proxyTools = ADMIN_MCP_TOOLS.filter((t) => !t.native && t.path)

  it("has proxy tools to check (a vacuous pass is not a pass)", () => {
    expect(proxyTools.length).toBeGreaterThan(150)
  })

  it("actually found both route trees", () => {
    // If a root resolves to nothing, every path under it reports as missing
    // and the suite becomes noise. Fail on the root, not on 50 tools.
    for (const root of ROOTS) {
      expect(`${root}:${fs.existsSync(root)}`).toBe(`${root}:true`)
    }
    expect(fs.existsSync(path.join(CORE_API, "admin/products/route.js"))).toBe(true)
  })

  it("resolves every tool's path to a real route file exporting its method", () => {
    const broken = findPhantomTools(proxyTools)

    // Named, not counted: a failure here should say which tool is a phantom.
    expect(broken).toEqual([])
  })

  it("still catches a phantom when one is introduced", () => {
    // The guard is only worth having if it fails on the thing it exists for.
    // This is #1896's exact broken path.
    const files = ROOTS.flatMap((r) =>
      resolveRouteFiles(r, "/admin/products/:id/options/:option_id")
    )
    expect(files).toEqual([])
  })

  /**
   * The re-export branch, pinned in BOTH directions. Without the first
   * assertion somebody deletes `reExportsMethod` as dead weight and every
   * handler-sharing route reads as a phantom; without the second, the regex
   * could be loosened into one that matches any re-export of any name and the
   * guard stops guarding.
   */
  it("counts a re-exported handler as a real export, but only for its own method", () => {
    const preview = path.join(
      path.resolve(__dirname, "../../../../"),
      "admin/designs/draft-order/preview/route.ts"
    )
    expect(fs.existsSync(preview)).toBe(true)

    // It declares nothing and re-exports POST from the customer-scoped route.
    expect(fs.readFileSync(preview, "utf8")).toMatch(/export\s*\{\s*POST\s*\}\s*from/)
    expect(exportsMethod(preview, "POST")).toBe(true)

    // And a method it does NOT re-export is still absent.
    expect(exportsMethod(preview, "DELETE")).toBe(false)
  })

  it("does not mistake a differently-named path param for a missing route", () => {
    // The registry says `:product_id`; core's directory is `[id]`.
    const def = ADMIN_MCP_TOOLS.find((t) => t.name === "create_product_variant")!
    expect(def.path).toBe("/admin/products/:product_id/variants")
    const files = ROOTS.flatMap((r) => resolveRouteFiles(r, def.path!))
    expect(files.length).toBeGreaterThan(0)
  })

  it("does not fail a path whose method lives in the OTHER root", () => {
    // `/admin/stores` is POST here and GET in core. Searching only the first
    // root that has the file would report list_stores as broken.
    const def = ADMIN_MCP_TOOLS.find((t) => t.name === "list_stores")
    if (!def?.path || def.native) return
    const files = ROOTS.flatMap((r) => resolveRouteFiles(r, def.path!))
    expect(files.some((f) => exportsMethod(f, "GET"))).toBe(true)
  })

  it("points update_product_option at the batch route that actually exists", () => {
    const def = ADMIN_MCP_TOOLS.find((t) => t.name === "update_product_option")!
    expect(def.path).toBe("/admin/products/:id/options/batch")
    // Additive now, not a whole-list rewrite: the destructive `values` shape
    // belonged to the route that was never there.
    expect(def.bodyParams).toEqual(["update"])
    expect(def.description).toMatch(/ADDITIVE/)
  })
})
