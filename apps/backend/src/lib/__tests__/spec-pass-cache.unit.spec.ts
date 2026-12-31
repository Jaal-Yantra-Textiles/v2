import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

// The spec pass ledger is a plain CommonJS script (CI runs it with bare node).
// eslint-disable-next-line @typescript-eslint/no-var-requires
const cache = require("../../../scripts/spec-pass-cache")

const INTEGRATION = "apps/backend/integration-tests/http/sample-flow.spec.ts"
const OTHER_INTEGRATION = "apps/backend/integration-tests/http/other-flow.spec.ts"
const UNIT = "apps/backend/src/lib/__tests__/sample.unit.spec.ts"
const SRC = "apps/backend/src/lib/sample.ts"

const RUNNER = { nodeMajor: "22", salt: "" }

/** A small made-up repository: path → content hash. */
const tree = (changes: Record<string, string | null> = {}) => {
  const files: Record<string, string | null> = {
    [INTEGRATION]: "spec-a1",
    [OTHER_INTEGRATION]: "spec-b1",
    [UNIT]: "unit-a1",
    [SRC]: "src-1",
    "apps/backend/integration-tests/helpers/login.ts": "helper-1",
    "apps/backend/integration-tests/setup.js": "setup-1",
    "apps/backend/jest.config.js": "jest-1",
    "apps/backend/.env.test": "env-1",
    "packages/sample-plugin/src/index.ts": "plugin-1",
    "pnpm-lock.yaml": "lock-1",
    ".github/workflows/test-and-release.yml": "workflow-1",
    "apps/partner-ui/src/app.tsx": "portal-1",
    "apps/docs/notes/roadmap.md": "docs-1",
    "CHANGELOG.md": "changelog-1",
    ...changes,
  }
  return new Map(Object.entries(files).filter(([, hash]) => hash !== null)) as Map<string, string>
}

const fp = (spec: string, entries = tree(), runner = RUNNER) =>
  cache.fingerprintSpec(spec, entries, runner)

describe("spec pass ledger: fingerprints", () => {
  it("gives the same hash for the same inputs", () => {
    expect(fp(INTEGRATION)).toBe(fp(INTEGRATION))
    expect(fp(INTEGRATION)).toMatch(/^[0-9a-f]{64}$/)
    expect(fp(UNIT)).toBe(fp(UNIT))
  })

  it("gives a new hash when the spec itself changes", () => {
    expect(fp(INTEGRATION, tree({ [INTEGRATION]: "spec-a2" }))).not.toBe(fp(INTEGRATION))
    expect(fp(UNIT, tree({ [UNIT]: "unit-a2" }))).not.toBe(fp(UNIT))
  })

  it("gives an integration spec a new hash when backend source changes", () => {
    expect(fp(INTEGRATION, tree({ [SRC]: "src-2" }))).not.toBe(fp(INTEGRATION))
    // A new source file and a deleted one count as changes too.
    expect(fp(INTEGRATION, tree({ "apps/backend/src/lib/new.ts": "new-1" }))).not.toBe(fp(INTEGRATION))
    expect(fp(INTEGRATION, tree({ [SRC]: null }))).not.toBe(fp(INTEGRATION))
  })

  it.each([
    ["a test helper", "apps/backend/integration-tests/helpers/login.ts"],
    ["the test setup", "apps/backend/integration-tests/setup.js"],
    ["the jest config", "apps/backend/jest.config.js"],
    ["the test env file", "apps/backend/.env.test"],
    ["a workspace plugin", "packages/sample-plugin/src/index.ts"],
    ["the lockfile", "pnpm-lock.yaml"],
    ["the workflow", ".github/workflows/test-and-release.yml"],
  ])("gives an integration spec a new hash when %s changes", (_what, file) => {
    expect(fp(INTEGRATION, tree({ [file]: "changed" }))).not.toBe(fp(INTEGRATION))
  })

  it("gives a new hash on another node major version", () => {
    expect(fp(INTEGRATION, tree(), { nodeMajor: "24", salt: "" })).not.toBe(fp(INTEGRATION))
  })

  it("keeps an integration spec's hash when an unrelated file changes", () => {
    const same = fp(INTEGRATION)
    expect(fp(INTEGRATION, tree({ "apps/docs/notes/roadmap.md": "docs-2" }))).toBe(same)
    expect(fp(INTEGRATION, tree({ "apps/partner-ui/src/app.tsx": "portal-2" }))).toBe(same)
    expect(fp(INTEGRATION, tree({ "CHANGELOG.md": "changelog-2" }))).toBe(same)
    // Another spec is not something this spec depends on.
    expect(fp(INTEGRATION, tree({ [OTHER_INTEGRATION]: "spec-b2" }))).toBe(same)
    expect(fp(INTEGRATION, tree({ [UNIT]: "unit-a2" }))).toBe(same)
  })

  it("re-runs a unit spec on any non-spec file in the repository", () => {
    const same = fp(UNIT)
    expect(fp(UNIT, tree({ [SRC]: "src-2" }))).not.toBe(same)
    // Unit specs here read files by path (the portal, workflows), so the
    // portal counts; another spec and the release changelog do not.
    expect(fp(UNIT, tree({ "apps/partner-ui/src/app.tsx": "portal-2" }))).not.toBe(same)
    expect(fp(UNIT, tree({ [OTHER_INTEGRATION]: "spec-b2" }))).toBe(same)
    expect(fp(UNIT, tree({ "CHANGELOG.md": "changelog-2" }))).toBe(same)
  })

  it("gives two specs with the same inputs different hashes", () => {
    expect(fp(INTEGRATION, tree({ [INTEGRATION]: "same", [OTHER_INTEGRATION]: "same" }))).not.toBe(
      fp(OTHER_INTEGRATION, tree({ [INTEGRATION]: "same", [OTHER_INTEGRATION]: "same" }))
    )
  })

  it("has no fingerprint for a spec that is not in the tree", () => {
    expect(fp("apps/backend/integration-tests/http/missing.spec.ts")).toBeNull()
  })

  it("ignores the release bot's version bump in the root package.json", () => {
    const before = cache.normalisePackageJson('{"name":"x","version":"1.0.0","scripts":{"a":"b"}}')
    expect(cache.normalisePackageJson('{"name":"x","version":"1.1.0","scripts":{"a":"b"}}')).toBe(before)
    expect(cache.normalisePackageJson('{"name":"x","version":"1.0.0","scripts":{"a":"c"}}')).not.toBe(before)
  })
})

describe("spec pass ledger: filter and record", () => {
  const NOW = Date.parse("2026-01-31T00:00:00Z")
  const DAY = 24 * 60 * 60 * 1000
  const META = { sha: "abc123def456", run: "1001", attempt: "1", event: "pull_request" }
  const prints = (entries = tree()) =>
    new Map([INTEGRATION, OTHER_INTEGRATION, UNIT].map((spec) => [spec, fp(spec, entries)]))
  const specs = [INTEGRATION, OTHER_INTEGRATION, UNIT]

  it("runs everything on an empty ledger, then skips what was recorded", () => {
    const ledger = cache.emptyLedger()
    expect(cache.filterSpecs({ specs, fingerprints: prints(), ledger, now: NOW }).run).toEqual(specs)

    // Only two of the three passed.
    const added = cache.recordPasses({ ledger, specs: [INTEGRATION, UNIT], fingerprints: prints(), meta: META, now: NOW })
    expect(added).toBe(2)

    const second = cache.filterSpecs({ specs, fingerprints: prints(), ledger, now: NOW + DAY })
    expect(second.run).toEqual([OTHER_INTEGRATION])
    expect(second.skipped.map((s: any) => s.spec)).toEqual([INTEGRATION, UNIT])
    expect(second.skipped[0].entry).toMatchObject({ sha: "abc123def456", run: "1001" })
  })

  it("runs the integration specs again after a source change, and skips again once that passed", () => {
    const ledger = cache.emptyLedger()
    cache.recordPasses({ ledger, specs, fingerprints: prints(), meta: META, now: NOW })

    const changed = prints(tree({ [SRC]: "src-2" }))
    expect(cache.filterSpecs({ specs, fingerprints: changed, ledger, now: NOW }).run).toEqual(specs)

    cache.recordPasses({ ledger, specs, fingerprints: changed, meta: { ...META, run: "1002" }, now: NOW })
    expect(cache.filterSpecs({ specs, fingerprints: changed, ledger, now: NOW }).run).toEqual([])
    // The old code's passes are still valid for the old code (a revert).
    expect(cache.filterSpecs({ specs, fingerprints: prints(), ledger, now: NOW }).run).toEqual([])
  })

  it("never skips a spec it was told to always run", () => {
    const ledger = cache.emptyLedger()
    cache.recordPasses({ ledger, specs, fingerprints: prints(), meta: META, now: NOW })
    const result = cache.filterSpecs({ specs, fingerprints: prints(), ledger, always: [OTHER_INTEGRATION], now: NOW })
    expect(result.run).toEqual([OTHER_INTEGRATION])
  })

  it("never skips or records a spec with no fingerprint", () => {
    const ledger = cache.emptyLedger()
    const missing = "apps/backend/integration-tests/http/missing.spec.ts"
    const none = new Map([[missing, null]])
    expect(cache.recordPasses({ ledger, specs: [missing], fingerprints: none, meta: META, now: NOW })).toBe(0)
    expect(cache.filterSpecs({ specs: [missing], fingerprints: none, ledger, now: NOW }).run).toEqual([missing])
  })

  it("runs everything when switched off, by env, label or commit message", () => {
    const ledger = cache.emptyLedger()
    cache.recordPasses({ ledger, specs, fingerprints: prints(), meta: META, now: NOW })

    expect(cache.offReason({ env: {}, labels: [], commitMessage: "fix: a thing" })).toBeNull()
    const reasons = [
      cache.offReason({ env: { SPEC_PASS_CACHE: "off" } }),
      cache.offReason({ labels: ["bug", "all-tests"] }),
      cache.offReason({ commitMessage: "fix: a thing [all-tests]" }),
    ]
    for (const off of reasons) {
      expect(off).toEqual(expect.any(String))
      expect(cache.filterSpecs({ specs, fingerprints: prints(), ledger, off, now: NOW }).run).toEqual(specs)
    }
  })

  it("forgets a pass after 30 days", () => {
    const ledger = cache.emptyLedger()
    cache.recordPasses({ ledger, specs: [INTEGRATION], fingerprints: prints(), meta: META, now: NOW - 31 * DAY })
    cache.recordPasses({ ledger, specs: [UNIT], fingerprints: prints(), meta: META, now: NOW - 29 * DAY })
    ledger.entries["no-date"] = { spec: OTHER_INTEGRATION, sha: "x", run: "1" }

    // An expired entry does not skip even before it is pruned…
    expect(cache.filterSpecs({ specs, fingerprints: prints(), ledger, now: NOW }).run).toEqual([
      INTEGRATION,
      OTHER_INTEGRATION,
    ])
    // …and pruning removes it.
    const pruned = cache.pruneLedger(ledger, NOW)
    expect(Object.values(pruned.entries).map((e: any) => e.spec)).toEqual([UNIT])
  })

  it("merges ledgers, newest pass winning", () => {
    const a = cache.emptyLedger()
    const b = cache.emptyLedger()
    cache.recordPasses({ ledger: a, specs: [INTEGRATION], fingerprints: prints(), meta: { ...META, run: "1" }, now: NOW - DAY })
    cache.recordPasses({ ledger: b, specs: [INTEGRATION, UNIT], fingerprints: prints(), meta: { ...META, run: "2" }, now: NOW })
    const merged = cache.mergeLedgers(a, [b], NOW)
    expect(Object.keys(merged.entries)).toHaveLength(2)
    expect(merged.entries[fp(INTEGRATION)].run).toBe("2")
  })

  it("remembers only clean passes from a jest run", () => {
    const suite = (path: string, over: Record<string, unknown> = {}) => ({
      path,
      tests: 3,
      passed: 3,
      failed: 0,
      pending: 0,
      todo: 0,
      retried: 0,
      execError: false,
      ...over,
    })
    const summary = {
      suites: [
        suite("/repo/clean.spec.ts"),
        suite("/repo/some-skipped.spec.ts", { passed: 2, pending: 1 }),
        suite("/repo/failed.spec.ts", { passed: 2, failed: 1 }),
        suite("/repo/retried.spec.ts", { retried: 1 }),
        suite("/repo/only-skipped.spec.ts", { passed: 0, pending: 3 }),
        suite("/repo/only-todo.spec.ts", { passed: 0, todo: 3 }),
        suite("/repo/did-not-load.spec.ts", { passed: 0, tests: 0, execError: true }),
        // An older reporter without these fields proves nothing.
        { path: "/repo/old-reporter.spec.ts", tests: 3, failed: 0 },
      ],
    }
    expect(cache.cleanPasses(summary)).toEqual(["/repo/clean.spec.ts", "/repo/some-skipped.spec.ts"])
    expect(cache.cleanPasses(null)).toEqual([])
  })
})

describe("spec pass ledger: against a real git working tree", () => {
  let repo: string
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" })
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(repo, file)), { recursive: true })
    writeFileSync(join(repo, file), text)
  }
  const prints = () => cache.fingerprintAll([INTEGRATION, UNIT], repo, {})

  beforeAll(() => {
    repo = realpathSync(mkdtempSync(join(tmpdir(), "spec-pass-cache-")))
    git("init", "-q")
    write(INTEGRATION, "it('works', () => {})\n")
    write(UNIT, "it('adds', () => {})\n")
    write(SRC, "export const one = 1\n")
    write("apps/backend/.env.test", "NODE_ENV=test\n")
    write("apps/partner-ui/src/app.tsx", "export {}\n")
    write("package.json", '{"name":"sample","version":"1.0.0"}\n')
    write(".gitignore", ".spec-pass-cache*\n")
    git("add", "-A")
    git("-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "first")
  })

  afterAll(() => rmSync(repo, { recursive: true, force: true }))

  it("sees uncommitted edits, new files and deletions, and returns to the same hash", () => {
    const clean = prints()
    expect(clean.get(INTEGRATION)).toMatch(/^[0-9a-f]{64}$/)
    expect(prints().get(INTEGRATION)).toBe(clean.get(INTEGRATION))

    // CI rewrites the tracked test env file without committing it.
    write("apps/backend/.env.test", "NODE_ENV=test\nJWT_SECRET=secret\n")
    const withEnv = prints()
    expect(withEnv.get(INTEGRATION)).not.toBe(clean.get(INTEGRATION))

    write("apps/backend/src/lib/untracked.ts", "export const two = 2\n")
    const withNewFile = prints()
    expect(withNewFile.get(INTEGRATION)).not.toBe(withEnv.get(INTEGRATION))
    rmSync(join(repo, "apps/backend/src/lib/untracked.ts"))
    expect(prints().get(INTEGRATION)).toBe(withEnv.get(INTEGRATION))

    rmSync(join(repo, SRC))
    expect(prints().get(INTEGRATION)).not.toBe(withEnv.get(INTEGRATION))
    git("checkout", "--", SRC, "apps/backend/.env.test")
    expect(prints().get(INTEGRATION)).toBe(clean.get(INTEGRATION))

    // The portal moves the unit spec, not the integration spec.
    write("apps/partner-ui/src/app.tsx", "export const changed = true\n")
    const portal = prints()
    expect(portal.get(INTEGRATION)).toBe(clean.get(INTEGRATION))
    expect(portal.get(UNIT)).not.toBe(clean.get(UNIT))
    git("checkout", "--", "apps/partner-ui/src/app.tsx")

    // A release only bumps the version.
    write("package.json", '{"name":"sample","version":"1.1.0"}\n')
    expect(prints().get(INTEGRATION)).toBe(clean.get(INTEGRATION))
    git("checkout", "--", "package.json")
  })

  it("records a jest run's clean passes into the ledger file, and the ledger file changes no hash", () => {
    const ledgerFile = join(repo, ".spec-pass-cache", "ledger.json")
    const planFile = join(repo, ".spec-pass-cache", "plan.json")
    const summaryFile = join(repo, ".spec-pass-cache", "summary.json")
    const before = prints()

    cache.planSpecs({ specs: [INTEGRATION, UNIT], planFile, root: repo, cwd: repo, env: {} })
    writeFileSync(
      summaryFile,
      JSON.stringify({
        suites: [
          { path: join(repo, INTEGRATION), tests: 1, passed: 1, failed: 0, pending: 0, todo: 0, retried: 0, execError: false },
          { path: join(repo, UNIT), tests: 1, passed: 0, failed: 1, pending: 0, todo: 0, retried: 0, execError: false },
        ],
      })
    )
    const env = { GITHUB_SHA: "feedface0000", GITHUB_RUN_ID: "77", GITHUB_EVENT_NAME: "pull_request" }
    const result = cache.recordToFile({ ledgerFile, planFile, summaryFile, root: repo, cwd: repo, env })
    expect(result).toEqual({ added: 1, specs: [INTEGRATION] })

    const after = prints()
    expect(after.get(INTEGRATION)).toBe(before.get(INTEGRATION))
    expect(after.get(UNIT)).toBe(before.get(UNIT))

    const ledger = cache.loadLedger(ledgerFile)
    const filtered = cache.filterSpecs({ specs: [INTEGRATION, UNIT], fingerprints: after, ledger })
    expect(filtered.run).toEqual([UNIT])
    expect(filtered.skipped[0].entry).toMatchObject({ spec: INTEGRATION, sha: "feedface0000", run: "77" })

    // A source edit after the pass: the spec runs again.
    write(SRC, "export const one = 11\n")
    expect(cache.filterSpecs({ specs: [INTEGRATION], fingerprints: prints(), ledger }).run).toEqual([INTEGRATION])
    git("checkout", "--", SRC)
  })
})
