import { resolveBuyerType } from "../../../lib/buyer-type"
import {
  buildTransferShipmentInput,
  transferShipmentKind,
} from "../../../workflows/production-runs/lib/goods-transfer-shipment"
import { buildSendToBuyer, buyerForPartner } from "../../../workflows/production-runs/lib/run-send-to"
import { laneForShipment } from "../shipment-lane"

/**
 * #2949 (founder 2026-12-25) — a run's goods sent straight to a CUSTOMER:
 * a business buyer goes B2B whatever it weighs; an individual (or a buyer
 * nobody typed) goes by the ordinary weight rule. To a location: B2B, as
 * before. Made-up values.
 */
const GST = "29ABCDE1234F1Z5"

const lane = (kind: ReturnType<typeof transferShipmentKind>, grams: number) =>
  laneForShipment({ weight_grams: grams, shipment_kind: kind }, {})

describe("transferShipmentKind + laneForShipment", () => {
  it("to a location: B2B whatever it weighs", () => {
    const kind = transferShipmentKind({ destinationKind: "location" })
    expect(kind).toBe("production_run_transfer")
    expect(lane(kind, 1000)).toMatchObject({ lane: "b2b", decided_by: "production_run_transfer" })
    // Left out = a location hop, as before this existed.
    expect(transferShipmentKind({})).toBe("production_run_transfer")
  })

  it("to a business customer: B2B whatever it weighs", () => {
    const kind = transferShipmentKind({ destinationKind: "customer", buyerType: "business" })
    expect(kind).toBe("production_run_transfer")
    expect(lane(kind, 500).lane).toBe("b2b")
  })

  it("to an individual customer: by weight", () => {
    const kind = transferShipmentKind({ destinationKind: "customer", buyerType: "individual" })
    expect(kind).toBeUndefined()
    expect(lane(kind, 2000)).toMatchObject({ lane: "b2c", decided_by: "weight" })
    expect(lane(kind, 12000)).toMatchObject({ lane: "b2b", decided_by: "weight" })
  })

  it("to a customer of unknown type: treated as individual (by weight)", () => {
    const unknown = resolveBuyerType({ metadata: {} }, null)
    const kind = transferShipmentKind({ destinationKind: "customer", buyerType: unknown.type })
    expect(kind).toBeUndefined()
    expect(transferShipmentKind({ destinationKind: "customer" })).toBeUndefined()
    expect(lane(kind, 2000).lane).toBe("b2c")
  })
})

describe("buildTransferShipmentInput — shipment_kind per destination", () => {
  const run = { id: "prod_run_1", quantity: 2, snapshot: { design_name: "Test Shawl" } }
  const destinationAddress = {
    first_name: "Test Buyer",
    address_1: "1 Test Lane",
    city: "Testpur",
    province: "HP",
    postal_code: "176215",
    phone: "9000000000",
  }
  it("carries the kind for a location or a business; none for an individual", () => {
    expect(buildTransferShipmentInput(run, { destinationAddress }).shipment_kind).toBe(
      "production_run_transfer"
    )
    expect(
      buildTransferShipmentInput(run, {
        destinationAddress,
        destinationKind: "customer",
        buyerType: "business",
      }).shipment_kind
    ).toBe("production_run_transfer")
    const individual = buildTransferShipmentInput(run, {
      destinationAddress,
      destinationKind: "customer",
      buyerType: "individual",
    })
    expect("shipment_kind" in individual).toBe(false)
  })
})

describe("send-to buyer view", () => {
  const customerRun = { send_to_kind: "customer" as const, send_to_order_id: "order_1" }
  const order = {
    metadata: { customer_type: "business", company_name: "Acme Textiles", gstin: GST },
    customer: { metadata: {} },
  }

  it("a business buyer reads as B2B; staff see the GSTIN", () => {
    expect(buildSendToBuyer(customerRun, order)).toEqual({
      type: "business",
      source: "order",
      company_name: "Acme Textiles",
      gstin: GST,
      lane: "b2b",
    })
  })

  it("a partner sees only whether a GSTIN is on file, never the number", () => {
    const view = buyerForPartner(buildSendToBuyer(customerRun, order))
    expect(view).toEqual({
      type: "business",
      company_name: "Acme Textiles",
      gstin_on_file: true,
      lane: "b2b",
    })
    expect(JSON.stringify(view)).not.toContain(GST)
  })

  it("an untyped buyer reads as individual, by weight; a location run has no buyer", () => {
    expect(buildSendToBuyer(customerRun, { metadata: null, customer: null })).toMatchObject({
      type: "individual",
      lane: "by_weight",
    })
    expect(
      buildSendToBuyer({ send_to_kind: "location", send_to_location_id: "sloc_1" }, order)
    ).toBeNull()
    expect(buyerForPartner(null)).toBeNull()
  })
})
