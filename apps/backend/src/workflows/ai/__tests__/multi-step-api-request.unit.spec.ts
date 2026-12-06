import {
  prepareSelection,
  readStepOutput,
  readSuspendPayload,
  selectionFromResume,
} from "../multi-step-api-request"

const match = (id: string, display: string) => ({ id, display, metadata: { id } })

describe("multi-step-api-request selection (Mastra suspend/resume port, #2781)", () => {
  it("needs no human when there is nothing to disambiguate", () => {
    expect(
      prepareSelection({ needsDisambiguation: false, matches: [], resource: "customers" })
    ).toEqual({ outcome: "selected", selection: { selectedId: "" } })
  })

  it("auto-confirms a single match on a non-list intent", () => {
    const out = prepareSelection({
      needsDisambiguation: true,
      matches: [match("cus_1", "a@x.com")],
      resource: "customers",
      intent: "detail",
    })
    expect(out).toEqual({
      outcome: "selected",
      selection: { selectedId: "cus_1", selectedDisplay: "a@x.com", selectedMetadata: { id: "cus_1" } },
    })
  })

  it("suspends with the options when several match", () => {
    const out = prepareSelection({
      needsDisambiguation: true,
      matches: [match("cus_1", "a@x.com"), match("cus_2", "b@x.com")],
      resource: "customers",
      intent: "detail",
      totalCount: 2,
    })
    expect(out).toEqual({
      outcome: "suspend",
      suspendPayload: {
        reason: "Found 2 customers. Please select one:",
        options: [
          { id: "cus_1", display: "a@x.com" },
          { id: "cus_2", display: "b@x.com" },
        ],
        actions: undefined,
        totalCount: 2,
      },
    })
  })

  it("suspends on a list intent even with one match, offering view-all past the page", () => {
    const out = prepareSelection({
      needsDisambiguation: true,
      matches: [match("web_1", "a.com")],
      resource: "websites",
      intent: "list",
      totalCount: 9,
    }) as any
    expect(out.outcome).toBe("suspend")
    expect(out.suspendPayload.reason).toBe("Showing 1 of 9 websites. Select one to view details:")
    expect(out.suspendPayload.actions).toEqual([{ id: "view-all", label: "View all 9 websites" }])
  })

  it("fills display + metadata from the matches when the resume omits them", () => {
    const sel = selectionFromResume(
      { selectedId: "cus_2", confirmed: true, context: { auth_headers: {} } },
      [match("cus_1", "a@x.com"), match("cus_2", "b@x.com")]
    )
    expect(sel).toEqual({
      selectedId: "cus_2",
      action: undefined,
      selectedDisplay: "b@x.com",
      selectedMetadata: { id: "cus_2" },
      context: { auth_headers: {} },
    })
  })

  it("reads a StepResponse output and a plain output out of a transaction context", () => {
    const payload = { reason: "r", options: [] }
    const ctx = {
      invoke: {
        "prepare-selection": {
          __type: "Symbol(WorkflowWorkflowData)",
          output: {
            __type: "Symbol(WorkflowStepResponse)",
            output: { outcome: "suspend", suspendPayload: payload },
            compensateInput: undefined,
          },
        },
        plain: { __type: "Symbol(WorkflowWorkflowData)", output: { a: 1 } },
      },
    }
    expect(readSuspendPayload(ctx)).toBe(payload)
    expect(readStepOutput(ctx, "plain")).toEqual({ a: 1 })
    expect(readSuspendPayload({ invoke: {} })).toBeNull()
  })
})
