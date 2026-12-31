import { cartIdFromRecoveryData, orderPlacedSinceCart } from "../cart-recovery-guard"

function container(opts: { cart?: any; ordersBy?: (filters: any) => any[]; fail?: boolean }) {
  const calls: any[] = []
  const graph = jest.fn(async ({ entity, filters }: any) => {
    calls.push({ entity, filters })
    if (opts.fail) throw new Error("db down")
    if (entity === "cart") return { data: opts.cart ? [opts.cart] : [] }
    if (entity === "order") return { data: opts.ordersBy ? opts.ordersBy(filters) : [] }
    return { data: [] }
  })
  return {
    calls,
    c: {
      resolve: (k: string) =>
        k === "query" ? { graph } : { info: jest.fn(), warn: jest.fn() },
    },
  }
}

const cart = {
  id: "cart_A",
  created_at: "2026-12-03T09:00:00Z",
  email: "Jewelers.Kamala@example.com",
  customer_id: "cus_1",
}

describe("cart recovery guard", () => {
  it("reads the cart id from cart_id or the /r/cart link", () => {
    expect(cartIdFromRecoveryData({ cart_id: "cart_X" })).toBe("cart_X")
    expect(cartIdFromRecoveryData({ cart_url: "https://v3.jaalyantra.com/r/cart/cart_Y?x=1" })).toBe("cart_Y")
    expect(cartIdFromRecoveryData({ cart_url: "https://cicilabel.com/cart" })).toBeNull()
    expect(cartIdFromRecoveryData(null)).toBeNull()
  })

  it("finds an order placed since the cart by the same email (any case)", async () => {
    const { c, calls } = container({
      cart,
      ordersBy: (f) =>
        f.email?.includes("jewelers.kamala@example.com") && f.created_at.$gte === "2026-12-03T09:00:00.000Z"
          ? [{ id: "order_5024", display_id: 5024, canceled_at: null }]
          : [],
    })
    const r = await orderPlacedSinceCart(c, {
      to: "Jewelers.Kamala@example.com",
      data: { cart_url: "https://v3.jaalyantra.com/r/cart/cart_A" },
    })
    expect(r).toEqual({ order_id: "order_5024", display_id: 5024 })
    expect(calls[0]).toMatchObject({ entity: "cart", filters: { id: "cart_A" } })
  })

  it("finds it by customer when the order used another email", async () => {
    const { c } = container({
      cart,
      ordersBy: (f) => (f.customer_id?.includes("cus_1") ? [{ id: "order_9", display_id: 9 }] : []),
    })
    expect(await orderPlacedSinceCart(c, { to: cart.email, data: { cart_id: "cart_A" } })).toEqual({
      order_id: "order_9",
      display_id: 9,
    })
  })

  it("still sends when no order exists, or the only one was cancelled", async () => {
    const none = container({ cart, ordersBy: () => [] })
    expect(await orderPlacedSinceCart(none.c, { to: cart.email, data: { cart_id: "cart_A" } })).toBeNull()

    const cancelled = container({ cart, ordersBy: () => [{ id: "order_1", canceled_at: "2026-12-03T10:00:00Z" }] })
    expect(await orderPlacedSinceCart(cancelled.c, { to: cart.email, data: { cart_id: "cart_A" } })).toBeNull()
  })

  it("without a cart, looks back 8 days by email", async () => {
    const now = new Date("2026-12-10T00:00:00Z")
    const { c, calls } = container({ ordersBy: () => [] })
    await orderPlacedSinceCart(c, { to: "a@b.co", data: {}, now })
    const orderCall = calls.find((x) => x.entity === "order")
    expect(orderCall.filters.created_at.$gte).toBe("2026-12-02T00:00:00.000Z")
  })

  it("fails open: a lookup error never blocks the mail", async () => {
    const { c } = container({ fail: true })
    expect(await orderPlacedSinceCart(c, { to: "a@b.co", data: { cart_id: "cart_A" } })).toBeNull()
  })
})
