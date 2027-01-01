import { isCallerFault } from "../caller-fault"
import { checkoutHoldsMoney } from "../checkout-after-edit"
import {
  checkDesignQuantities,
  checkLineQuantity,
  designLineQuantity,
  DesignQuantitiesSchema,
  MAX_DESIGN_LINE_QUANTITY,
} from "../line-quantity"

describe("a design line's quantity", () => {
  it("takes a whole number of pieces from 1 to the cap", () => {
    expect(checkLineQuantity(1)).toEqual({ ok: true, quantity: 1 })
    expect(checkLineQuantity(6)).toEqual({ ok: true, quantity: 6 })
    expect(checkLineQuantity(MAX_DESIGN_LINE_QUANTITY)).toEqual({
      ok: true,
      quantity: MAX_DESIGN_LINE_QUANTITY,
    })
  })

  it.each([
    ["zero", 0],
    ["a negative", -3],
    ["a fraction", 1.5],
    ["one over the cap", MAX_DESIGN_LINE_QUANTITY + 1],
    ["a huge number", 1e12],
    ["NaN", NaN],
    ["Infinity", Infinity],
    ["a numeric string", "6"],
    ["an empty string", ""],
    ["null", null],
    ["undefined", undefined],
    ["true", true],
    ["an array", [6]],
    ["an object", { n: 6 }],
  ])("refuses %s, never rounding or coercing it", (_label, raw) => {
    const out = checkLineQuantity(raw)
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.message).toMatch(/whole number from 1 to 10000/)
  })

  it("names the field it refused", () => {
    const out = checkLineQuantity(0, "quantities[01FAKEDESIGN]")
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.message).toMatch(/^quantities\[01FAKEDESIGN\] must be/)
  })
})

describe("quantities for added designs", () => {
  const added = ["01FAKEA", "01FAKEB"]

  it("is empty when nothing is given", () => {
    expect(checkDesignQuantities(undefined, added)).toEqual({ ok: true, quantities: {} })
    expect(checkDesignQuantities(null, added)).toEqual({ ok: true, quantities: {} })
  })

  it("keeps each checked quantity", () => {
    expect(checkDesignQuantities({ "01FAKEA": 6 }, added)).toEqual({
      ok: true,
      quantities: { "01FAKEA": 6 },
    })
  })

  it("refuses a design that is not being added", () => {
    const out = checkDesignQuantities({ "01FAKEZ": 6 }, added)
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.message).toMatch(/not one of the designs being added/)
  })

  it.each([[0], [1.5], ["6"], [null], [99999]])("refuses a bad value %p", (bad) => {
    expect(checkDesignQuantities({ "01FAKEA": bad }, added).ok).toBe(false)
  })

  it.each([["a list", [6]], ["a string", "6"], ["a number", 6]])(
    "refuses %s in place of the object",
    (_l, raw) => {
      expect(checkDesignQuantities(raw, added).ok).toBe(false)
    }
  )

  it("writes one piece for a design with no quantity, or a bad one", () => {
    expect(designLineQuantity({ "01FAKEA": 6 }, "01FAKEA")).toBe(6)
    expect(designLineQuantity({ "01FAKEA": 6 }, "01FAKEB")).toBe(1)
    expect(designLineQuantity(undefined, "01FAKEA")).toBe(1)
    expect(designLineQuantity({ "01FAKEA": 0 }, "01FAKEA")).toBe(1)
    expect(designLineQuantity({ "01FAKEA": undefined as any }, "01FAKEA")).toBe(1)
  })

  it("has the same bounds at the door (zod)", () => {
    expect(DesignQuantitiesSchema.safeParse({ a: 6 }).success).toBe(true)
    expect(DesignQuantitiesSchema.safeParse({ a: MAX_DESIGN_LINE_QUANTITY }).success).toBe(true)
    for (const bad of [0, 1.5, "6", null, MAX_DESIGN_LINE_QUANTITY + 1]) {
      expect(DesignQuantitiesSchema.safeParse({ a: bad }).success).toBe(false)
    }
  })
})

describe("does the buyer's open payment request hold money", () => {
  it("does not when there is none, or only an unpaid session", () => {
    expect(checkoutHoldsMoney(null)).toBe(false)
    expect(checkoutHoldsMoney({ id: "01FAKEPC" })).toBe(false)
    expect(
      checkoutHoldsMoney({
        id: "01FAKEPC",
        payments: [],
        payment_sessions: [{ id: "01FAKEPS", status: "pending" }],
      })
    ).toBe(false)
  })

  it("does once a payment exists", () => {
    expect(checkoutHoldsMoney({ id: "01FAKEPC", payments: [{ id: "01FAKEPAY" }] })).toBe(true)
  })

  it.each(["authorized", "captured"])("does when a session is %s", (status) => {
    expect(
      checkoutHoldsMoney({ id: "01FAKEPC", payment_sessions: [{ id: "01FAKEPS", status }] })
    ).toBe(true)
  })
})

describe("an error that is the caller's to fix", () => {
  it("is recognised as a plain copy, the way a workflow step hands it back", () => {
    expect(isCallerFault({ type: "invalid_data", message: "Pick the design." })).toBe(true)
    expect(isCallerFault({ type: "not_allowed", message: "No." })).toBe(true)
  })

  it("is recognised as a real Error too", () => {
    const e: any = new Error("Pick the design.")
    e.type = "invalid_data"
    expect(isCallerFault(e)).toBe(true)
  })

  it.each([
    ["a plain Error", new Error("boom")],
    ["a database error", { type: "database_error", message: "x" }],
    ["an unexpected state", { type: "unexpected_state", message: "x" }],
    ["no message", { type: "invalid_data", message: "  " }],
    ["null", null],
    ["a string", "invalid_data"],
  ])("leaves %s as a server fault", (_l, e) => {
    expect(isCallerFault(e)).toBe(false)
  })
})
