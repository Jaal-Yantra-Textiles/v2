jest.mock("../../../lib/work-orders/read-work-orders", () => ({ findWorkOrder: jest.fn() }))
jest.mock("../../../links/design-customer-link", () => ({ __esModule: true, default: { entryPoint: "design_customer" } }))
jest.mock("../../../links/design-order-link", () => ({ __esModule: true, default: { entryPoint: "design_order" } }))
jest.mock("../../../modules/designs", () => ({ DESIGN_MODULE: "design" }))

import { decideDesignBuyerLinks } from "../link-design-buyer-from-order"

describe("decideDesignBuyerLinks — the buyer of a design order owns the design", () => {
  it("links every design that has no customer (Lars: two trousers on order #5022)", () => {
    const d = decideDesignBuyerLinks({
      customer_id: "cus_rune",
      is_work_order: false,
      design_ids: ["denim", "kethiya", "kethiya"],
      existing: [],
    })
    expect(d).toMatchObject({ link: ["denim", "kethiya"], skipped_reason: null })
  })

  it("never replaces an existing owner, and is a no-op for designs already theirs", () => {
    const d = decideDesignBuyerLinks({
      customer_id: "cus_b",
      is_work_order: false,
      design_ids: ["mine", "theirs", "free"],
      existing: [
        { design_id: "mine", customer_id: "cus_b" },
        { design_id: "theirs", customer_id: "cus_a" },
      ],
    })
    expect(d.link).toEqual(["free"])
    expect(d.already_theirs).toEqual(["mine"])
    expect(d.owned_by_other).toEqual([{ design_id: "theirs", customer_id: "cus_a" }])
  })

  it("skips a partner work order and an order with no customer", () => {
    expect(
      decideDesignBuyerLinks({ customer_id: "cus_x", is_work_order: true, design_ids: ["d"], existing: [] })
    ).toMatchObject({ link: [], skipped_reason: "work_order" })
    expect(
      decideDesignBuyerLinks({ customer_id: null, is_work_order: false, design_ids: ["d"], existing: [] })
    ).toMatchObject({ link: [], skipped_reason: "no_customer" })
    expect(
      decideDesignBuyerLinks({ customer_id: "cus_x", is_work_order: false, design_ids: [], existing: [] })
    ).toMatchObject({ link: [], skipped_reason: "no_designs" })
  })
})
