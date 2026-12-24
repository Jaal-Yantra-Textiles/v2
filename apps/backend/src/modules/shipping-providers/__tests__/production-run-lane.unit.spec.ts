import { buildTransferShipmentInput } from "../../../workflows/production-runs/lib/goods-transfer-shipment"
import { withLaneRouting } from "../lane-router"
import type { ShippingProviderClient } from "../provider-interface"
import { laneForShipment } from "../shipment-lane"

/**
 * #2949 — a production run's goods transfer ("Send onwards") is B2B whatever it
 * weighs (founder, 2026-12-24: "apply b2b on runs regardless of weight"), the
 * same as an inventory order. Made-up values; fake clients only.
 */
describe("laneForShipment — production-run transfers", () => {
  it("a 1 kg run transfer is B2B, decided by its kind", () => {
    const info = laneForShipment({ weight_grams: 1000, shipment_kind: "production_run_transfer" }, {})
    expect(info.lane).toBe("b2b")
    expect(info.decided_by).toBe("production_run_transfer")
    expect(info.chargeable_kg).toBe(1)
  })

  it("a run transfer with no weight is still B2B", () => {
    expect(laneForShipment({ shipment_kind: "production_run_transfer" }, {}).lane).toBe("b2b")
  })

  it("a 1 kg parcel of no kind stays retail", () => {
    expect(laneForShipment({ weight_grams: 1000 }, {}).lane).toBe("b2c")
  })
})

const fake = (name: string) => {
  const calls: string[] = []
  const client: any = {
    carrier: "dtdc",
    calls,
    getRates: async () => {
      calls.push("getRates")
      return [{ amount: 1, currency_code: "inr", courier_name: name }]
    },
    createShipment: async () => {
      calls.push("createShipment")
      return { carrier: "dtdc", awb: `${name}-awb`, tracking_number: `${name}-awb` }
    },
    getLabel: async () => ({}),
    track: async () => ({ carrier: "dtdc", awb: "x", current_status: "Booked", events: [] }),
    cancelShipment: async () => ({ success: true }),
  }
  return client as ShippingProviderClient & { calls: string[] }
}

const run = {
  id: "prod_run_1",
  design_id: "design_9",
  quantity: 4,
  produced_quantity: 4,
  partner_cost_estimate: 800,
  cost_type: "total",
  snapshot: { design_name: "Test Scarf" },
}
const ADDRESS = {
  first_name: "Finishing Unit",
  address_1: "9 Loom Street",
  city: "Bhuj",
  province: "GJ",
  postal_code: "370001",
  country_code: "in",
  phone: "+919800000000",
}

/** The parcel exactly as the "Send onwards" workflow builds it. */
const runParcel = (weightGrams?: number) =>
  buildTransferShipmentInput(run, {
    pickupLocationName: "weaver-bhuj",
    destinationAddress: ADDRESS,
    weightGrams,
    transferId: "gtrf_1",
  })

describe("withLaneRouting — production-run transfers", () => {
  const setup = (opts: { routingEnabled?: boolean; b2b?: boolean } = {}) => {
    const b2c = fake("b2c")
    const b2b = fake("b2b")
    const routed = withLaneRouting(b2c, {
      label: "DTDC",
      b2b: opts.b2b === false ? null : b2b,
      b2bUnavailableReason: "The DTDC B2B account is not set up (missing DTDC_B2B_API_KEY).",
      routingEnabled: opts.routingEnabled !== false,
      env: {},
    })
    return { b2c, b2b, routed }
  }

  it("the transfer parcel is marked as a run transfer", () => {
    expect(runParcel().shipment_kind).toBe("production_run_transfer")
  })

  it("books a light run transfer on the B2B account and stamps the booking", async () => {
    const { b2c, b2b, routed } = setup()
    const result = await routed.createShipment(runParcel(800))
    expect(b2b.calls).toEqual(["createShipment"])
    expect(b2c.calls).toEqual([])
    expect(result.provider_refs).toMatchObject({ carrier_lane: "b2b" })
  })

  it("quotes a run transfer on the B2B account too, so quote and booking agree", async () => {
    const { b2c, b2b, routed } = setup()
    const p = runParcel(800)
    await routed.getRates!({
      origin_pincode: "110001",
      destination_pincode: "370001",
      weight_grams: p.weight_grams,
      shipment_kind: p.shipment_kind,
    })
    expect(b2b.calls).toEqual(["getRates"])
    expect(b2c.calls).toEqual([])
  })

  it("refuses with the reason when the B2B account is missing; never books retail", async () => {
    const { b2c, routed } = setup({ b2b: false })
    const attempt = routed.createShipment(runParcel(800))
    await expect(attempt).rejects.toThrow("Production-run goods go B2B, whatever the weight.")
    await expect(attempt).rejects.toThrow("missing DTDC_B2B_API_KEY")
    await expect(attempt).rejects.toThrow("not sent on the retail account")
    expect(b2c.calls).toEqual([])
  })

  it("stays on the retail account while CARRIER_B2B_ROUTING is off", async () => {
    const { b2c, b2b, routed } = setup({ routingEnabled: false })
    await routed.createShipment(runParcel(800))
    expect(b2c.calls).toEqual(["createShipment"])
    expect(b2b.calls).toEqual([])
  })
})
