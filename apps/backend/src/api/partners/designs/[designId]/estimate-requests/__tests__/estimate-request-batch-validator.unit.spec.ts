/**
 * #2947 — the body of "send several stages together".
 *
 * Each stage is exactly a single estimate request's body, plus `after_stage`
 * (wait for an earlier stage of THIS send). The validator is the only place
 * that can refuse a stage pointing at itself or at a later stage: the route
 * creates the stages in order and reads the earlier stage's new id by index.
 */
import fs from "fs"
import path from "path"

import {
  MAX_STAGES_PER_BATCH,
  PartnerCreateEstimateRequestBatchReq,
  PartnerCreateEstimateRequestReq,
} from "../validators"

const stage = (over: Record<string, unknown> = {}) => ({
  maker_ids: ["partner_a"],
  facets: { technique: "stitching", quantity: 6 },
  ...over,
})

const parse = (body: unknown) => PartnerCreateEstimateRequestBatchReq.safeParse(body)
const paths = (body: unknown) => {
  const out = parse(body)
  return out.success ? [] : out.error.issues.map((i) => i.path.join("."))
}

describe("PartnerCreateEstimateRequestBatchReq", () => {
  it("takes one stage, and several with stage 2 waiting for stage 1", () => {
    expect(parse({ stages: [stage()] }).success).toBe(true)
    const two = parse({ stages: [stage(), stage({ after_stage: 0 })] })
    expect(two.success).toBe(true)
    expect(two.success && two.data.stages[1].after_stage).toBe(0)
  })

  it("a stage is a single request's body: whatever that refuses, this refuses", () => {
    const bad = { maker_ids: [], facets: { technique: "stitching", quantity: 0 } }
    expect(PartnerCreateEstimateRequestReq.safeParse(bad).success).toBe(false)
    expect(parse({ stages: [bad] }).success).toBe(false)
    // …and whatever that takes, this takes.
    const full = stage({
      note: "before Diwali",
      reference_media_ids: ["file_1"],
      after_request_id: "dinq_existing",
      facets: {
        technique: "hand_embroidery",
        quantity: 6,
        size: "M, L",
        material: "silk",
        complexity: "moderate",
        finishes: ["hand hem"],
        style_text: "border",
      },
    })
    expect(PartnerCreateEstimateRequestReq.safeParse(full).success).toBe(true)
    expect(parse({ stages: [full] }).success).toBe(true)
  })

  it("needs at least one stage and at most the limit", () => {
    expect(parse({ stages: [] }).success).toBe(false)
    expect(parse({}).success).toBe(false)
    expect(parse({ stages: Array.from({ length: MAX_STAGES_PER_BATCH }, () => stage()) }).success).toBe(true)
    expect(parse({ stages: Array.from({ length: MAX_STAGES_PER_BATCH + 1 }, () => stage()) }).success).toBe(false)
  })

  it("a stage can only come after a stage listed BEFORE it", () => {
    expect(paths({ stages: [stage({ after_stage: 0 })] })).toEqual(["stages.0.after_stage"])
    expect(paths({ stages: [stage({ after_stage: 1 }), stage()] })).toEqual(["stages.0.after_stage"])
    expect(paths({ stages: [stage(), stage({ after_stage: 1 })] })).toEqual(["stages.1.after_stage"])
    expect(paths({ stages: [stage(), stage(), stage({ after_stage: 0 })] })).toEqual([])
    expect(parse({ stages: [stage(), stage({ after_stage: -1 })] }).success).toBe(false)
    expect(parse({ stages: [stage(), stage({ after_stage: 0.5 })] }).success).toBe(false)
  })

  it("stages that follow each other are for the same thing: one sample of one order, or the full order", () => {
    const sample = { purpose: "sample", full_quantity: 80 }
    expect(parse({ stages: [stage(sample), stage({ ...sample, after_stage: 0 })] }).success).toBe(true)
    expect(paths({ stages: [stage(sample), stage({ after_stage: 0 })] })).toEqual(["stages.1.purpose"])
    expect(paths({ stages: [stage(sample), stage({ ...sample, full_quantity: 60, after_stage: 0 })] })).toEqual(["stages.1.purpose"])
    // Left out and "production" are the same.
    expect(parse({ stages: [stage(), stage({ purpose: "production", after_stage: 0 })] }).success).toBe(true)
  })

  it("a stage comes after ONE earlier stage: not a new one and an existing one together", () => {
    expect(paths({ stages: [stage(), stage({ after_stage: 0, after_request_id: "dinq_existing" })] })).toEqual([
      "stages.1.after_stage",
    ])
    // null is "not given".
    expect(parse({ stages: [stage(), stage({ after_stage: 0, after_request_id: null })] }).success).toBe(true)
    expect(parse({ stages: [stage(), stage({ after_stage: null, after_request_id: "dinq_existing" })] }).success).toBe(
      true
    )
  })
})

describe("the batch route is wired, and away from the amend route's matcher", () => {
  const middlewares = fs.readFileSync(path.join(__dirname, "../../../../../middlewares.ts"), "utf8")

  it("POST …/estimate-request-batch validates with the batch schema", () => {
    const at = middlewares.indexOf('matcher: "/partners/designs/:designId/estimate-request-batch"')
    expect(at).toBeGreaterThan(-1)
    const block = middlewares.slice(at, at + 400)
    expect(block).toContain('method: "POST"')
    expect(block).toContain('authenticate("partner"')
    expect(block).toContain("validateAndTransformBody(wrapSchema(PartnerCreateEstimateRequestBatchReq))")
  })

  it("is not under /estimate-requests/, where the :requestId (amend) validator would also run on it", () => {
    expect(middlewares).not.toContain("/estimate-requests/batch")
    expect(
      fs.existsSync(path.join(__dirname, "../../estimate-request-batch/route.ts"))
    ).toBe(true)
    expect(fs.existsSync(path.join(__dirname, "../batch"))).toBe(false)
  })
})
