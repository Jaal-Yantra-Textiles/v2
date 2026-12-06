import fs from "fs"
import path from "path"

/**
 * #2494: a spec's `jest.setTimeout()` also caps the shared runner's beforeAll,
 * which boots a full Medusa app. jest-shared.config.js sets a 90s floor for that
 * boot; 144 specs said 60s, and on CI the boot crossed 60s often enough to fail
 * ~60 suites per main push ("Exceeded timeout of 60000 ms for a hook"), each
 * failing every test in it. This guard keeps any http spec from undercutting it.
 */
const FLOOR_MS = 90_000
const ROOT = path.resolve(__dirname, "../../integration-tests")

function specFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return specFiles(p)
    return e.name.endsWith(".spec.ts") ? [p] : []
  })
}

function toMs(expr: string): number | null {
  const clean = expr.replace(/_/g, "").trim()
  if (!/^[\d\s*]+$/.test(clean)) return null
  return clean.split("*").reduce((acc, n) => acc * Number(n.trim()), 1)
}

describe("integration spec timeouts", () => {
  it("never set jest.setTimeout below the shared boot floor", () => {
    const offenders: string[] = []
    for (const file of specFiles(ROOT)) {
      const src = fs.readFileSync(file, "utf8")
      for (const m of src.matchAll(/jest\.setTimeout\(([^)]*)\)/g)) {
        const ms = toMs(m[1])
        if (ms !== null && ms < FLOOR_MS) {
          offenders.push(`${path.relative(ROOT, file)}: ${m[0]}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it("reads the timeout expressions specs actually use", () => {
    expect(toMs("60 * 1000")).toBe(60_000)
    expect(toMs("180_000")).toBe(180_000)
    expect(toMs("90000")).toBe(90_000)
    expect(toMs("SOME_CONST")).toBeNull()
  })
})
