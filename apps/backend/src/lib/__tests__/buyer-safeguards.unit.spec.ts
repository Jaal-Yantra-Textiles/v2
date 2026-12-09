jest.mock("@medusajs/medusa/core-flows", () => ({ uploadFilesWorkflow: jest.fn() }))
jest.mock("../order-approval/order-approval", () => ({ ORDER_DESK_EMAIL: "desk@example.com" }))
jest.mock("../../modules/order-approval", () => ({ ORDER_APPROVAL_MODULE: "orderApproval" }))

import { claimWindow, validateClaimInput, CLAIM_MAX_PHOTOS } from "../delivery-claim"
import {
  isMadeToOrderLine,
  madeToOrderTermsRecord,
  MADE_TO_ORDER_TERMS_KEY,
  needsMadeToOrderTerms,
  readMadeToOrderTerms,
} from "../made-to-order-terms"

const DAY = 24 * 60 * 60 * 1000

describe("made-to-order terms (#2732)", () => {
  it("a design line or a made-to-spec line is made to order; stock is not", () => {
    expect(isMadeToOrderLine({ metadata: { design_id: "des_1" } })).toBe(true)
    expect(isMadeToOrderLine({ metadata: { made_to_spec: { color_name: "Indigo" } } })).toBe(true)
    expect(isMadeToOrderLine({ metadata: {} })).toBe(false)
    expect(isMadeToOrderLine({})).toBe(false)
  })

  it("asks only when at least one line is made to order", () => {
    expect(needsMadeToOrderTerms([{ metadata: {} }, { metadata: { design_id: "d" } }])).toBe(true)
    expect(needsMadeToOrderTerms([{ metadata: {} }])).toBe(false)
    expect(needsMadeToOrderTerms([])).toBe(false)
    expect(needsMadeToOrderTerms(null)).toBe(false)
  })

  it("records a server timestamp and reads it back; anything else reads as not accepted", () => {
    const now = new Date("2026-12-09T10:00:00Z")
    const rec = madeToOrderTermsRecord(now)
    expect(rec.accepted_at).toBe("2026-12-09T10:00:00.000Z")
    expect(readMadeToOrderTerms({ [MADE_TO_ORDER_TERMS_KEY]: rec })).toEqual(rec)
    expect(readMadeToOrderTerms({ [MADE_TO_ORDER_TERMS_KEY]: { accepted: "yes" } })).toBeNull()
    expect(readMadeToOrderTerms(null)).toBeNull()
  })
})

describe("delivery claim window (#2732)", () => {
  const now = new Date("2026-12-09T10:00:00Z")

  it("is closed before delivery", () => {
    const w = claimWindow({ fulfillments: [{ delivered_at: null }] }, now)
    expect(w.open).toBe(false)
    expect(w.reason).toMatch(/not been delivered/)
  })

  it("is open for 7 days after the latest delivery, then closes", () => {
    const delivered = new Date(now.getTime() - 6 * DAY).toISOString()
    expect(claimWindow({ fulfillments: [{ delivered_at: delivered }] }, now).open).toBe(true)
    const old = new Date(now.getTime() - 8 * DAY).toISOString()
    const w = claimWindow({ fulfillments: [{ delivered_at: old }] }, now)
    expect(w.open).toBe(false)
    expect(w.reason).toMatch(/7 days/)
  })

  it("a later parcel reopens the window; a cancelled fulfillment does not count", () => {
    const old = new Date(now.getTime() - 20 * DAY).toISOString()
    const recent = new Date(now.getTime() - 1 * DAY).toISOString()
    expect(claimWindow({ fulfillments: [{ delivered_at: old }, { delivered_at: recent }] }, now).delivered_at).toBe(recent)
    const w = claimWindow({ fulfillments: [{ delivered_at: old }, { delivered_at: recent, canceled_at: recent }] }, now)
    expect(w.open).toBe(false)
  })
})

describe("delivery claim input (#2732)", () => {
  const ok = { kind: "transit_damage", description: "The box was crushed and the shawl is torn.", email: "Buyer@Example.com", photoCount: 2 }

  it("accepts a valid claim, matching the order email case-insensitively", () => {
    const r = validateClaimInput(ok, "buyer@example.com")
    expect(r).toEqual({ ok: true, kind: "transit_damage", description: ok.description, email: "buyer@example.com" })
  })

  it("refuses change of mind (no such kind), a wrong email, no photo, too many photos, too short", () => {
    expect(validateClaimInput({ ...ok, kind: "changed_mind" }, "buyer@example.com").ok).toBe(false)
    expect(validateClaimInput({ ...ok, email: "other@example.com" }, "buyer@example.com").ok).toBe(false)
    expect(validateClaimInput(ok, null).ok).toBe(false)
    expect(validateClaimInput({ ...ok, photoCount: 0 }, "buyer@example.com").ok).toBe(false)
    expect(validateClaimInput({ ...ok, photoCount: CLAIM_MAX_PHOTOS + 1 }, "buyer@example.com").ok).toBe(false)
    expect(validateClaimInput({ ...ok, description: "bad" }, "buyer@example.com").ok).toBe(false)
  })
})
