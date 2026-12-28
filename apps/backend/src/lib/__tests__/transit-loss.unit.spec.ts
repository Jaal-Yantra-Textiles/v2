import {
  handedOverOnTransfer,
  isCourierTransfer,
  planTransitLoss,
  runHandedOverQuantity,
  shipmentInsured,
} from "../transit-loss"

describe("transit loss (founder, 2026-12-28)", () => {
  it("the maker handed over what the transfer carried, by courier or by hand", () => {
    expect(isCourierTransfer({ shipment_id: "ship_1" })).toBe(true)
    expect(isCourierTransfer({ shipment_id: null })).toBe(false)
    expect(handedOverOnTransfer({ id: "a", shipment_id: "ship_1", quantity: 6, received_quantity: 5 })).toBe(6)
    expect(handedOverOnTransfer({ id: "b", shipment_id: null, quantity: 6, received_quantity: 5 })).toBe(6)
    expect(handedOverOnTransfer({ id: "c", shipment_id: null, quantity: null, received_quantity: 5 })).toBe(5)
  })

  it("sums delivered transfers only, capped at ordered", () => {
    const t = [
      { id: "1", status: "delivered", shipment_id: "s", quantity: 4, received_quantity: 3 },
      { id: "2", status: "delivered", shipment_id: null, quantity: 3, received_quantity: 3 },
      { id: "3", status: "in_transit", shipment_id: "s", quantity: 5, received_quantity: null },
    ]
    expect(runHandedOverQuantity(t, 10)).toBe(7)
    expect(runHandedOverQuantity(t, 6)).toBe(6)
    expect(runHandedOverQuantity(t, null)).toBe(7)
  })

  it("reads insurance from the booking", () => {
    expect(shipmentInsured({ insured: true })).toBe(true)
    expect(shipmentInsured({ insurance_value: 4800 })).toBe(true)
    expect(shipmentInsured({ insured: "true" })).toBe(false)
    expect(shipmentInsured(null)).toBe(false)
  })

  it("plans 1 lost at ₹800: insured opens a claim, uninsured is JYT's", () => {
    expect(planTransitLoss({ shipped: 6, received: 5, unit_value: 800, insured: true })).toEqual({
      pieces_lost: 1,
      unit_value: 800,
      amount: 800,
      status: "claim_open",
      absorbed_by_jyt_amount: null,
    })
    expect(planTransitLoss({ shipped: 6, received: 5, unit_value: 800, insured: false })).toMatchObject({
      status: "absorbed_by_jyt",
      absorbed_by_jyt_amount: 800,
    })
    expect(planTransitLoss({ shipped: 6, received: 6, unit_value: 800, insured: false })).toBeNull()
    expect(planTransitLoss({ shipped: 5, received: 6, unit_value: 800, insured: false })).toBeNull()
    expect(planTransitLoss({ shipped: 9, received: 7, unit_value: 1111.11, insured: false })?.amount).toBe(2222.22)
  })
})

import { countInProblem } from "../../workflows/production-runs/receive-goods-transfer"

describe("count-in limits (#3103 round 2)", () => {
  it("refuses more than the transfer carried", () => {
    expect(countInProblem({ shipped: 4, counted: 40, earlier_from_same_origin: 0, made: 6, ordered: 6 })).toMatch(/carried 4/)
    expect(countInProblem({ shipped: 4, counted: 4, earlier_from_same_origin: 0, made: 6, ordered: 6 })).toBeNull()
  })
  it("refuses more than the run made, across transfers from the same place", () => {
    expect(countInProblem({ shipped: 6, counted: 6, earlier_from_same_origin: 6, made: 6, ordered: 6 })).toMatch(/made 6/)
    expect(countInProblem({ shipped: 6, counted: 3, earlier_from_same_origin: 3, made: 6, ordered: 6 })).toBeNull()
    // Nothing recorded made yet: ordered is the cap.
    expect(countInProblem({ shipped: 6, counted: 6, earlier_from_same_origin: 1, made: null, ordered: 6 })).toMatch(/made 6/)
    // A fewer count than shipped is fine.
    expect(countInProblem({ shipped: 6, counted: 5, earlier_from_same_origin: 0, made: 6, ordered: 6 })).toBeNull()
  })
})

import { transferInsurance } from "../../workflows/production-runs/create-production-run-transfer"

describe("transit insurance: off by default, the producer may ask (founder, 2026-12-28)", () => {
  it("is off unless asked for, on the booking or the job", () => {
    expect(transferInsurance({ carrier: "delhivery" })).toBe(false)
    expect(transferInsurance({ carrier: "delhivery", run_default: true })).toBe(true)
    expect(transferInsurance({ carrier: "delhivery", asked: true })).toBe(true)
    expect(transferInsurance({ carrier: "delhivery", asked: false, run_default: true })).toBe(false)
  })
  it("refuses a carrier that cannot insure, never books silently uninsured", () => {
    expect(() => transferInsurance({ carrier: "shiprocket", asked: true })).toThrow(/only Delhivery/)
    expect(() => transferInsurance({ carrier: "dtdc", run_default: true })).toThrow(/asks for insured transit/)
    expect(transferInsurance({ carrier: "dtdc", run_default: true, asked: false })).toBe(false)
  })
  it("by hand: refused when asked for explicitly; a job's preference still allows hand delivery", () => {
    expect(() => transferInsurance({ asked: true })).toThrow(/needs a courier booking/)
    expect(transferInsurance({ run_default: true })).toBe(false)
  })
})
