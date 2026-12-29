import {
  assertActionOnOpenEdit,
  assertAddedItems,
  assertEditNumbers,
  assertOnOrder,
  assertOwnPromoCodes,
  assertShippingChangeKeepsBalance,
} from "../partner-order-edits"

/** A container whose `query.graph` answers per entity and records what it was asked. */
const container = (rows: Record<string, any[]>, schedule?: any) => {
  const asked: any[] = []
  return {
    asked,
    resolve: (key: string) => {
      if (key === "payment_schedule") return schedule
      return {
        graph: async (q: any) => {
          asked.push(q)
          // Outside a booted app a link has no entry point, so its rows are keyed "link".
          return { data: rows[q.entity in rows ? q.entity : "link"] ?? [] }
        },
      }
    },
  } as any
}

describe("assertEditNumbers", () => {
  it.each(["unit_price", "compare_at_unit_price", "custom_amount"])("refuses a negative or non-number %s", (key) => {
    expect(() => assertEditNumbers({ [key]: -1 }, 0)).toThrow("0 or more")
    expect(() => assertEditNumbers({ [key]: NaN }, 0)).toThrow("0 or more")
    expect(() => assertEditNumbers({ [key]: "5" }, 0)).toThrow("0 or more")
    expect(() => assertEditNumbers({ [key]: 0 }, 0)).not.toThrow()
    expect(() => assertEditNumbers({ [key]: null }, 0)).not.toThrow()
  })

  it("lets 0 remove a line that is there, never add one", () => {
    expect(() => assertEditNumbers({ quantity: 0 }, 0)).not.toThrow()
    expect(() => assertEditNumbers({ quantity: 0 }, "positive")).toThrow("more than 0")
    expect(() => assertEditNumbers({ quantity: -2 }, 0)).toThrow("0 (remove) or more")
    expect(() => assertEditNumbers(undefined, 0)).not.toThrow()
  })
})

describe("what an edit may name", () => {
  it("only variants sold in this store's channel; a custom line needs none", async () => {
    const rows = { product_variants: [{ id: "variant_a", product: { sales_channels: [{ id: "sc_mine" }] } }] }
    await expect(assertAddedItems(container(rows), "sc_mine", { items: [{ variant_id: "variant_a", quantity: 1 }] })).resolves.toBeUndefined()
    await expect(assertAddedItems(container(rows), "sc_other", { items: [{ variant_id: "variant_a", quantity: 1 }] })).rejects.toThrow("Variant not found")
    await expect(assertAddedItems(container(rows), "sc_mine", { items: [{ variant_id: "variant_x", quantity: 1 }] })).rejects.toThrow("Variant not found")
    await expect(assertAddedItems(container({}), "sc_mine", { items: [{ title: "Gift wrap", quantity: 1, unit_price: 50 }] })).resolves.toBeUndefined()
    await expect(assertAddedItems(container({}), "sc_mine", { items: [{ title: "Gift wrap", quantity: 1, unit_price: -50 }] })).rejects.toThrow("0 or more")
  })

  it("only lines and shipping methods that are on the order", async () => {
    const c = container({ order: [{ id: "order_1", items: [{ id: "li_1" }], shipping_methods: [{ id: "sm_1" }] }] })
    await expect(assertOnOrder(c, "order_1", { itemId: "li_1" })).resolves.toBeUndefined()
    await expect(assertOnOrder(c, "order_1", { shippingMethodId: "sm_1" })).resolves.toBeUndefined()
    await expect(assertOnOrder(c, "order_1", { itemId: "li_2" })).rejects.toThrow("Item not found")
    await expect(assertOnOrder(c, "order_1", { shippingMethodId: "sm_2" })).rejects.toThrow("Shipping method not found")
  })

  it("only actions of this order's open edit", async () => {
    const c = container({ order_change: [{ id: "ch_1", actions: [{ id: "act_1" }] }] })
    await expect(assertActionOnOpenEdit(c, "order_1", "act_1")).resolves.toBeUndefined()
    expect(c.asked[0].filters).toEqual({ order_id: "order_1", status: ["pending", "requested"] })
    await expect(assertActionOnOpenEdit(c, "order_1", "act_2")).rejects.toThrow("not found")
    await expect(assertActionOnOpenEdit(container({}), "order_1", "act_1")).rejects.toThrow("not found")
  })

  it("only the partner's own coupon codes, exactly", async () => {
    const c = () => container({ link: [{ promotion_id: "promo_1" }], promotion: [{ id: "promo_1", code: "MINE10" }] })
    await expect(assertOwnPromoCodes(c(), "p1", ["MINE10"])).resolves.toBeUndefined()
    await expect(assertOwnPromoCodes(c(), "p1", ["mine10"])).rejects.toThrow("not found")
    await expect(assertOwnPromoCodes(c(), "p1", ["MINE10", "THEIRS"])).rejects.toThrow("THEIRS")
    await expect(assertOwnPromoCodes(container({}), "p1", ["MINE10"])).rejects.toThrow("not found")
  })
})

describe("assertShippingChangeKeepsBalance", () => {
  it("refuses an order sold on a deposit, passes one that is not", async () => {
    const withSchedule = { findByOrderId: async () => ({ id: "ps_1" }) }
    const none = { findByOrderId: async () => null }
    await expect(assertShippingChangeKeepsBalance(container({}, withSchedule), "o")).rejects.toThrow("deposit")
    await expect(assertShippingChangeKeepsBalance(container({}, none), "o")).resolves.toBeUndefined()
    // A dedicated server that does not load the module has no deposits to protect.
    await expect(assertShippingChangeKeepsBalance(container({}), "o")).resolves.toBeUndefined()
  })
})
