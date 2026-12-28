import { LEGACY_TO_PARTNER_STATUS } from "../dual-write-unified-order"

/**
 * #2304 — a cancelled inventory work order kept `in_progress` / `finished` /
 * `partial` on the sidecar, because `Cancelled` had no entry and the mirror
 * only writes a value it has. The partner's status section keys on it.
 */
describe("LEGACY_TO_PARTNER_STATUS", () => {
  it("says cancelled for a cancelled order", () => {
    expect(LEGACY_TO_PARTNER_STATUS.Cancelled).toBe("cancelled")
  })

  it("uses the same word a cancelled production run uses", () => {
    const { deriveRunPartnerStatus } = require("../../production-runs/lib/run-partner-status")
    expect(LEGACY_TO_PARTNER_STATUS.Cancelled).toBe(deriveRunPartnerStatus({ status: "cancelled" }))
  })

  it("still writes nothing for Pending: send-to-partner stamps assigned", () => {
    expect(LEGACY_TO_PARTNER_STATUS.Pending).toBeUndefined()
  })

  it("keeps the live vocabulary", () => {
    expect(LEGACY_TO_PARTNER_STATUS).toMatchObject({
      Processing: "in_progress",
      "Ready for Delivery": "in_progress",
      Shipped: "finished",
      Partial: "partial",
      Delivered: "completed",
    })
  })
})
