import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"

// Plain CommonJS scripts (CI runs them with bare node).
// eslint-disable-next-line @typescript-eslint/no-var-requires
const focused = require("../../../scripts/focused-tests")
// eslint-disable-next-line @typescript-eslint/no-var-requires
const cache = require("../../../scripts/spec-pass-cache")

const B = "apps/backend/"
const RUNNER = { nodeMajor: "22", salt: "" }
const hash = (text: string) => createHash("sha1").update(text).digest("hex")

// ── A made-up repository ────────────────────────────────────────────────────
// weave-price  ← loom-quote ← loom-quote.unit.spec   (imports, two deep)
// dye-lots     ← dye-lots.unit.spec                  (unrelated)
// catalogue-guard.unit.spec reads src/catalogue/*.json by path, imports nothing
const PRICE = `${B}src/lib/weave-price.ts`
const QUOTE = `${B}src/lib/loom-quote.ts`
const DYE = `${B}src/lib/dye-lots.ts`
const QUOTE_SPEC = `${B}src/lib/__tests__/loom-quote.unit.spec.ts`
const DYE_SPEC = `${B}src/lib/__tests__/dye-lots.unit.spec.ts`
const GUARD_SPEC = `${B}src/lib/__tests__/catalogue-guard.unit.spec.ts`
const CATALOGUE_A = `${B}src/catalogue/shawls.json`
const CATALOGUE_B = `${B}src/catalogue/stoles.json`

const BASE_FILES: Record<string, string> = {
  [PRICE]: `export const pricePerMetre = 120`,
  [QUOTE]: `import { pricePerMetre } from "./weave-price"\nexport const quote = (m: number) => m * pricePerMetre`,
  [DYE]: `export const lots = ["indigo"]`,
  [QUOTE_SPEC]: `import { quote } from "../loom-quote"\nit("quotes", () => expect(quote(2)).toBe(240))`,
  [DYE_SPEC]: `import { lots } from "../dye-lots"\nit("has lots", () => expect(lots).toHaveLength(1))`,
  [GUARD_SPEC]: `import { readdirSync } from "fs"\nit("guards", () => expect(readdirSync("src/catalogue")).toBeTruthy())`,
  [CATALOGUE_A]: `{"name":"shawls"}`,
  [CATALOGUE_B]: `{"name":"stoles"}`,
  [`${B}jest.config.js`]: `module.exports = {}`,
  [`${B}package.json`]: `{"name":"backend"}`,
  "pnpm-lock.yaml": `lock-1`,
  ".github/workflows/test-and-release.yml": `workflow-1`,
  "packages/loom-kit/package.json": `{"name":"@example/loom-kit"}`,
  "packages/loom-kit/src/index.ts": `export const kit = 1`,
  "apps/partner-ui/src/app.tsx": `export const App = 1`,
}

const SPECS = [QUOTE_SPEC, DYE_SPEC, GUARD_SPEC]

/** What the recorder would have written for each spec of this repository. */
const GUARD_LINES = [
  { k: "s", p: "" },
  { k: "d", p: `${B}src/catalogue` },
  { k: "f", p: CATALOGUE_A },
  { k: "f", p: CATALOGUE_B },
  { k: "f", p: `${B}src/catalogue/retired.json` }, // looked for, not there
]
const LINES: Record<string, Array<{ k: string; p: string }>> = {
  [QUOTE_SPEC]: [{ k: "s", p: "" }],
  [DYE_SPEC]: [{ k: "s", p: "" }],
  [GUARD_SPEC]: GUARD_LINES,
}

const world = (changes: Record<string, string | null> = {}) => {
  const files: Record<string, string | null> = { ...BASE_FILES, ...changes }
  const present = Object.entries(files).filter(([, text]) => text !== null) as Array<[string, string]>
  const entries = new Map(present.map(([file, text]) => [file, hash(text)]))
  const ctx = {
    has: (file: string) => entries.has(file),
    workspace: new Map([["@example/loom-kit", "packages/loom-kit/"]]),
    aliases: [{ prefix: "@/", target: `${B}src/admin/`, scope: B }],
  }
  const read = (file: string) => (files[file] == null ? null : (files[file] as string))
  return { entries, ctx, read, plan: focused.planUnits(Object.keys(files).filter((f) => f.endsWith(".unit.spec.ts")), ctx, read, entries, RUNNER) }
}

/** Run every spec once on `w` and keep its pass and its trace, as CI would. */
const passAll = (w: ReturnType<typeof world>, lines = LINES) => {
  const passes = new Set<string>()
  const traces = focused.emptyTraces()
  for (const spec of Object.keys(w.plan)) {
    const plan = w.plan[spec]
    const reads = focused.readsFromLines(lines[spec] || [{ k: "s", p: "" }])
    const opaque = plan.flags[0] || (reads.spawned ? "it starts a process" : "")
    focused.addTrace(traces, spec, { code: plan.code, own: plan.own, runner: plan.runner, reads, opaque, date: new Date().toISOString() })
    if (!opaque) passes.add(focused.tracedFingerprint(spec, plan.code, focused.readsHash(reads, w.entries)))
  }
  return { passes, traces }
}

/** Which specs must run on `w`, given what passed before. */
const decide = (w: ReturnType<typeof world>, before: ReturnType<typeof passAll>) => {
  const out: Record<string, { run: boolean; kind: string; why: string }> = {}
  for (const spec of Object.keys(w.plan)) {
    out[spec] = focused.decideUnit({
      spec,
      plan: w.plan[spec],
      traces: before.traces.specs[spec] || [],
      hasPass: (fp: string) => before.passes.has(fp),
      readsDigest: (reads: unknown) => focused.readsHash(reads, w.entries),
    })
  }
  return out
}
const running = (decisions: ReturnType<typeof decide>) => Object.keys(decisions).filter((spec) => decisions[spec].run).sort()

describe("focused tests: unit specs run by their real inputs", () => {
  const before = passAll(world())

  it("skips every spec when nothing changed", () => {
    expect(running(decide(world(), before))).toEqual([])
  })

  it("runs a spec whose import changed two files away, and only that spec", () => {
    const decisions = decide(world({ [PRICE]: `export const pricePerMetre = 130` }), before)
    expect(running(decisions)).toEqual([QUOTE_SPEC])
    expect(decisions[QUOTE_SPEC].kind).toBe("imports")
  })

  it("runs a drift guard when a file it read by path changed", () => {
    const decisions = decide(world({ [CATALOGUE_B]: `{"name":"stoles","gsm":90}` }), before)
    expect(running(decisions)).toEqual([GUARD_SPEC])
    expect(decisions[GUARD_SPEC].kind).toBe("reads")
  })

  it("runs a drift guard when a file appears in a folder it listed", () => {
    expect(running(decide(world({ [`${B}src/catalogue/dupattas.json`]: `{}` }), before))).toEqual([GUARD_SPEC])
  })

  it("runs a drift guard when a file it looked for and did not find appears", () => {
    // Not in the listed folder's direct children test above: this one is the
    // path the spec probed by name.
    const lines = { ...LINES, [GUARD_SPEC]: [{ k: "s", p: "" }, { k: "f", p: `${B}src/legacy/retired.json` }] }
    const earlier = passAll(world(), lines)
    expect(running(decide(world(), earlier))).toEqual([])
    expect(running(decide(world({ [`${B}src/legacy/retired.json`]: `{}` }), earlier))).toEqual([GUARD_SPEC])
  })

  it("runs a drift guard when a file it read is deleted", () => {
    expect(running(decide(world({ [CATALOGUE_A]: null }), before))).toEqual([GUARD_SPEC])
  })

  it("runs only the spec whose own file changed", () => {
    const decisions = decide(world({ [DYE_SPEC]: `${BASE_FILES[DYE_SPEC]}\n// one more case` }), before)
    expect(running(decisions)).toEqual([DYE_SPEC])
    expect(decisions[DYE_SPEC].kind).toBe("spec")
  })

  it.each([
    ["the lockfile", "pnpm-lock.yaml"],
    ["the jest config", `${B}jest.config.js`],
    ["the workflow", ".github/workflows/test-and-release.yml"],
    ["the backend package.json", `${B}package.json`],
    ["the selector itself", `${B}scripts/focused-tests.js`],
    ["the reads recorder", `${B}scripts/spec-reads-recorder.js`],
    ["a __mocks__ file", `${B}src/lib/__mocks__/weave-price.ts`],
    ["a test shim", `${B}test-shims/anything.cjs`],
    ["the test env file", `${B}.env.test`],
    ["a tsconfig", `${B}tsconfig.json`],
  ])("runs everything when %s changes", (_what, file) => {
    const decisions = decide(world({ [file]: "changed" }), before)
    expect(running(decisions)).toEqual([...SPECS].sort())
    expect(new Set(Object.values(decisions).map((d) => d.kind))).toEqual(new Set(["runner"]))
  })

  it("runs everything on another node major version", () => {
    const w = world()
    const plan = focused.planUnits(SPECS, w.ctx, w.read, w.entries, { nodeMajor: "24", salt: "" })
    expect(plan[DYE_SPEC].code).not.toBe(w.plan[DYE_SPEC].code)
  })

  it("skips nothing for an unrelated change, and everything stays skipped for the portal and docs", () => {
    expect(running(decide(world({ "apps/partner-ui/src/app.tsx": `export const App = 2` }), before))).toEqual([])
    expect(running(decide(world({ "apps/docs/notes/plan.md": `notes` }), before))).toEqual([])
    expect(running(decide(world({ [`${B}src/lib/unused-by-anyone.ts`]: `export const x = 1` }), before))).toEqual([])
  })

  it("always runs a spec with an import that is not a tracked file", () => {
    const broken = { [DYE_SPEC]: `import { lots } from "../dye-lots"\nimport gone from "../not-there"\nit("x", () => expect(lots).toBeTruthy())` }
    const w = world(broken)
    expect(w.plan[DYE_SPEC].flags[0]).toContain("not-there")
    const earlier = passAll(w)
    const decisions = decide(world(broken), earlier)
    expect(running(decisions)).toEqual([DYE_SPEC])
    expect(decisions[DYE_SPEC].kind).toBe("always")
  })

  it("always runs a spec that reaches a module loaded by a computed name", () => {
    const dynamic = { [DYE]: `export const lots = ["indigo"]\nexport const load = (name: string) => require(name)` }
    const earlier = passAll(world(dynamic))
    const decisions = decide(world(dynamic), earlier)
    expect(running(decisions)).toEqual([DYE_SPEC])
    expect(decisions[DYE_SPEC].why).toContain("computed name")
  })

  it("always runs a spec that can start a process, seen in the code or while it ran", () => {
    const spawning = { [DYE]: `import { execSync } from "child_process"\nexport const lots = [String(execSync)]` }
    expect(running(decide(world(spawning), passAll(world(spawning))))).toEqual([DYE_SPEC])
    const live = passAll(world(), { ...LINES, [DYE_SPEC]: [{ k: "s", p: "" }, { k: "p", p: "" }] })
    const decisions = decide(world(), live)
    expect(running(decisions)).toEqual([DYE_SPEC])
    expect(decisions[DYE_SPEC].why).toBe("it starts a process")
  })

  it("runs a spec that has no earlier recorded pass", () => {
    const decisions = decide(world(), { passes: new Set<string>(), traces: focused.emptyTraces() })
    expect(running(decisions)).toEqual([...SPECS].sort())
    expect(decisions[DYE_SPEC].kind).toBe("new")
  })

  it("runs a spec whose trace exists but whose pass does not (it failed last time)", () => {
    const failed = { passes: new Set<string>(), traces: before.traces }
    expect(running(decide(world(), failed))).toEqual([...SPECS].sort())
  })

  it("follows jest.mock targets, tsconfig paths and .js imports of .ts files", () => {
    const w = world({
      [`${B}src/admin/hooks/use-loom.ts`]: `export const useLoom = 1`,
      [`${B}src/lib/warp.ts`]: `export const warp = 1`,
      [DYE_SPEC]: `jest.mock("../weave-price")\nimport { useLoom } from "@/hooks/use-loom"\nimport { warp } from "../warp.js"\nit("x", () => expect(useLoom + warp).toBe(2))`,
    })
    const closure = focused.closureOf(DYE_SPEC, w.ctx, w.read)
    expect([...closure.files].sort()).toEqual([`${B}src/admin/hooks/use-loom.ts`, DYE_SPEC, PRICE, `${B}src/lib/warp.ts`].sort())
    expect(closure.flags).toEqual([])
  })

  it("makes a workspace package an input as a whole folder", () => {
    const uses = { [DYE]: `import { kit } from "@example/loom-kit"\nexport const lots = [String(kit)]` }
    const earlier = passAll(world(uses))
    expect(running(decide(world(uses), earlier))).toEqual([])
    expect(running(decide(world({ ...uses, "packages/loom-kit/src/index.ts": `export const kit = 2` }), earlier))).toEqual([DYE_SPEC])
  })

  it("treats node_modules and node built-ins as outside (the lockfile covers them)", () => {
    const w = world()
    expect(focused.resolveSpecifier("zod", DYE, w.ctx)).toEqual({ external: "zod" })
    expect(focused.resolveSpecifier("@medusajs/framework/utils", DYE, w.ctx)).toEqual({ external: "@medusajs/framework" })
    expect(focused.resolveSpecifier("node:fs/promises", DYE, w.ctx)).toEqual({ external: "node:fs/promises" })
  })
})

describe("focused tests: reading source", () => {
  it("finds imports, re-exports, requires, dynamic imports and jest module calls", () => {
    const { specifiers, dynamic } = focused.scanImports(
      [
        `import a from "./a"`,
        `export * from "./b"`,
        `const c = require("./c")`,
        `const d = await import("./d")`,
        `jest.mock("./e", () => ({}))`,
        `const f = jest.requireActual("./f")`,
        `// require(somethingInAComment)`,
      ].join("\n")
    )
    expect(specifiers.sort()).toEqual(["./a", "./b", "./c", "./d", "./e", "./f"])
    expect(dynamic).toBe(false)
  })

  it.each([
    ["require(name)", "const x = require(name)"],
    ["import(path)", "const x = await import(path)"],
    ["a template with a hole", "const x = require(`./locales/${lang}.json`)"],
    ["require.resolve(name)", "const x = require.resolve(name)"],
    ["createRequire", `import { createRequire } from "module"\nconst r = createRequire(__filename)`],
  ])("flags %s as a computed module name", (_what, code) => {
    expect(focused.scanImports(code).dynamic).toBe(true)
  })

  it("does not take a method called require or import for a module load", () => {
    expect(focused.scanImports(`loader.require(name); registry.import(thing)`).dynamic).toBe(false)
  })
})

describe("focused tests: recorded reads", () => {
  it("leaves out paths outside the repository, node_modules, .git and the ledger's own folder", () => {
    const reads = focused.readsFromLines([
      { k: "s", p: "" },
      { k: "f", p: "../../tmp/scratch.json" },
      { k: "f", p: "node_modules/zod/package.json" },
      { k: "f", p: `${B}node_modules/.bin/jest` },
      { k: "f", p: ".git/HEAD" },
      { k: "f", p: ".spec-pass-cache/ledger.json" },
      { k: "f", p: CATALOGUE_A },
      { k: "d", p: "" },
    ])
    expect(reads).toEqual({ files: [CATALOGUE_A], dirs: [""], trees: [], spawned: false })
  })

  it("turns a folder read file by file into 'the whole folder', deepest first", () => {
    const many = Array.from({ length: 30 }, (_, i) => `${B}src/api/admin/looms/route-${i}.ts`)
    const compact = focused.compactReads([...many, `${B}src/lib/one.ts`, `${B}src/lib/two.ts`])
    expect(compact).toEqual({ files: [`${B}src/lib/one.ts`, `${B}src/lib/two.ts`], trees: [`${B}src/api/admin/looms/`] })
  })

  it("a whole-folder read changes when any file under it changes, is added or removed", () => {
    const w = world()
    const reads = { files: [], dirs: [], trees: [`${B}src/catalogue/`] }
    const same = focused.readsHash(reads, w.entries)
    expect(focused.readsHash(reads, world().entries)).toBe(same)
    expect(focused.readsHash(reads, world({ [CATALOGUE_A]: `{"changed":true}` }).entries)).not.toBe(same)
    expect(focused.readsHash(reads, world({ [`${B}src/catalogue/deep/new.json`]: `{}` }).entries)).not.toBe(same)
    expect(focused.readsHash(reads, world({ [CATALOGUE_B]: null }).entries)).not.toBe(same)
    expect(focused.readsHash(reads, world({ [DYE]: `export const lots = []` }).entries)).toBe(same)
  })

  it("a listed folder changes only when its own names change, not a file's content", () => {
    const reads = { files: [], dirs: [`${B}src/catalogue`], trees: [] }
    const same = focused.readsHash(reads, world().entries)
    expect(focused.readsHash(reads, world({ [CATALOGUE_A]: `{"changed":true}` }).entries)).toBe(same)
    expect(focused.readsHash(reads, world({ [`${B}src/catalogue/new.json`]: `{}` }).entries)).not.toBe(same)
  })

  it("keeps the three newest traces of a spec and drops the ones past 30 days", () => {
    const now = Date.parse("2027-01-01T00:00:00Z")
    const at = (days: number) => new Date(now - days * 86400000).toISOString()
    const trace = (code: string, days: number) => ({ code, own: "o", runner: "r", reads: { files: [], dirs: [], trees: [] }, opaque: "", date: at(days) })
    const merged = focused.mergeTraces(
      { version: 1, specs: { [DYE_SPEC]: [trace("a", 1), trace("old", 31)] } },
      [{ version: 1, specs: { [DYE_SPEC]: [trace("b", 0), trace("c", 2), trace("d", 3), trace("a", 1)] } }],
      now
    )
    expect(merged.specs[DYE_SPEC].map((t: { code: string }) => t.code)).toEqual(["b", "a", "c"])
  })
})

describe("focused tests: the scenario group on a pull request", () => {
  const S = (name: string) => `${B}integration-tests/http/${name}-scenario.spec.ts`
  const PAYOUT = S("loom-payout")
  const DROPSHIP = S("stole-dropship")
  const MESSAGES = S("weaver-messages")
  const BOOT = focused.BOOT_CHECK_SPEC
  const ALL = [PAYOUT, DROPSHIP, MESSAGES, BOOT]
  const VALIDATORS = `${B}src/api/link/looms/validators.ts`
  const ROUTE = `${B}src/api/link/looms/route.ts`
  const MIDDLEWARES = `${B}src/api/middlewares.ts`
  const SETTLE = `${B}src/workflows/payment_submissions/settle-weaver.ts`
  const SHIP = `${B}src/lib/dropship-labels.ts`
  const SUBSCRIBER = `${B}src/subscribers/weaver-paid.ts`
  const HELPER = `${B}integration-tests/helpers/loom-world.ts`
  const exercised = new Map([
    [PAYOUT, new Set([SETTLE, SUBSCRIBER])],
    [DROPSHIP, new Set([SHIP, ROUTE])],
    [MESSAGES, new Set([SUBSCRIBER])],
    [BOOT, new Set<string>()],
  ])
  const IMPORTERS: Record<string, string[]> = {
    [VALIDATORS]: [ROUTE, MIDDLEWARES],
    [`${B}src/lib/payments/new-ledger.ts`]: [SETTLE],
    [`${B}src/lib/payments/deep.ts`]: [`${B}src/lib/payments/middle.ts`],
    [`${B}src/lib/payments/middle.ts`]: [SETTLE],
  }
  const select = (changed: Array<[string, string]>, extra: Record<string, unknown> = {}) =>
    focused.selectScenarios({
      changed: changed.map(([path, status]) => ({ path, status })),
      scenarioSpecs: ALL,
      exercised,
      helperImporters: (file: string) => (file === HELPER ? [DROPSHIP] : []),
      importersOf: (file: string) => IMPORTERS[file] || [],
      ...extra,
    })

  it("runs none when no money or production code changed", () => {
    const result = select([[`${B}src/lib/weave-price.ts`, "M"], ["apps/partner-ui/src/app.tsx", "M"]])
    expect(result.specs).toEqual([])
    expect(result.whole).toBeNull()
  })

  it("runs only the specs that exercised the changed file", () => {
    expect(select([[SETTLE, "M"]]).specs).toEqual([PAYOUT])
    expect(select([[SUBSCRIBER, "M"]]).specs).toEqual([PAYOUT, MESSAGES].sort())
    expect(select([[SETTLE, "M"], [SHIP, "M"]]).specs).toEqual([PAYOUT, DROPSHIP].sort())
    expect(select([[SETTLE, "D"]]).specs).toEqual([PAYOUT])
  })

  it("a changed helper selects exactly the specs that import it", () => {
    const result = select([[HELPER, "M"]])
    expect(result.specs).toEqual([DROPSHIP])
    expect(result.whole).toBeNull()
    expect(select([[`${B}integration-tests/helpers/unused-world.ts`, "A"]]).specs).toEqual([])
  })

  it.each([
    ["there is no recording at all", [[SETTLE, "M"]], { exercised: new Map() }, "no recording yet"],
    ["a new file that nothing imports", [[`${B}src/subscribers/brand-new.ts`, "A"]], {}, "new file that nothing imports"],
    ["a model changed", [[`${B}src/modules/production_runs/models/run.ts`, "M"]], {}, "data model or migration"],
    ["a migration changed", [[`${B}src/modules/production_runs/migrations/Migration20270101000000.ts`, "A"]], {}, "data model or migration"],
    ["a test-setup file changed too", [[SETTLE, "M"], [".github/workflows/test-and-release.yml", "M"]], {}, "test-setup file changed"],
    ["the selector changed too", [[SETTLE, "M"], [`${B}scripts/focused-tests.js`, "M"]], {}, "test-setup file changed"],
    ["an off switch is set", [[SETTLE, "M"]], { off: 'the PR has the "all-tests" label' }, "selection is off"],
  ])("runs the whole group when %s, and says which case", (_what, changed, extra, reason) => {
    const result = select(changed as Array<[string, string]>, extra as Record<string, unknown>)
    expect(result.specs).toEqual([...ALL].sort())
    expect(result.whole).toContain(reason)
    expect(focused.scenarioSummary(result, ALL.length)).toContain(`The whole group runs: ${result.whole}`)
  })

  it("judges a file that runs no function of its own by the files that import it", () => {
    // The validator is imported by a route one spec exercised, and by the
    // middlewares file that no spec is recorded for.
    const result = select([[VALIDATORS, "M"]])
    expect(result.specs).toEqual([DROPSHIP])
    expect(result.perSpec.get(DROPSHIP)).toContain("which imports src/api/link/looms/validators.ts")
    // Two importers away.
    expect(select([[`${B}src/lib/payments/deep.ts`, "M"]]).specs).toEqual([PAYOUT])
  })

  it("judges a new file by its importers too", () => {
    const result = select([[`${B}src/lib/payments/new-ledger.ts`, "A"]])
    expect(result.whole).toBeNull()
    expect(result.specs).toEqual([PAYOUT])
  })

  it("runs one spec as a boot check when nothing recorded ran the file or its importers", () => {
    const result = select([[`${B}src/subscribers/never-run.ts`, "M"]])
    expect(result.whole).toBeNull()
    expect(result.specs).toEqual([BOOT])
    expect(result.perSpec.get(BOOT)).toContain("boot check")
    // Without that spec in the tree there is nothing to prove the boot with.
    const none = select([[`${B}src/subscribers/never-run.ts`, "M"]], { scenarioSpecs: [PAYOUT, DROPSHIP, MESSAGES] })
    expect(none.whole).toContain("boot-check spec is missing")
  })

  it("always adds a spec that has no recording of its own", () => {
    const partial = new Map([[PAYOUT, new Set([SETTLE])], [DROPSHIP, new Set([SHIP])], [BOOT, new Set<string>()]])
    const result = select([[SETTLE, "M"]], { exercised: partial })
    expect(result.specs).toEqual([PAYOUT, MESSAGES].sort())
    expect(result.perSpec.get(MESSAGES)).toBe("has no recording yet")
  })

  it("the summary names what ran, why, and how many were skipped", () => {
    const summary = focused.scenarioSummary(select([[SETTLE, "M"]]), ALL.length)
    expect(summary).toContain("### Scenario group: 1 of 4 run")
    expect(summary).toContain("loom-payout-scenario.spec.ts")
    expect(summary).toContain("Skipped: 3 scenario spec(s)")
    expect(summary).toContain("heuristic")
  })

  it("drops the functions nearly every spec ran (the boot) and keeps the rest", () => {
    const now = Date.parse("2027-01-01T00:00:00Z")
    const date = new Date(now).toISOString()
    const BOOT = `${B}src/modules/looms/index.ts`
    const specs: Record<string, unknown> = {}
    for (let i = 0; i < 12; i += 1) {
      // Every spec runs the boot function; spec 3 alone also runs a handler in
      // the same file, and each spec runs its own route.
      specs[S(`flow-${i}`)] = { date, files: { [BOOT]: i === 3 ? ["a", "zz"] : ["a"], [`${B}src/api/flow-${i}/route.ts`]: ["b"] } }
    }
    const files = focused.exercisedFiles({ version: 1, specs }, now)
    expect([...files.get(S("flow-0"))]).toEqual([`${B}src/api/flow-0/route.ts`])
    expect([...files.get(S("flow-3"))].sort()).toEqual([`${B}src/api/flow-3/route.ts`, BOOT].sort())
  })

  it("treats nothing as boot while there are fewer than ten recordings", () => {
    const now = Date.parse("2027-01-01T00:00:00Z")
    const date = new Date(now).toISOString()
    const BOOT = `${B}src/modules/looms/index.ts`
    const specs = { [PAYOUT]: { date, files: { [BOOT]: ["a"] } }, [DROPSHIP]: { date, files: { [BOOT]: ["a"] } } }
    expect([...focused.exercisedFiles({ version: 1, specs }, now).get(PAYOUT)]).toEqual([BOOT])
  })

  it("forgets a recording after 14 days, and the newest recording of a spec wins", () => {
    const now = Date.parse("2027-01-01T00:00:00Z")
    const at = (days: number) => new Date(now - days * 86400000).toISOString()
    const merged = focused.mergeExercised(
      { version: 1, specs: { [PAYOUT]: { date: at(3), files: { old: ["a"] } }, [DROPSHIP]: { date: at(15), files: {} } } },
      [{ version: 1, specs: { [PAYOUT]: { date: at(1), files: { fresh: ["a"] } } } }],
      now
    )
    expect(Object.keys(merged.specs)).toEqual([PAYOUT])
    expect(Object.keys(merged.specs[PAYOUT].files)).toEqual(["fresh"])
  })

  it("uses the same trigger areas as the main-push path in the workflow", () => {
    const workflow = readFileSync(resolve(__dirname, "../../../../../.github/workflows/test-and-release.yml"), "utf8")
    const match = workflow.match(/SCEN_RE='([^']+)'/)
    expect(match && match[1]).toBe(focused.SCENARIO_TRIGGER_SOURCE)
    expect(focused.isScenarioTrigger(SETTLE)).toBe(true)
    expect(focused.isScenarioTrigger(`${B}src/lib/weave-price.ts`)).toBe(false)
  })
})

describe("focused tests: summaries and failing files", () => {
  it("says how many unit specs run, grouped by why, and how many are skipped", () => {
    const summary = focused.unitSummary([
      { spec: "a", run: true, kind: "imports" },
      { spec: "b", run: true, kind: "imports" },
      { spec: "c", run: true, kind: "reads" },
      { spec: "d", run: false, kind: "skip" },
    ])
    expect(summary).toContain("### Unit specs: 3 of 4 run, 1 skipped")
    expect(summary).toContain("| a file it imports changed | 2 |")
    expect(summary).toContain("| a file it reads by path changed | 1 |")
    expect(summary).toContain("all-tests")
  })

  it("says so when selection is off", () => {
    const summary = focused.unitSummary([{ spec: "a", run: true, kind: "off" }], { off: "SPEC_PASS_CACHE=off" })
    expect(summary).toContain("Selection is off for this run (SPEC_PASS_CACHE=off): everything runs.")
  })

  it("names the spec files that failed or did not load, and no others", () => {
    const failed = focused.failedSuites({
      suites: [
        { path: "/r/a.spec.ts", failed: 0, execError: false },
        { path: "/r/b.spec.ts", failed: 2, execError: false },
        { path: "/r/c.spec.ts", failed: 0, execError: true },
      ],
    })
    expect(failed).toEqual(["/r/b.spec.ts", "/r/c.spec.ts"])
    expect(focused.failedSuites(null)).toEqual([])
  })
})

// ── Against a real git working tree, through the ledger's own functions ─────
describe("focused tests: against a real git working tree", () => {
  let repo: string
  let dir: string
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" })
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(repo, file)), { recursive: true })
    writeFileSync(join(repo, file), text)
  }
  const UNITS = [QUOTE_SPEC, DYE_SPEC, GUARD_SPEC]

  /** One CI step: plan, "run" the given specs, record their passes and traces. */
  const runAndRecord = (specs: string[], n: number) => {
    const planFile = join(dir, `plan-${n}.json`)
    const readsFile = join(dir, `reads-${n}.jsonl`)
    const summaryFile = join(dir, `summary-${n}.json`)
    cache.planSpecs({ specs: UNITS, planFile, root: repo, cwd: repo, env: {} })
    const lines: string[] = []
    for (const spec of specs) {
      for (const line of LINES[spec]) lines.push(JSON.stringify({ s: join(repo, spec), k: line.k, p: line.p ? join(repo, line.p) : "" }))
    }
    writeFileSync(readsFile, `${lines.join("\n")}\n`)
    writeFileSync(summaryFile, JSON.stringify({ suites: specs.map((spec) => ({ path: join(repo, spec), failed: 0, passed: 1, retried: 0, execError: false })) }))
    cache.recordToFile({ ledgerFile: join(dir, "cache", "ledger.json"), planFile, summaryFile, root: repo, cwd: repo, env: { SPEC_READS_FILE: readsFile } })
  }

  /** The traced decision for every unit spec, as the `filter` command makes it. */
  const mustRun = () => {
    const { repoSpecs, traced, entries } = cache.planSpecs({ specs: UNITS, planFile: join(dir, "plan-now.json"), root: repo, cwd: repo, env: {} })
    const decisions = cache.decideTraced({ repoSpecs, traced, entries, ledger: cache.loadLedger(join(dir, "cache", "ledger.json")), dir: join(dir, "cache"), root: repo })
    return repoSpecs.filter((spec: string) => decisions.get(spec).run).sort()
  }

  beforeAll(() => {
    repo = realpathSync(mkdtempSync(join(tmpdir(), "focused-tests-repo-")))
    dir = realpathSync(mkdtempSync(join(tmpdir(), "focused-tests-out-")))
    git("init", "-q")
    git("config", "user.email", "tester@example.com")
    git("config", "user.name", "Tester")
    for (const [file, text] of Object.entries(BASE_FILES)) write(file, text)
    git("add", "-A")
    git("commit", "-q", "-m", "a made-up repository")
    runAndRecord(UNITS, 1)
  })

  afterAll(() => {
    rmSync(repo, { recursive: true, force: true })
    rmSync(dir, { recursive: true, force: true })
  })

  afterEach(() => {
    git("checkout", "-q", "--", ".")
    git("clean", "-qfd")
  })

  it("skips all three when the tree is as it was", () => {
    expect(mustRun()).toEqual([])
  })

  it("an uncommitted edit to an imported file runs its importer only", () => {
    write(PRICE, `export const pricePerMetre = 999`)
    expect(mustRun()).toEqual([QUOTE_SPEC])
  })

  it("a new untracked file in a folder a guard listed runs the guard only", () => {
    write(`${B}src/catalogue/dupattas.json`, `{}`)
    expect(mustRun()).toEqual([GUARD_SPEC])
  })

  it("a changed lockfile runs all three", () => {
    write("pnpm-lock.yaml", "lock-2")
    expect(mustRun()).toEqual([...UNITS].sort())
  })

  it("keeps no trace for a spec the recorder never marked as started", () => {
    const traces = focused.loadTraces(join(dir, "cache"))
    expect(Object.keys(traces.specs).sort()).toEqual([...UNITS].sort())
    const other = realpathSync(mkdtempSync(join(tmpdir(), "focused-tests-nomark-")))
    const planFile = join(other, "plan.json")
    const summaryFile = join(other, "summary.json")
    const readsFile = join(other, "reads.jsonl")
    cache.planSpecs({ specs: [DYE_SPEC], planFile, root: repo, cwd: repo, env: {} })
    writeFileSync(readsFile, "")
    writeFileSync(summaryFile, JSON.stringify({ suites: [{ path: join(repo, DYE_SPEC), failed: 0, passed: 1, retried: 0, execError: false }] }))
    cache.recordToFile({ ledgerFile: join(other, "cache", "ledger.json"), planFile, summaryFile, root: repo, cwd: repo, env: { SPEC_READS_FILE: readsFile } })
    expect(focused.loadTraces(join(other, "cache")).specs).toEqual({})
    rmSync(other, { recursive: true, force: true })
  })

  it("the main push keeps the coarse rule: it is not 'traced' unless asked", () => {
    expect(cache.unitMode({})).toBe("repo")
    expect(cache.unitMode({ SPEC_PASS_UNIT_MODE: "traced" })).toBe("traced")
    expect(cache.unitMode({ SPEC_PASS_UNIT_MODE: "traced", FOCUSED_TESTS: "off" })).toBe("repo")
  })
})

describe("focused tests: the recorder's file is read in pieces", () => {
  // The first whole-suite run wrote a file too large to read as one string and
  // kept no trace at all. It is read a megabyte at a time, so a line that
  // straddles two pieces must still come out whole.
  it("keeps every line of a file larger than one piece, drops repeats and what it is told to skip", () => {
    const out = realpathSync(mkdtempSync(join(tmpdir(), "focused-tests-big-")))
    const file = join(out, "reads.jsonl")
    const spec = join(out, "src/lib/__tests__/warp.unit.spec.ts")
    const lines = [JSON.stringify({ s: spec, k: "s", p: "" })]
    const count = 12000
    for (let i = 0; i < count; i += 1) {
      // Long paths, so the file is well past one megabyte.
      lines.push(JSON.stringify({ s: spec, k: "f", p: join(out, `src/catalogue/${"thread-".repeat(12)}${i}.json`) }))
    }
    lines.push(lines[1]) // a repeat
    lines.push("not json")
    writeFileSync(file, `${lines.join("\n")}\n`)
    expect(readFileSync(file).length).toBeGreaterThan(1 << 20)

    const all = focused.readRecorderLines(file, out)
    const own = all.get("src/lib/__tests__/warp.unit.spec.ts")
    expect(own.filter((l: { k: string }) => l.k === "s")).toHaveLength(1)
    expect(own.filter((l: { k: string }) => l.k === "f")).toHaveLength(count)
    expect(new Set(own.map((l: { p: string }) => l.p)).size).toBe(count + 1)

    const some = focused.readRecorderLines(file, out, (_spec: string, line: { p: string }) => line.p.endsWith("7.json"))
    expect(some.get("src/lib/__tests__/warp.unit.spec.ts").filter((l: { k: string }) => l.k === "f")).toHaveLength(count - count / 10)
    rmSync(out, { recursive: true, force: true })
  })

  it("a missing file gives no lines, not an error", () => {
    expect(focused.readRecorderLines(join(tmpdir(), "focused-tests-not-there.jsonl"), tmpdir()).size).toBe(0)
  })
})

// ── The recorders, in a process of their own (they wrap node's fs) ──────────
describe("focused tests: the reads recorder", () => {
  it("records files read, folders listed, paths looked for and a started process, under the running spec", () => {
    const out = realpathSync(mkdtempSync(join(tmpdir(), "focused-tests-rec-")))
    const readsFile = join(out, "reads.jsonl")
    writeFileSync(join(out, "present.json"), "{}")
    const recorder = resolve(__dirname, "../../../scripts/spec-reads-recorder.js")
    const script = `
      global.expect = { getState: () => ({ testPath: ${JSON.stringify(join(out, "sample.unit.spec.ts"))} }) };
      require(${JSON.stringify(recorder)});
      const fs = require("fs");
      fs.readFileSync(${JSON.stringify(join(out, "present.json"))}, "utf8");
      fs.existsSync(${JSON.stringify(join(out, "absent.json"))});
      fs.readdirSync(${JSON.stringify(out)});
      require("child_process").execFileSync(process.execPath, ["-e", "0"]);
    `
    execFileSync(process.execPath, ["-e", script], { env: { ...process.env, SPEC_READS_FILE: readsFile } })
    const lines = readFileSync(readsFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
    const of = (k: string) => lines.filter((l) => l.k === k).map((l) => l.p)
    expect(new Set(lines.map((l) => l.s))).toEqual(new Set([join(out, "sample.unit.spec.ts")]))
    expect(of("s")).toHaveLength(1)
    expect(of("f")).toEqual(expect.arrayContaining([join(out, "present.json"), join(out, "absent.json")]))
    expect(of("d")).toEqual([out])
    expect(of("p")).toHaveLength(1)
    rmSync(out, { recursive: true, force: true })
  })
})
