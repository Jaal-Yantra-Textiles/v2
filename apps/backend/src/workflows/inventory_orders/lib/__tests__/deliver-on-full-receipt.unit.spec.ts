import { planDeliverOnFullReceipt } from "../deliver-on-full-receipt"

describe("planDeliverOnFullReceipt", () => {
  const full = [{ quantity: 10, received: 10 }]

  it("delivers a Shipped order whose lines are all counted (inv_order_01FAKE0164…: 10/10 m)", () => {
    expect(planDeliverOnFullReceipt({ status: "Shipped", lines: full })).toEqual({ deliver: true, from: "Shipped" })
  })

  it("also closes Partial and Processing once everything is counted", () => {
    expect(planDeliverOnFullReceipt({ status: "Partial", lines: full })).toEqual({ deliver: true, from: "Partial" })
    expect(planDeliverOnFullReceipt({ status: "Processing", lines: full })).toEqual({ deliver: true, from: "Processing" })
  })

  it("keeps a short count open", () => {
    const short = [{ quantity: 11.5, received: 11 }, { quantity: 31.6, received: 31.6 }]
    expect(planDeliverOnFullReceipt({ status: "Shipped", lines: short })).toMatchObject({ deliver: false })
  })

  it("accepts decimal metres within the receipt tolerance", () => {
    expect(planDeliverOnFullReceipt({ status: "Shipped", lines: [{ quantity: 5.7, received: 5.695 }] })).toMatchObject({ deliver: true })
  })

  it("never touches Pending, Cancelled or an already Delivered order", () => {
    for (const status of ["Pending", "Cancelled", "Delivered", null]) {
      expect(planDeliverOnFullReceipt({ status, lines: full })).toMatchObject({ deliver: false })
    }
  })
})
