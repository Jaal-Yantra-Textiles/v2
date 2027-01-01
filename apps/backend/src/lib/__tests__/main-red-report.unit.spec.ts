// A plain CommonJS script (actions/github-script requires it).
// eslint-disable-next-line @typescript-eslint/no-var-requires
const red = require("../../../scripts/main-red-report")

const RUN = "https://github.com/example/shop/actions/runs/5001"
const BASE = { owner: "example", repo: "shop", sha: "aaaaaaaaa111", prev: "bbbbbbbbb222", runUrl: RUN }
const SPEC_A = "apps/backend/integration-tests/http/loom-payout-scenario.spec.ts"
const SPEC_B = "apps/backend/src/lib/__tests__/weave-price.unit.spec.ts"

describe("red main report: the sticky issue lists each failing spec once", () => {
  it("adds the list to a body that has none, and names every spec as new", () => {
    const { body, fresh } = red.mergeFailingBlock(`${red.MARKER}\n## Red`, [SPEC_A, SPEC_B], BASE)
    expect(fresh).toEqual([SPEC_A, SPEC_B])
    expect([...red.readFailingBlock(body).keys()]).toEqual([SPEC_A, SPEC_B])
    expect(body).toContain("first red at `aaaaaaaaa`")
    expect(body.startsWith(red.MARKER)).toBe(true)
  })

  it("keeps a listed spec's first line and adds only what is new", () => {
    const first = red.mergeFailingBlock(`${red.MARKER}\n## Red`, [SPEC_A], BASE)
    const again = red.mergeFailingBlock(first.body, [SPEC_A, SPEC_B], { sha: "ccccccccc333", runUrl: `${RUN}1` })
    expect(again.fresh).toEqual([SPEC_B])
    const lines = red.readFailingBlock(again.body)
    expect(lines.get(SPEC_A)).toContain("aaaaaaaaa")
    expect(lines.get(SPEC_B)).toContain("ccccccccc")
    expect(again.body.split(SPEC_A).length - 1).toBe(1)
    // Text around the list is left alone.
    expect(again.body).toContain("## Red")
  })

  it("is unchanged by a run that fails on nothing new", () => {
    const first = red.mergeFailingBlock(`${red.MARKER}`, [SPEC_A], BASE)
    const again = red.mergeFailingBlock(first.body, [SPEC_A], { sha: "ccccccccc333", runUrl: RUN })
    expect(again.fresh).toEqual([])
    expect(again.body).toBe(first.body)
  })

  it("reads the failing files from the job output, without repeats", () => {
    expect(red.parseFailed(` ${SPEC_B}  ${SPEC_A}\n${SPEC_B} `)).toEqual([SPEC_A, SPEC_B])
    expect(red.parseFailed("")).toEqual([])
  })
})

describe("red main report: what is written", () => {
  const commits = [{ sha: "1", message: "a" }, { sha: "2", message: "b" }]

  it("the issue comment names the run, the commits since the last green run, the PRs and the specs", () => {
    const text = red.issueComment({ ...BASE, kind: "push", commits, prs: [5001, 5002], failed: [SPEC_A, SPEC_B], fresh: [SPEC_B] })
    expect(text).toContain(RUN)
    expect(text).toContain("2 commit(s) since the last green run on main")
    expect(text).toContain("compare/bbbbbbbbb222...aaaaaaaaa111")
    expect(text).toContain("#5001, #5002")
    expect(text).toContain(`- \`${SPEC_B}\` (new)`)
    expect(text).toContain(`- \`${SPEC_A}\`\n`)
  })

  it("says so when every failing spec was already listed, and when none could be named", () => {
    expect(red.issueComment({ ...BASE, kind: "push", commits, prs: [], failed: [SPEC_A], fresh: [] })).toContain("Nothing new")
    expect(red.issueComment({ ...BASE, kind: "schedule", commits, prs: [], failed: [], fresh: [] })).toContain("No spec was named")
  })

  it("the PR comment carries its marker, the tracking issue, and says others share the range", () => {
    const text = red.prComment({ ...BASE, issueNumber: 5100, commits, prs: [5001, 5002], failed: [SPEC_A] })
    expect(text).toContain("<!-- main-red-notice:5100 -->")
    expect(text).toContain("Tracked in #5100")
    expect(text).toContain("this one may not be the cause")
    expect(text).toContain("The deploy was not held back")
    const alone = red.prComment({ ...BASE, issueNumber: 5100, commits, prs: [5001], failed: [SPEC_A] })
    expect(alone).not.toContain("may not be the cause")
  })
})

describe("red main report: against a made-up GitHub", () => {
  const github = (existing: { issues?: unknown[]; comments?: Record<number, Array<{ body: string }>> } = {}) => {
    const calls: Array<[string, Record<string, unknown>]> = []
    const record = (name: string, result: unknown = { data: {} }) => async (args: Record<string, unknown>) => {
      calls.push([name, args])
      return typeof result === "function" ? (result as (a: unknown) => unknown)(args) : result
    }
    const api = {
      paginate: async (fn: { kind: string }, args: { issue_number?: number }) =>
        fn.kind === "issues" ? existing.issues || [] : (existing.comments || {})[args.issue_number as number] || [],
      rest: {
        actions: { listWorkflowRuns: record("runs", { data: { workflow_runs: [{ event: "push", head_sha: "bbbbbbbbb222" }] } }) },
        repos: {
          compareCommitsWithBasehead: record("compare", {
            data: { commits: [{ sha: "c1", commit: { message: "feat: one" } }, { sha: "c2", commit: { message: "chore(release): 1.2.3" } }, { sha: "c3", commit: { message: "fix: two" } }] },
          }),
          listPullRequestsAssociatedWithCommit: record("prs", (args: { commit_sha: string }) => ({
            data: [{ number: args.commit_sha === "c1" ? 5001 : 5002, merged_at: "2027-01-01", base: { ref: "main" } }],
          })),
        },
        issues: {
          listForRepo: { kind: "issues" },
          listComments: { kind: "comments" },
          getLabel: record("getLabel"),
          createLabel: record("createLabel"),
          addLabels: record("addLabels"),
          update: record("update"),
          create: record("create", { data: { number: 5100 } }),
          createComment: record("comment"),
        },
      },
    }
    return { api, calls }
  }
  const context = { repo: { owner: "example", repo: "shop" } }
  const core = { warning: jest.fn(), notice: jest.fn() }
  const env = { RUN_URL: RUN, SHA: "aaaaaaaaa111", EVENT: "push", FAILED: SPEC_A }

  it("opens ONE labelled issue and comments once on each merged PR in the range, skipping the release commit", async () => {
    const { api, calls } = github()
    await red.report({ github: api, context, core, env })
    const created = calls.filter(([name]) => name === "create")
    expect(created).toHaveLength(1)
    expect(created[0][1].labels).toEqual(["main-red"])
    expect(String(created[0][1].body)).toContain(SPEC_A)
    expect(calls.filter(([name]) => name === "prs").map(([, a]) => a.commit_sha)).toEqual(["c1", "c3"])
    const comments = calls.filter(([name]) => name === "comment")
    expect(comments.map(([, a]) => a.issue_number)).toEqual([5001, 5002])
    expect(String(comments[0][1].body)).toContain("Tracked in #5100")
  })

  it("updates the open issue instead of opening another, and does not tell a PR twice", async () => {
    const sticky = { number: 5100, title: red.TITLE, body: red.mergeFailingBlock(red.MARKER, [SPEC_A], BASE).body }
    const { api, calls } = github({ issues: [sticky], comments: { 5001: [{ body: "<!-- main-red-notice:5100 --> told" }] } })
    await red.report({ github: api, context, core, env: { ...env, FAILED: `${SPEC_A} ${SPEC_B}` } })
    expect(calls.filter(([name]) => name === "create")).toHaveLength(0)
    const update = calls.find(([name]) => name === "update") as [string, { body: string }]
    expect(update[1].body).toContain(SPEC_B)
    const comments = calls.filter(([name]) => name === "comment").map(([, a]) => a.issue_number)
    // One on the sticky issue, one on the PR not yet told; #5001 already was.
    expect(comments).toEqual([5100, 5002])
  })

  it("a nightly updates the issue but comments on no pull request", async () => {
    const { api, calls } = github()
    await red.report({ github: api, context, core, env: { ...env, EVENT: "schedule", FAILED: "" } })
    expect(calls.filter(([name]) => name === "create")).toHaveLength(1)
    expect(calls.filter(([name]) => name === "comment")).toHaveLength(0)
  })
})
