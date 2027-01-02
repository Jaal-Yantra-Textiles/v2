import fs from "fs"
import inspector from "inspector"
import os from "os"
import path from "path"

/**
 * The recorder runs inside the integration process, which every spec file of a
 * batch shares. Left on after a scenario spec it slowed all later files until
 * their boot passed the hook limit (nightly of 2027-01-02, 129 red files).
 */
const RECORDER = path.resolve(
  __dirname,
  "../../scripts/exercised-files-recorder.js"
)

const load = (testPath: string, output: string) => {
  const before: Array<() => Promise<void>> = []
  const after: Array<() => Promise<void>> = []
  const run = new Function(
    "require", "__dirname", "process", "expect", "beforeAll", "afterAll",
    fs.readFileSync(RECORDER, "utf8")
  )
  run(
    require,
    path.dirname(RECORDER),
    { env: { SPEC_EXERCISED_FILE: output } },
    { getState: () => ({ testPath }) },
    (fn: any) => before.push(fn),
    (fn: any) => after.push(fn)
  )
  return { before, after }
}

describe("exercised-files-recorder", () => {
  const output = path.join(os.tmpdir(), `exercised-${process.pid}.jsonl`)
  let calls: string[]
  let post: jest.SpyInstance
  let disconnect: jest.SpyInstance

  beforeEach(() => {
    calls = []
    post = jest
      .spyOn(inspector.Session.prototype, "post")
      .mockImplementation(((method: string, _params: any, done: any) => {
        calls.push(method)
        done(null, { result: [] })
      }) as any)
    disconnect = jest.spyOn(inspector.Session.prototype, "disconnect")
  })

  afterEach(() => {
    post.mockRestore()
    disconnect.mockRestore()
    fs.rmSync(output, { force: true })
  })

  it("switches coverage off when each scenario spec ends", async () => {
    for (const spec of ["/x/a-scenario.spec.ts", "/x/b-scenario.spec.ts"]) {
      calls = []
      const { before, after } = load(spec, output)
      await before[0]()
      expect(calls).toEqual([
        "Profiler.enable",
        "Profiler.startPreciseCoverage",
      ])
      await after[0]()
      expect(calls.slice(2)).toEqual([
        "Profiler.takePreciseCoverage",
        "Profiler.stopPreciseCoverage",
        "Profiler.disable",
      ])
    }
    expect(disconnect).toHaveBeenCalledTimes(2)
  })

  it("switches coverage off even when the recording cannot be written", async () => {
    const { before, after } = load("/x/a-scenario.spec.ts", "/no/such/dir/out")
    await before[0]()
    await after[0]()
    expect(calls).toContain("Profiler.stopPreciseCoverage")
  })

  it("does nothing for any other spec", () => {
    expect(load("/x/a.spec.ts", output).before).toHaveLength(0)
  })
})
