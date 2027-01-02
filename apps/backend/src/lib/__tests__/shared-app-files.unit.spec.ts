import fs from "fs"
import os from "os"
import path from "path"

const { needsOwnApp, ownAppList } = require("../../../scripts/shared-app-files")
const Reporter = require("../../../scripts/jest-batch-summary-reporter")

const BACKEND = path.resolve(__dirname, "../../..")
const DIR = "integration-tests/http"

describe("which spec files may share an app", () => {
  const spec = `${DIR}/zz-shared-app-rule-${process.pid}.spec.ts`
  const write = (body: string) =>
    fs.writeFileSync(path.join(BACKEND, spec), body)
  const SETUP = `setupSharedTestSuite(() => { it("x", () => {}) })\n`
  afterEach(() => fs.rmSync(path.join(BACKEND, spec), { force: true }))

  it("shares a plain file", () => {
    write(SETUP)
    expect(needsOwnApp(spec, { listed: new Set() })).toBeNull()
  })

  it.each([
    ["mocks", `jest.mock("x")\n`],
    ["mocks", `jest.spyOn(a, "b")\n`],
    ["uses env", `process.env.PAYU_MODE = "x"\n`],
    ["replaces a global", `(global as any).fetch = y\n`],
    ["replaces a global", `globalThis.fetch = y\n`],
    ["starts its own app", `medusaIntegrationTestRunner({})\n`],
    ["handles the database itself", `dbUtils.snapshot()\n`],
  ])("keeps a file that %s on its own app", (reason, line) => {
    write(line + SETUP)
    expect(needsOwnApp(spec, { listed: new Set() })).toBe(reason)
  })

  it("looks inside the test helpers a file imports", () => {
    write(`import { x } from "../helpers/stripe-stub"\n${SETUP}`)
    expect(needsOwnApp(spec, { listed: new Set() })).toContain("stripe-stub")
  })

  it("keeps scenario specs and listed files on their own app", () => {
    write(SETUP)
    expect(needsOwnApp(spec, { listed: new Set([spec]) })).toBeTruthy()
    expect(
      needsOwnApp(`${DIR}/any-scenario.spec.ts`, { listed: new Set() })
    ).toBe("scenario spec")
  })

  it("lists only files that exist in own-app.txt", () => {
    for (const file of ownAppList()) {
      expect([file, fs.existsSync(path.join(BACKEND, file))]).toEqual([file, true])
    }
  })
})

describe("batch summary of files that shared an app", () => {
  const output = path.join(os.tmpdir(), `summary-${process.pid}.json`)
  afterEach(() => fs.rmSync(output, { force: true }))

  it("counts each file, and one that left no result is missing", () => {
    const t = (file: string, status: string) => ({
      status,
      title: "t",
      ancestorTitles: ["", file, "area"],
    })
    new Reporter({}, { outputFile: output }).onRunComplete(null, {
      numTotalTests: 3,
      testResults: [
        {
          testFilePath: path.join(BACKEND, "integration-tests/shared-app/group.spec.ts"),
          testResults: [
            t(`${DIR}/a.spec.ts`, "passed"),
            t(`${DIR}/b.spec.ts`, "passed"),
            t(`${DIR}/b.spec.ts`, "failed"),
          ],
        },
      ],
    })
    const summary = JSON.parse(fs.readFileSync(output, "utf8"))
    expect(summary.numTotalTestSuites).toBe(2)
    expect(summary.numFailedTestSuites).toBe(1)
    expect(summary.suites.map((s: any) => [s.path, s.passed, s.failed])).toEqual([
      [path.join(BACKEND, `${DIR}/a.spec.ts`), 1, 0],
      [path.join(BACKEND, `${DIR}/b.spec.ts`), 1, 1],
    ])
  })
})
