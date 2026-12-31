import { describe, expect, it } from "vitest"

import type { EstimateRequest, MakerEstimate } from "../hooks/api/partner-estimate-requests"
import { sampleFirst, sampleFirstPath } from "./sample-first"

const est = (over: Record<string, unknown> = {}) => ({ response_id: "r1", maker: { id: "m1", name: "Maker" }, state: "firm", total: 800, job: null, bill: null, ...over }) as unknown as MakerEstimate
const req = (over: Record<string, unknown> = {}) =>
  ({ id: "q1", purpose: "production", facets: { technique: "stitching", quantity: 80 }, estimates: [], after_request_id: null, ...over }) as unknown as EstimateRequest
const bill = (over: Record<string, unknown> = {}) => ({ paid: 0, job_status: "awaiting_payment", ...over })

const can = (e = est(), r = req(), others: EstimateRequest[] = []) => sampleFirst(r, e, [r, ...others])

describe("asking for a sample before a full order", () => {
  it("a price that holds, or one accepted and not paid: yes", () => {
    expect(can()).toBe("ask")
    expect(can(est({ state: "accepted", bill: bill() }))).toBe("ask")
  })

  it("paid, even a deposit, or already with the maker: too late", () => {
    expect(can(est({ state: "accepted", bill: bill({ paid: 1 }) }))).toBe("paid")
    expect(can(est({ state: "accepted", job: { maker_run_status: "sent_to_partner" }, bill: bill({ paid: 400 }) }))).toBe("paid")
  })

  it("says nothing once the work started, or when there is no price", () => {
    expect(can(est({ state: "accepted", job: { maker_run_status: "in_progress" }, bill: bill({ paid: 400 }) }))).toBeNull()
    for (const state of ["awaiting", "declined", "expired", "turned_down", "waiting_sample", "replaced"]) expect(can(est({ state }))).toBeNull()
  })

  it("not for a sample, the order after one, a cancelled request or work in stages", () => {
    expect(can(est(), req({ purpose: "sample" }))).toBeNull()
    expect(can(est(), req({ sample_of_request_id: "s0" }))).toBeNull()
    expect(can(est(), req({ cancelled_at: "2026-01-01" }))).toBeNull()
    expect(can(est(), req({ after_request_id: "q0" }))).toBeNull()
    expect(can(est(), req(), [req({ id: "q2", after_request_id: "q1" })])).toBeNull()
  })

  it("not beside an open or approved sample of the same work; a stopped or cancelled one does not count", () => {
    const sample = (over = {}) => req({ id: "s1", purpose: "sample", ...over })
    expect(can(est(), req(), [sample()])).toBeNull()
    expect(can(est(), req(), [sample({ sample: { decision: { decision: "approve" } } })])).toBeNull()
    expect(can(est(), req(), [sample({ sample: { decision: { decision: "stop" } } })])).toBe("ask")
    expect(can(est(), req(), [sample({ cancelled_at: "2026-01-01" })])).toBe("ask")
    expect(can(est(), req(), [sample({ facets: { technique: "embroidery", quantity: 1 } })])).toBe("ask")
  })

  it("opens the form for that price", () => {
    expect(sampleFirstPath("d1", "r1")).toBe("/designs/d1/estimate-request?sample_first=r1")
  })
})
