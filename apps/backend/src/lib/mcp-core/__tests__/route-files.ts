/**
 * "Is anything listening on the other end?" for an MCP registry.
 *
 * One resolver shared by the admin guard (`admin/mcp/lib/__tests__/
 * registry-routes-exist.unit.spec.ts`, #1907) and the partner guard
 * (`partners/mcp/lib/__tests__/registry-routes-exist.unit.spec.ts`). Two copies
 * of this would be one edit away from two surfaces disagreeing about what a
 * route is.
 *
 * ── How the match works ───────────────────────────────────────────────────
 *
 * Routes are files: `/admin/orders/:id` lives at `admin/orders/[id]/route.ts`.
 * Two things stop that from being a plain string comparison:
 *
 *  - Parameter NAMES need not agree. The registry says `:product_id` where
 *    core's directory is `[id]`. That is not a defect — the dispatcher
 *    substitutes positionally — so a `:param` segment matches ANY `[...]`
 *    directory at that depth.
 *  - A path can exist in BOTH trees with different verbs. `/admin/stores` is
 *    POST in this repo and GET in core. So a root that has the file but not
 *    the method is not a failure; the search continues into the next root.
 *
 * ── What it deliberately does NOT accept ──────────────────────────────────
 *
 * A LITERAL segment never matches a `[param]` directory. Express would route
 * `GET /partners/products` to `partners/[id]/route.ts` with id = "products",
 * and that is precisely the bug this exists for: the partner `list_products`
 * tool pointed at a path with no route of its own, landed on the partner
 * lookup, and answered "Partner not found" to every partner.
 */
import fs from "fs"
import path from "path"

/** This repo's routes: `apps/backend/src/api`. */
export const SRC_API = path.resolve(__dirname, "../../../api")

/**
 * Core's compiled routes.
 *
 * Resolved through Node, not by counting `..` segments: this is a pnpm
 * workspace, so `@medusajs/medusa` is hoisted to the REPO root rather than
 * sitting under `apps/backend`, and a hand-counted relative path silently
 * resolves to nothing — which would make the guard pass every core route by
 * finding no file to disagree with.
 */
export const CORE_API = path.join(
  path.dirname(require.resolve("@medusajs/medusa/package.json")),
  "dist/api"
)

/** Repo routes take precedence, then core's compiled ones. */
export const ROUTE_ROOTS = [SRC_API, CORE_API]

/** Directories a `:param` segment is allowed to match. */
const dynamicDirs = (dir: string): string[] => {
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter(
      (e) => e.startsWith("[") && fs.statSync(path.join(dir, e)).isDirectory()
    )
    .map((e) => path.join(dir, e))
}

/** Every route file a path could resolve to under one root. */
export const resolveRouteFiles = (root: string, routePath: string): string[] => {
  let cursor = [root]
  for (const seg of routePath.replace(/^\//, "").split("/")) {
    const next: string[] = []
    for (const dir of cursor) {
      if (seg.startsWith(":")) next.push(...dynamicDirs(dir))
      else if (fs.existsSync(path.join(dir, seg))) next.push(path.join(dir, seg))
    }
    if (!next.length) return []
    cursor = next
  }
  return cursor
    .flatMap((d) => ["route.ts", "route.js"].map((f) => path.join(d, f)))
    .filter((f) => fs.existsSync(f))
}

/**
 * `export { POST } from "../elsewhere/route"` is a REAL export at runtime —
 * Medusa loads the module and reads its exports, and does not care where the
 * binding came from. A regex that only knows declarations reads a route that
 * re-exports its handler as a phantom.
 *
 * Found by `/admin/designs/draft-order/preview`, which deliberately re-exports
 * the customer-scoped preview so the two cannot drift. Sharing a handler is the
 * behaviour we WANT; a checker that punishes it pushes people to copy-paste.
 *
 * Deliberately shallow — it proves the name is exported here, not that the
 * target file defines it. A path that resolves to nothing is reported
 * separately, and a re-export from a non-existent module fails the build long
 * before this suite runs.
 */
const reExportsMethod = (src: string, method: string): boolean =>
  new RegExp(`export\\s*\\{[^}]*\\b${method}\\b[^}]*\\}\\s*from\\s*["']`).test(src)

export const exportsMethod = (file: string, method: string): boolean => {
  const src = fs.readFileSync(file, "utf8")
  return (
    new RegExp(
      `(export\\s+const\\s+${method}\\b|export\\s+async\\s+function\\s+${method}\\b|export\\s+function\\s+${method}\\b|exports\\.${method}\\s*=)`
    ).test(src) || reExportsMethod(src, method)
  )
}

type RoutedTool = {
  name: string
  method?: string
  path?: string
  previewPath?: string
  native?: string
}

/** Why `method path` has no handler, or null when one exists. */
export const missingRoute = (
  method: string,
  routePath: string,
  roots: string[] = ROUTE_ROOTS
): string | null => {
  const files = roots.flatMap((r) => resolveRouteFiles(r, routePath))
  if (!files.length) return `NO ROUTE FILE for ${method} ${routePath}`
  if (!files.some((f) => exportsMethod(f, method))) {
    return `${routePath} exists but exports no ${method} (${files
      .map((f) => path.relative(process.cwd(), f))
      .join(", ")})`
  }
  return null
}

/**
 * Every tool whose `path` — or `previewPath` — has no handler.
 *
 * `previewPath` is always fetched with GET (the dispatcher reads the current
 * object before a write) and its failure is SWALLOWED: a preview pointing at
 * nothing shows the model an empty "current" object and no error at all. So it
 * is checked here, where it can be loud.
 */
export const findPhantomTools = (
  tools: RoutedTool[],
  roots: string[] = ROUTE_ROOTS
): string[] => {
  const broken: string[] = []
  for (const def of tools) {
    // Native tools run in-process and wrap no route at all.
    if (def.native || !def.path) continue

    const problem = missingRoute(def.method ?? "GET", def.path, roots)
    if (problem) broken.push(`${def.name}: ${problem}`)

    if (def.previewPath) {
      const previewProblem = missingRoute("GET", def.previewPath, roots)
      if (previewProblem) broken.push(`${def.name} (previewPath): ${previewProblem}`)
    }
  }
  return broken
}
