import { describe, expect, it } from "vitest"

import { actionFromQuery, orderLinkClosedWhy, orderLinkStatus } from "./order-link"

const can = (confirm: boolean, cancel: boolean, ship: boolean) => ({ confirm, cancel, ship })

describe("the no-sign-in order page", () => {
  it("opens on the email button's choice, and on nothing for anything else", () => {
    expect(actionFromQuery("?action=confirm")).toBe("confirm")
    expect(actionFromQuery("?action=cancel")).toBe("cancel")
    expect(actionFromQuery("?x=1&action=ship")).toBe("ship")
    for (const q of ["", "?action=", "?action=delete", "?action=CONFIRM", "?confirm=1"]) expect(actionFromQuery(q)).toBeNull()
  })

  it("says the order's state in plain words", () => {
    expect(orderLinkStatus("Pending").label).toBe("Waiting for you to confirm")
    expect(orderLinkStatus("Processing").label).toBe("Confirmed")
    expect(orderLinkStatus("Ready for Delivery").label).toBe("Confirmed")
    expect(orderLinkStatus("Shipped").label).toBe("Sent")
    expect(orderLinkStatus("Cancelled")).toEqual({ label: "Cancelled", color: "red" })
    expect(orderLinkStatus("Something new").label).toBe("Something new")
  })

  it("says why a choice is closed", () => {
    expect(orderLinkClosedWhy("confirm", { status: "Pending", can: can(true, true, false) })).toBeNull()
    expect(orderLinkClosedWhy("ship", { status: "Pending", can: can(true, true, false) })).toBe("Please confirm the order first.")
    expect(orderLinkClosedWhy("confirm", { status: "Processing", can: can(false, false, true) })).toBe("This order is already confirmed.")
    expect(orderLinkClosedWhy("cancel", { status: "Processing", can: can(false, false, true) })).toContain("cannot be cancelled here")
    expect(orderLinkClosedWhy("ship", { status: "Delivered", can: can(false, false, false) })).toBe("This order has already been delivered.")
    for (const a of ["confirm", "cancel", "ship"] as const) {
      expect(orderLinkClosedWhy(a, { status: "Cancelled", can: can(false, false, false) })).toBe("This order is cancelled.")
    }
  })
})
