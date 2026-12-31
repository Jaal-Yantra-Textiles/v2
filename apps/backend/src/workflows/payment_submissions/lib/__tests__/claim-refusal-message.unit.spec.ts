import {
  assessInventoryOrderClaims,
  foldInventoryOrderClaims,
  inventoryOrdersAlreadyClaimedMessage,
} from "../run-claims"

/**
 * What a supplier or staff member reads when a claim is refused after a part
 * delivery (#1712). Every message here is built from the REAL assessment, never
 * from a hand-written `OverclaimedInventoryOrder`: such a fixture went stale
 * when the type grew two fields and broke the production build (#3180).
 */
type Orders = Parameters<typeof assessInventoryOrderClaims>[0]["orders"]
type Order = Orders extends Map<string, infer O> ? O : never

const line = (id: string, quantity: number, price: number | null, received: number[]) => ({
  id,
  quantity,
  price,
  line_fulfillments: received.map((quantity_delta) => ({ quantity_delta })),
})

const refusal = (orders: Record<string, Order>, asks: Record<string, number>, priors: any[] = []) => {
  const claims = foldInventoryOrderClaims(priors)
  const over = assessInventoryOrderClaims({
    requestedByOrder: new Map(Object.entries(asks)),
    orders: new Map(Object.entries(orders)),
    claims,
  })
  return { over, message: inventoryOrdersAlreadyClaimedMessage(over, claims) }
}

const HALF = { total_price: 10000, orderlines: [line("a", 10, 1000, [5])] }

describe("refusing a claim after a part delivery", () => {
  it("shows the goods' value and the higher limit once tax is shared in", () => {
    const { over, message } = refusal(
      { order_a: { ...HALF, charges: [{ type: "tax", amount: 500 }] } },
      { order_a: 5250.01 }
    )
    expect(over).toHaveLength(1)
    expect(message).toContain("worth 5000 of 10500 ordered")
    expect(message).toContain("at most 5250 can be billed now")
  })

  it("names who already claimed and what is left", () => {
    const { message } = refusal({ order_a: HALF }, { order_a: 2000 }, [
      {
        submission_id: "sub_first",
        submission_status: "Paid",
        production_run_ids: null,
        inventory_order_id: "order_a",
        amount: 3500,
      },
    ])
    expect(message).toContain("already claimed 3500 (submission sub_first, Paid), 1500 remaining")
    expect(message).toContain("this line asks for 2000")
  })

  it("asks for the missing receipt when every received line has a price", () => {
    const { message } = refusal({ order_a: HALF }, { order_a: 6000 })
    expect(message).toContain("(no prior claim)")
    expect(message).toContain("If more has arrived, record that receipt first")
    expect(message).not.toContain("have no price")
  })

  it("counts only RECEIVED lines without a price, and asks for the price instead", () => {
    const { over, message } = refusal(
      {
        order_a: {
          total_price: 10000,
          orderlines: [
            line("priced", 10, 500, [4]),
            line("no-price", 5, null, [5]),
            line("zero-price", 5, 0, [1]),
            line("not-arrived", 5, null, []),
          ],
        },
      },
      { order_a: 2500 }
    )
    expect(over).toEqual([expect.objectContaining({ received_value: 2000, unpriced_lines: 2 })])
    expect(message).toContain("2 received line(s) have no price: set the price on the order first")
    expect(message).not.toContain("If more has arrived")
  })

  it("explains each order on its own when one claim covers several", () => {
    const { over, message } = refusal(
      {
        order_a: HALF,
        order_ok: { total_price: 700, orderlines: [line("c", 7, 100, [7])] },
        order_b: { total_price: 900, orderlines: [line("b", 9, 100, [3])] },
      },
      { order_a: 5001, order_ok: 700, order_b: 301 }
    )
    expect(over.map((o) => o.order_id)).toEqual(["order_a", "order_b"])
    expect(message).toContain("order_a: the goods received so far are worth 5000 of 10000")
    expect(message).toContain(" | order_b: the goods received so far are worth 300 of 900")
    expect(message).not.toContain("order_ok")
  })
})
