/**
 * #1904 — a mutation hook must spread the caller's `options` BEFORE its own
 * `onSuccess`.
 *
 * Written the other way round, a caller who passes `onSuccess` (a toast, a
 * close) REPLACES the hook's own: the lists are never refreshed, and the
 * screen keeps its old numbers until a hard reload. The save itself succeeds,
 * so no other test notices. 289 hooks were written that way.
 */
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const HOOKS_DIR = join(__dirname, "..")

/**
 * Not fixed yet: both files have older type errors that the changed-files type
 * gate would report the moment they are touched. Shrink this list, never grow it.
 */
const KNOWN_WRONG: Record<string, number> = {
  "invites.tsx": 4,
  "price-preferences.tsx": 2,
}

/** Offsets of `...options` and `onSuccess` at the top level of each useMutation({ … }). */
export function wrongOrderHooks(source: string): number[] {
  const lines: number[] = []
  const open = /useMutation(?:<[^(]*>)?\(\{/g
  let m: RegExpExecArray | null
  while ((m = open.exec(source))) {
    let depth = 1
    let i = m.index + m[0].length
    let firstHandler = -1
    let lastSpread = -1
    for (; i < source.length && depth > 0; i++) {
      const c = source[i]
      if (c === "/" && source[i + 1] === "/") {
        i = source.indexOf("\n", i)
        if (i === -1) break
        continue
      }
      if (c === "{" || c === "(" || c === "[") depth++
      else if (c === "}" || c === ")" || c === "]") depth--
      else if (depth === 1) {
        if (firstHandler === -1 && /^onSuccess\s*:/.test(source.slice(i, i + 12))) firstHandler = i
        if (source.startsWith("...options", i)) lastSpread = i
      }
    }
    if (firstHandler !== -1 && lastSpread > firstHandler) {
      lines.push(source.slice(0, m.index).split("\n").length)
    }
  }
  return lines
}

describe("mutation hooks keep their own onSuccess (#1904)", () => {
  it("spots the wrong order, and passes the right one", () => {
    const wrong = `useMutation({ mutationFn: f, onSuccess: () => { x() }, ...options })`
    const right = `useMutation({ ...options, mutationFn: f, onSuccess: () => { x() } })`
    expect(wrongOrderHooks(wrong)).toEqual([1])
    expect(wrongOrderHooks(right)).toEqual([])
  })

  it("no hook lets a caller's onSuccess replace its own", () => {
    const files = readdirSync(HOOKS_DIR).filter((f) => /\.tsx?$/.test(f))
    expect(files.length).toBeGreaterThan(50)

    const found: Record<string, number> = {}
    for (const file of files) {
      const n = wrongOrderHooks(readFileSync(join(HOOKS_DIR, file), "utf8")).length
      if (n) found[file] = n
    }
    expect(found).toEqual(KNOWN_WRONG)
  })
})
