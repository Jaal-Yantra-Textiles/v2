import {
  planDetachedFulfillmentData,
  planExternalAttachData,
  resolveExternalAwbNotify,
  resolveExternalTrackingUrl,
  type ExternalAttachment,
} from "../external-awb"

/**
 * The manual override: a waybill we did not book. No carrier API is involved in
 * either direction, so these two planners ARE the feature — everything else is
 * persistence.
 */

const ATTACHMENT: ExternalAttachment = {
  carrier: "dtdc",
  awb: "D1234567890",
  attached_at: "2026-08-14T08:00:00.000Z",
  attached_by: "ops@jaalyantra.com",
  notes: "booked at the DTDC counter, our portal was down",
}

describe("planExternalAttachData", () => {
  it("stamps the refs the label and tracking routes read", () => {
    const next = planExternalAttachData(null, {
      carrier: "dtdc",
      awb: "D1234567890",
      trackingUrl: "https://dtdc.in/track/D1234567890",
      attachment: ATTACHMENT,
    })
    expect(next.carrier).toBe("dtdc")
    expect(next.waybill).toBe("D1234567890")
    expect(next.tracking_number).toBe("D1234567890")
    expect(next.tracking_url).toBe("https://dtdc.in/track/D1234567890")
    expect(next.provider_refs).toEqual({ waybill: "D1234567890" })
  })

  it("marks the parcel external so the UI stops offering what we cannot do", () => {
    const next = planExternalAttachData(null, {
      carrier: "dtdc",
      awb: "D1234567890",
      attachment: ATTACHMENT,
    })
    // No label to regenerate and no rate to quote for a parcel we did not book.
    expect(next.external_attachment).toEqual(ATTACHMENT)
  })

  it("keeps unrelated fulfillment data", () => {
    const next = planExternalAttachData(
      { pickup_location_name: "DHM-Main", weight_grams: 500 },
      { carrier: "dtdc", awb: "D1", attachment: ATTACHMENT }
    )
    expect(next.pickup_location_name).toBe("DHM-Main")
    expect(next.weight_grams).toBe(500)
  })

  it("appends to the attachment history rather than replacing it", () => {
    const first = planExternalAttachData(null, {
      carrier: "dtdc",
      awb: "D1",
      attachment: { ...ATTACHMENT, awb: "D1" },
    })
    const second = planExternalAttachData(first, {
      carrier: "india post",
      awb: "IP2",
      attachment: { ...ATTACHMENT, carrier: "india post", awb: "IP2" },
    })
    expect(second.external_attachments).toHaveLength(2)
    expect(second.external_attachments[1].awb).toBe("IP2")
  })

  it("defaults the optional urls to empty rather than undefined", () => {
    const next = planExternalAttachData(null, {
      carrier: "dtdc",
      awb: "D1",
      attachment: ATTACHMENT,
    })
    expect(next.tracking_url).toBe("")
    expect(next.label_url).toBe("")
  })

  it("tolerates a corrupt history rather than throwing on it", () => {
    const next = planExternalAttachData(
      { external_attachments: "corrupted" as any },
      { carrier: "dtdc", awb: "D1", attachment: ATTACHMENT }
    )
    expect(next.external_attachments).toEqual([ATTACHMENT])
  })
})

describe("planDetachedFulfillmentData", () => {
  const RECORD = {
    awb: "D1234567890",
    carrier: "dtdc",
    detached_at: "2026-08-14T09:00:00.000Z",
    detached_by: "ops@jaalyantra.com",
    reason: "cancelled at the DTDC counter",
  }

  it("NULLS every ref — deleting does not survive the jsonb merge", () => {
    // The order 5003 lesson: `updateFulfillment` merges `data`, so a removed key
    // is re-supplied from the stored row and the fulfillment goes on
    // advertising a waybill nobody claims.
    const next = planDetachedFulfillmentData(
      {
        carrier: "dtdc",
        waybill: "D1234567890",
        tracking_number: "D1234567890",
        tracking_url: "https://dtdc.in/track",
        label_url: "https://label.pdf",
        shipment_id: "s1",
        sr_order_id: "sr1",
        provider_refs: { waybill: "D1234567890" },
        external_attachment: ATTACHMENT,
      },
      RECORD
    )
    for (const key of [
      "carrier",
      "waybill",
      "tracking_number",
      "tracking_url",
      "label_url",
      "shipment_id",
      "sr_order_id",
      "provider_refs",
      "external_attachment",
    ]) {
      expect(next).toHaveProperty(key)
      expect(next[key]).toBeNull()
    }
  })

  it("keeps the attachment history — the AWB is the handle for a courier invoice", () => {
    const attached = planExternalAttachData(null, {
      carrier: "dtdc",
      awb: "D1234567890",
      attachment: ATTACHMENT,
    })
    const next = planDetachedFulfillmentData(attached, RECORD)
    // A detach means "no longer ours to show", not "never happened".
    expect(next.external_attachments).toHaveLength(1)
    expect(next.detached_shipments).toEqual([RECORD])
  })

  it("appends so a second detach keeps the first", () => {
    const once = planDetachedFulfillmentData({ waybill: "A" }, RECORD)
    const twice = planDetachedFulfillmentData(
      { ...once, waybill: "B" },
      { ...RECORD, awb: "B" }
    )
    expect(twice.detached_shipments).toHaveLength(2)
  })

  it("keeps unrelated data and survives an empty fulfillment", () => {
    expect(
      planDetachedFulfillmentData({ pickup_location_name: "DHM" }, RECORD)
        .pickup_location_name
    ).toBe("DHM")
    expect(planDetachedFulfillmentData(null, RECORD).detached_shipments).toEqual([
      RECORD,
    ])
  })

  it("leaves the refs falsy, which is what every reader actually tests", () => {
    const next = planDetachedFulfillmentData({ waybill: "A", carrier: "dtdc" }, RECORD)
    expect(next.waybill).toBeFalsy()
    expect(next.carrier).toBeFalsy()
  })
})

describe("resolveExternalAwbNotify", () => {
  it("notifies by default — a shipped parcel tells its customer", () => {
    // This path was the ONLY one that silently differed. Order 5002's DTDC
    // waybill N40878729 shipped 2026-08-08 and its customer was never told.
    expect(resolveExternalAwbNotify({})).toBe(true)
    expect(resolveExternalAwbNotify(null)).toBe(true)
    expect(resolveExternalAwbNotify(undefined)).toBe(true)
  })

  it("notifies for a replacement waybill too — the promised fresh link", () => {
    // cancel-shipment promised a fresh link once the new courier collects.
    // Order 5003 is waiting on exactly this.
    expect(
      resolveExternalAwbNotify({
        cancelled_shipments: [{ carrier: "delhivery", awb: "41712510000092" }],
      })
    ).toBe(true)
  })

  it("lets the operator suppress it for a back-fill", () => {
    // The only legitimate silence: the customer already has the details.
    expect(resolveExternalAwbNotify({}, false)).toBe(false)
    expect(
      resolveExternalAwbNotify({ cancelled_shipments: [{ awb: "x" }] }, false)
    ).toBe(false)
    expect(resolveExternalAwbNotify({}, true)).toBe(true)
  })

  it("does not let corrupt jsonb change the answer", () => {
    // Same tolerance the planners already have: jsonb is not a schema.
    expect(
      resolveExternalAwbNotify({ cancelled_shipments: "not-an-array" as any })
    ).toBe(true)
    expect(resolveExternalAwbNotify({ cancelled_shipments: 3 as any })).toBe(
      true
    )
  })
})

describe("resolveExternalTrackingUrl", () => {
  const ORIGINAL = process.env.PUBLIC_TRACKING_BASE_URL
  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.PUBLIC_TRACKING_BASE_URL
    else process.env.PUBLIC_TRACKING_BASE_URL = ORIGINAL
  })
  beforeEach(() => {
    delete process.env.PUBLIC_TRACKING_BASE_URL
  })

  it("points DTDC at OUR tracking page — DTDC's own is CAPTCHA'd and 404s", () => {
    // Order 5002 shipped with an empty tracking_url and the customer got a bare
    // number. The operator remembering to paste a link is not a mechanism.
    expect(resolveExternalTrackingUrl("dtdc", "N40878729")).toBe(
      "https://cicilabel.com/track/N40878729"
    )
  })

  it("gives India Post a link too — it has no per-AWB page of its own", () => {
    expect(resolveExternalTrackingUrl("india_post", "EK123456789IN")).toBe(
      "https://cicilabel.com/track/EK123456789IN"
    )
    expect(resolveExternalTrackingUrl("India Post", "EK123456789IN")).toBe(
      "https://cicilabel.com/track/EK123456789IN"
    )
  })

  it("takes the base from PUBLIC_TRACKING_BASE_URL, trailing slash or not", () => {
    process.env.PUBLIC_TRACKING_BASE_URL = "https://track.cicilabel.com/track/"
    expect(resolveExternalTrackingUrl("dtdc", "N40878729")).toBe(
      "https://track.cicilabel.com/track/N40878729"
    )
  })

  it("matches the carrier case-insensitively, as an operator types it", () => {
    expect(resolveExternalTrackingUrl("DTDC", "N40878729")).toBe(
      "https://cicilabel.com/track/N40878729"
    )
    expect(resolveExternalTrackingUrl(" Dtdc ", "N40878729")).toBe(
      "https://cicilabel.com/track/N40878729"
    )
  })

  it("lets an operator-supplied url win — they hold the waybill", () => {
    expect(
      resolveExternalTrackingUrl("dtdc", "N40878729", "https://example.com/x")
    ).toBe("https://example.com/x")
  })

  it("returns empty for a carrier with no known pattern, or no AWB", () => {
    // "" is what every reader already treats as absent.
    expect(resolveExternalTrackingUrl("shree maruti", "SM2")).toBe("")
    expect(resolveExternalTrackingUrl("dtdc", "")).toBe("")
  })

  it("url-encodes the waybill", () => {
    expect(resolveExternalTrackingUrl("dtdc", "N 40/878")).toBe(
      "https://cicilabel.com/track/N%2040%2F878"
    )
  })
})
