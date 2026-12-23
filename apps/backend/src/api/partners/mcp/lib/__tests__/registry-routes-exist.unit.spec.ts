/**
 * Every partner MCP tool must wrap a route that actually EXISTS.
 *
 * `list_products` and `get_product` pointed at `GET /partners/products` and
 * `GET /partners/products/:id`. Neither route existed: `products/route.ts`
 * exported only POST, and there was no `products/[id]/route.ts`. The list
 * request fell through to `partners/[id]/route.ts` with id = "products", which
 * answered 404 "Partner not found" — to every partner whose assistant searched
 * their own catalogue.
 *
 * The admin surface learned this in #1907 and has had a guard since. The
 * partner surface had none, so the same class of bug sat here unnoticed. This
 * is that guard, on the shared resolver (`lib/mcp-core/__tests__/route-files`),
 * covering `previewPath` as well as `path`.
 */
import fs from "fs"
import path from "path"
import {
  ROUTE_ROOTS,
  SRC_API,
  exportsMethod,
  findPhantomTools,
  missingRoute,
  resolveRouteFiles,
} from "../../../../../lib/mcp-core/__tests__/route-files"
import { PARTNER_MCP_TOOLS } from "../registry"

describe("every partner MCP tool wraps a route that exists", () => {
  const proxyTools = PARTNER_MCP_TOOLS.filter((t) => !t.native && t.path)

  it("has proxy tools to check (a vacuous pass is not a pass)", () => {
    expect(proxyTools.length).toBeGreaterThan(100)
    expect(proxyTools.some((t) => t.previewPath)).toBe(true)
  })

  it("actually found the route trees", () => {
    for (const root of ROUTE_ROOTS) {
      expect(`${root}:${fs.existsSync(root)}`).toBe(`${root}:true`)
    }
    expect(fs.existsSync(path.join(SRC_API, "partners/stores/route.ts"))).toBe(true)
  })

  it("only wraps /partners/* routes", () => {
    // The loopback carries a PARTNER token; any other prefix cannot be reached.
    const strays = proxyTools
      .flatMap((t) => [t.path, t.previewPath])
      .filter((p): p is string => !!p && !p.startsWith("/partners/"))
    expect(strays).toEqual([])
  })

  it("resolves every tool's path and previewPath to a route file exporting its method", () => {
    // Named, not counted: a failure here says which tool is a phantom.
    expect(findPhantomTools(proxyTools)).toEqual([])
  })

  it("list_products / get_product have routes of their own", () => {
    const list = PARTNER_MCP_TOOLS.find((t) => t.name === "list_products")!
    const get = PARTNER_MCP_TOOLS.find((t) => t.name === "get_product")!
    expect(list.path).toBe("/partners/products")
    expect(get.path).toBe("/partners/products/:id")

    expect(
      exportsMethod(path.join(SRC_API, "partners/products/route.ts"), "GET")
    ).toBe(true)
    expect(
      exportsMethod(path.join(SRC_API, "partners/products/[id]/route.ts"), "GET")
    ).toBe(true)
  })

  it("still catches a phantom when one is introduced", () => {
    expect(
      findPhantomTools([
        { name: "ghost", method: "GET", path: "/partners/no-such-thing" },
      ])
    ).toEqual(["ghost: NO ROUTE FILE for GET /partners/no-such-thing"])

    // The path exists but not for this verb: `/partners/uploads` is POST-only.
    expect(missingRoute("POST", "/partners/uploads")).toBeNull()
    expect(missingRoute("GET", "/partners/uploads")).toMatch(/exports no GET/)

    // A dead previewPath is reported even when the write route is fine.
    expect(
      findPhantomTools([
        {
          name: "ghost_preview",
          method: "POST",
          path: "/partners/uploads",
          previewPath: "/partners/no-such-thing/:id",
        },
      ])
    ).toEqual([
      "ghost_preview (previewPath): NO ROUTE FILE for GET /partners/no-such-thing/:id",
    ])
  })

  it("does not let a literal segment hide behind a [param] directory", () => {
    // This is the original bug's exact shape. Express WOULD serve
    // `/partners/no-such-thing` from `partners/[id]/route.ts`; the guard must
    // not count that as the tool having a route.
    expect(
      fs.existsSync(path.join(SRC_API, "partners/[id]/route.ts"))
    ).toBe(true)
    expect(resolveRouteFiles(SRC_API, "/partners/no-such-thing")).toEqual([])
    // …while a real `:param` segment does match it.
    expect(resolveRouteFiles(SRC_API, "/partners/:id").length).toBeGreaterThan(0)
  })
})
