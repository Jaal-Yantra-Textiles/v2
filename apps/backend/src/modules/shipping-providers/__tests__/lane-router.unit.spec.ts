import { MedusaError } from "@medusajs/framework/utils"

import { withLaneRouting } from "../lane-router"
import type { ShippingProviderClient } from "../provider-interface"

/** A recording fake carrier client. */
const fake = (name: string, extra: Partial<ShippingProviderClient> = {}) => {
  const calls: string[] = []
  const client: any = {
    carrier: "delhivery",
    calls,
    checkPinCode: async () => {
      calls.push("checkPinCode")
      return { serviceable: true, account: name }
    },
    getRates: async () => {
      calls.push("getRates")
      return [{ amount: name === "b2b" ? 700 : 90, currency_code: "inr", courier_name: name }]
    },
    createShipment: async () => {
      calls.push("createShipment")
      return { carrier: "delhivery", awb: `${name}-awb`, tracking_number: `${name}-awb`, provider_refs: { own: name } }
    },
    getLabel: async () => {
      calls.push("getLabel")
      return { label_url: `https://example.invalid/${name}.pdf` }
    },
    track: async () => {
      calls.push("track")
      return { carrier: "delhivery", awb: "x", current_status: "In Transit", events: [{} as any] }
    },
    cancelShipment: async () => {
      calls.push("cancelShipment")
      return { success: true }
    },
    schedulePickup: async () => {
      calls.push("schedulePickup")
      return { scheduled_date: "2026-01-02" }
    },
    ...extra,
  }
  return client as ShippingProviderClient & { calls: string[] }
}

const parcel = (weight_grams: number) =>
  ({
    reference_id: "ref",
    payment_mode: "prepaid",
    pickup_location_name: "WH",
    to: {} as any,
    items: [],
    weight_grams,
  }) as any

const rateQuery = (weight_grams: number) => ({
  origin_pincode: "110001",
  destination_pincode: "400001",
  weight_grams,
})

describe("withLaneRouting — routing on, B2B account set up", () => {
  const setup = () => {
    const b2c = fake("b2c")
    const b2b = fake("b2b")
    const routed = withLaneRouting(b2c, { label: "Delhivery", b2b, routingEnabled: true, env: {} })
    return { b2c, b2b, routed }
  }

  it("books exactly 10 kg on the retail account, unchanged", async () => {
    const { b2c, b2b, routed } = setup()
    const result = await routed.createShipment(parcel(10000))
    expect(b2c.calls).toEqual(["createShipment"])
    expect(b2b.calls).toEqual([])
    // Not stamped: a B2C booking's record is exactly what it was before.
    expect(result.provider_refs).toEqual({ own: "b2c" })
  })

  it("books 10.01 kg on the B2B account and stamps the booking", async () => {
    const { b2c, b2b, routed } = setup()
    const result = await routed.createShipment(parcel(10010))
    expect(b2b.calls).toEqual(["createShipment"])
    expect(b2c.calls).toEqual([])
    expect(result.awb).toBe("b2b-awb")
    expect(result.provider_refs).toEqual({ own: "b2b", carrier_lane: "b2b", chargeable_kg: 10.01 })
  })

  it("quotes and books the same parcel on the same account", async () => {
    for (const grams of [500, 10000, 10010, 25000]) {
      const { b2c, b2b, routed } = setup()
      await routed.getRates!(rateQuery(grams))
      await routed.createShipment(parcel(grams))
      const used = b2b.calls.length ? b2b : b2c
      const unused = b2b.calls.length ? b2c : b2b
      expect(used.calls).toEqual(["getRates", "createShipment"])
      expect(unused.calls).toEqual([])
    }
  })

  it("sends a bulky light box B2B for both the quote and the booking", async () => {
    const { b2b, routed } = setup()
    const dimensions_cm = { length: 60, width: 50, height: 40 }
    const [rate] = await routed.getRates!({ ...rateQuery(3000), dimensions_cm })
    await routed.createShipment({ ...parcel(3000), dimensions_cm })
    expect(rate.courier_name).toBe("b2b")
    expect(b2b.calls).toEqual(["getRates", "createShipment"])
  })

  it("follows the booking's stamp for label, cancel, pickup and tracking", async () => {
    const { b2c, b2b, routed } = setup()
    const ref = { awb: "900000001", provider_refs: { carrier_lane: "b2b" } }
    await routed.getLabel(ref)
    await routed.cancelShipment(ref)
    await routed.track(ref)
    await routed.schedulePickup!({ pickup_location_name: "WH", ref })
    expect(b2b.calls).toEqual(["getLabel", "cancelShipment", "track", "schedulePickup"])
    expect(b2c.calls).toEqual([])
  })

  it("keeps unstamped bookings on the retail account for anything that writes", async () => {
    const { b2c, b2b, routed } = setup()
    const ref = { awb: "12345678901234", provider_refs: { waybill: "12345678901234" } }
    await routed.getLabel(ref)
    await routed.cancelShipment(ref)
    await routed.schedulePickup!({ pickup_location_name: "WH", ref })
    expect(b2c.calls).toEqual(["getLabel", "cancelShipment", "schedulePickup"])
    expect(b2b.calls).toEqual([])
  })

  it("passes carrier-specific extras straight to the B2C adapter", async () => {
    const { b2c, routed } = setup()
    expect(await (routed as any).checkPinCode("110001")).toEqual({ serviceable: true, account: "b2c" })
    expect(routed.carrier).toBe("delhivery")
    expect(b2c.calls).toEqual(["checkPinCode"])
  })
})

describe("withLaneRouting — tracking with only an AWB", () => {
  it("returns the retail answer when retail knows the parcel", async () => {
    const b2c = fake("b2c")
    const b2b = fake("b2b")
    const routed = withLaneRouting(b2c, { label: "DTDC", b2b, routingEnabled: false, env: {} })
    await routed.track({ awb: "A1" })
    expect(b2c.calls).toEqual(["track"])
    expect(b2b.calls).toEqual([])
  })

  it("asks the B2B account when retail does not know it", async () => {
    const b2c = fake("b2c", {
      track: async () => ({ carrier: "dtdc", awb: "A1", current_status: "Unknown", events: [] }),
    })
    const b2b = fake("b2b", {
      track: async () => ({ carrier: "dtdc", awb: "A1", current_status: "Delivered", events: [] }),
    })
    const routed = withLaneRouting(b2c, { label: "DTDC", b2b, routingEnabled: false, env: {} })
    expect((await routed.track({ awb: "A1" })).current_status).toBe("Delivered")
  })

  it("asks the B2B account when retail throws, and rethrows if neither knows", async () => {
    const boom = async () => {
      throw new Error("retail: not found")
    }
    const found = withLaneRouting(fake("b2c", { track: boom }), {
      label: "DTDC",
      b2b: fake("b2b"),
      routingEnabled: false,
      env: {},
    })
    expect((await found.track({ awb: "A1" })).current_status).toBe("In Transit")

    const lost = withLaneRouting(fake("b2c", { track: boom }), {
      label: "DTDC",
      b2b: fake("b2b", { track: boom }),
      routingEnabled: false,
      env: {},
    })
    await expect(lost.track({ awb: "A1" })).rejects.toThrow("retail: not found")
  })
})

describe("withLaneRouting — B2B account missing", () => {
  const reason = "The Delhivery B2B account is not set up (missing DELHIVERY_B2B_PASSWORD)."
  const setup = () => {
    const b2c = fake("b2c")
    const routed = withLaneRouting(b2c, {
      label: "Delhivery",
      b2b: null,
      b2bUnavailableReason: reason,
      routingEnabled: true,
      env: {},
    })
    return { b2c, routed }
  }

  it("refuses a heavy booking with the reason and never touches the retail account", async () => {
    const { b2c, routed } = setup()
    const attempt = routed.createShipment(parcel(15000))
    await expect(attempt).rejects.toThrow(MedusaError)
    await expect(attempt).rejects.toThrow(reason)
    await expect(attempt).rejects.toThrow("15 kg chargeable")
    expect(b2c.calls).toEqual([])
  })

  it("refuses a heavy quote the same way", async () => {
    const { b2c, routed } = setup()
    await expect(routed.getRates!(rateQuery(15000))).rejects.toThrow(reason)
    expect(b2c.calls).toEqual([])
  })

  it("still books and quotes a light parcel as before", async () => {
    const { b2c, routed } = setup()
    await routed.getRates!(rateQuery(2000))
    await routed.createShipment(parcel(2000))
    expect(b2c.calls).toEqual(["getRates", "createShipment"])
  })

  it("refuses to cancel a B2B booking on the retail account", async () => {
    const { b2c, routed } = setup()
    await expect(
      routed.cancelShipment({ awb: "900000001", provider_refs: { carrier_lane: "b2b" } })
    ).rejects.toThrow("made on the B2B account")
    expect(b2c.calls).toEqual([])
  })
})

describe("withLaneRouting — routing off", () => {
  it("books a heavy parcel on the retail account, as today", async () => {
    const b2c = fake("b2c")
    const b2b = fake("b2b")
    const routed = withLaneRouting(b2c, { label: "Delhivery", b2b, routingEnabled: false, env: {} })
    const result = await routed.createShipment(parcel(30000))
    await routed.getRates!(rateQuery(30000))
    expect(b2c.calls).toEqual(["createShipment", "getRates"])
    expect(b2b.calls).toEqual([])
    expect(result.provider_refs).toEqual({ own: "b2c" })
  })

  it("still serves an existing B2B booking from the B2B account", async () => {
    const b2c = fake("b2c")
    const b2b = fake("b2b")
    const routed = withLaneRouting(b2c, { label: "Delhivery", b2b, routingEnabled: false, env: {} })
    await routed.track({ awb: "900000001", provider_refs: { carrier_lane: "b2b" } })
    expect(b2b.calls).toEqual(["track"])
  })
})

describe("withLaneRouting — a carrier with no rate API (DTDC)", () => {
  it("does not grow a getRates method", () => {
    const b2c = fake("b2c", { getRates: undefined, schedulePickup: undefined })
    const b2b = fake("b2b", { getRates: undefined, schedulePickup: undefined })
    const routed = withLaneRouting(b2c, { label: "DTDC", b2b, routingEnabled: true, env: {} })
    expect(routed.getRates).toBeUndefined()
    expect(routed.schedulePickup).toBeUndefined()
  })
})
