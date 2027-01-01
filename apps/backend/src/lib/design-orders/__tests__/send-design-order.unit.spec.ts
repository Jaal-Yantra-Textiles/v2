import { readBuyerSends, RESEND_GUARD_MS, withBuyerSend } from "../send-buyer-sends"
import { decideSend } from "../send-design-order"
import { SendDesignOrderSchema } from "../../../api/admin/designs/orders/[lineItemId]/send/validators"

const now = new Date("2027-01-01T10:00:00.000Z")
const cart = { email: "buyer@example.com", completed_at: null, metadata: null }

describe("decideSend — may this design order go to its buyer", () => {
  it("goes to the attached buyer", () => {
    expect(decideSend({ cart, now })).toEqual({ ok: true, to: "buyer@example.com" })
  })

  it("accepts to_email only when it IS the buyer's, whatever the case", () => {
    expect(decideSend({ cart, now, toEmail: " Buyer@Example.com " })).toEqual({
      ok: true,
      to: "buyer@example.com",
    })
  })

  it("refuses any other address — an order is never redirected", () => {
    const out = decideSend({ cart, now, toEmail: "someone-else@example.com" })
    expect(out).toEqual(
      expect.objectContaining({ ok: false, reason: "to_email_mismatch", status: 400 })
    )
  })

  it.each([[null], [""], ["   "], [undefined]])("refuses when no buyer is attached (%p)", (email) => {
    const out = decideSend({ cart: { ...cart, email: email as any }, now })
    expect(out).toEqual(expect.objectContaining({ ok: false, reason: "no_buyer", status: 409 }))
    if (!out.ok) expect(out.message).toMatch(/Attach the customer first/)
  })

  it("refuses a to_email when nobody is attached, as no_buyer", () => {
    const out = decideSend({ cart: { ...cart, email: null }, now, toEmail: "x@example.com" })
    expect(out.ok === false && out.reason).toBe("no_buyer")
  })

  it("refuses a missing cart, a converted order and a cancelled one", () => {
    expect(decideSend({ cart: null, now })).toEqual(
      expect.objectContaining({ ok: false, reason: "no_cart", status: 404 })
    )
    expect(decideSend({ cart, now, hasLinkedOrder: true })).toEqual(
      expect.objectContaining({ ok: false, reason: "cart_completed", status: 409 })
    )
    expect(
      decideSend({ cart: { ...cart, metadata: { cancelled_at: "2026-12-30T00:00:00.000Z" } }, now })
    ).toEqual(expect.objectContaining({ ok: false, reason: "cancelled", status: 409 }))
  })

  it.each(["paid", "waived"])("refuses a deposit that is %s, pointing at the balance tools", (status) => {
    const out = decideSend({ cart, now, depositStatus: status })
    expect(out).toEqual(expect.objectContaining({ ok: false, reason: "deposit_paid", status: 409 }))
    if (!out.ok) expect(out.message).toMatch(/request_order_balance/)
  })

  it("allows an unpaid deposit", () => {
    expect(decideSend({ cart, now, depositStatus: "pending" }).ok).toBe(true)
  })

  it("refuses when the checkout already holds a payment", () => {
    expect(decideSend({ cart, now, checkoutHoldsMoney: true })).toEqual(
      expect.objectContaining({ ok: false, reason: "payment_received", status: 409 })
    )
  })

  it("refuses a second send inside two minutes, and allows it after", () => {
    const sentAt = (msAgo: number) => ({
      ...cart,
      metadata: {
        buyer_sends: [
          { at: new Date(now.getTime() - msAgo).toISOString(), by: "01FAKEUSER", to: "buyer@example.com" },
        ],
      },
    })
    expect(decideSend({ cart: sentAt(RESEND_GUARD_MS - 1000), now })).toEqual(
      expect.objectContaining({ ok: false, reason: "sent_recently", status: 429 })
    )
    expect(decideSend({ cart: sentAt(RESEND_GUARD_MS), now }).ok).toBe(true)
  })
})

describe("the record of sends on the cart", () => {
  it("reads nothing from a cart that was never sent, or from junk", () => {
    expect(readBuyerSends(null)).toEqual([])
    expect(readBuyerSends({ buyer_sends: "yes" })).toEqual([])
    expect(readBuyerSends({ buyer_sends: [null, { at: 1 }, { to: "a@example.com" }] })).toEqual([])
  })

  it("appends, keeping who sent it, and remembers the last 20", () => {
    let md: any = {}
    for (let i = 0; i < 25; i++) {
      md = { buyer_sends: withBuyerSend(md, { at: `2027-01-01T00:00:${String(i).padStart(2, "0")}.000Z`, by: "01FAKEUSER", to: "buyer@example.com" }) }
    }
    const sends = readBuyerSends(md)
    expect(sends).toHaveLength(20)
    expect(sends[0].at).toBe("2027-01-01T00:00:05.000Z")
    expect(sends[19]).toEqual({ at: "2027-01-01T00:00:24.000Z", by: "01FAKEUSER", to: "buyer@example.com" })
  })
})

describe("the send body", () => {
  it("takes nothing, a preview flag, or the buyer's email", () => {
    expect(SendDesignOrderSchema.safeParse({}).success).toBe(true)
    expect(SendDesignOrderSchema.safeParse({ preview: true }).success).toBe(true)
    expect(SendDesignOrderSchema.safeParse({ to_email: "buyer@example.com" }).success).toBe(true)
  })

  it.each([
    [{ preview: "true" }],
    [{ to_email: "not-an-email" }],
    [{ to_email: ["buyer@example.com"] }],
    [{ to: "buyer@example.com" }],
    [{ cc: "other@example.com" }],
  ])("refuses %p", (body) => {
    expect(SendDesignOrderSchema.safeParse(body).success).toBe(false)
  })
})
