/**
 * The partner-money MCP surface (#1712): ledger, payable work, payable goods,
 * credits, and the admin-only settlement link.
 *
 * ## Why this file exists rather than trusting the registry invariants
 *
 * The generic specs prove a row is WELL-FORMED — classified, tiered, its
 * bodyParams inside its validator. None of them prove a row does the thing it
 * was added for, and this domain is the one where a well-formed row that
 * forwards the wrong field pays the wrong person:
 *
 *  - `pick()` is an allowlist walk, so a `payment_submission_id` that reached
 *    neither `queryParams` nor `bodyParams` would be dropped in SILENCE — the
 *    route would then read an empty submission id and 400, or worse, a future
 *    edit to the route's argument source would turn it into a no-op 200.
 *  - a `partner_id` that stopped being required on `payable-runs` would return
 *    every completed run on the platform, which is the shape that once made a
 *    dangling key serve one tenant's rows to another (#1397).
 *  - the partner surface is READ-ONLY by decision, not by accident: a partner
 *    must not be able to declare their own payout settled.
 *
 * Each test below is written so that deleting the line it guards makes it fail.
 */
import { ADMIN_MCP_TOOLS } from "../../../api/admin/mcp/lib/registry"
import { PARTNER_MCP_TOOLS } from "../../../api/partners/mcp/lib/registry"
import { dispatchAdminTool } from "../../../api/admin/mcp/lib/dispatch"
import { dispatchPartnerTool } from "../../../api/partners/mcp/lib/dispatch"
import { selectAdminToolSlice } from "../../../api/admin/mcp/lib/tool-slice"
import { selectPartnerToolSlice } from "../../../api/partners/mcp/lib/tool-slice"
import { isSensitive } from "../schema"

/** Unreachable origin — every assertion here runs on a dry_run or a refusal. */
const CTX = { baseUrl: "http://localhost:9999" }

const adminTool = (name: string) =>
  ADMIN_MCP_TOOLS.find((t) => t.name === name)
const partnerTool = (name: string) =>
  PARTNER_MCP_TOOLS.find((t) => t.name === name)

describe("admin: the partner money reads", () => {
  it.each([
    ["get_partner_ledger", "/admin/payments/partners/:id/ledger"],
    ["list_payable_runs", "/admin/payment-submissions/payable-runs"],
    [
      "list_payable_inventory_orders",
      "/admin/payment-submissions/payable-inventory-orders",
    ],
    ["get_partner_credits", "/admin/partners/:id/credits"],
    ["list_partners_owed", "/admin/payment-submissions/partners-owed"],
  ])("%s wraps %s as a plain read", (name, path) => {
    const def = adminTool(name)!
    expect(def).toBeTruthy()
    expect(def.method ?? "GET").toBe("GET")
    expect(def.path).toBe(path)
    expect(def.write).toBeFalsy()
    expect(isSensitive(def)).toBe(false)
  })

  it("the ledger read plans the partner's own ledger path", async () => {
    const res = await dispatchAdminTool(CTX, "get_partner_ledger", {
      id: "partner_1",
      dry_run: true,
    })
    expect(res.ok).toBe(true)
    expect(res.plan?.path).toBe("/admin/payments/partners/partner_1/ledger")
  })

  /**
   * The tenancy property, asserted as a REFUSAL rather than as a schema shape.
   *
   * `partner_id` is required by the route because an unfiltered call returns
   * every completed run on the platform. A tool that advertised it as optional
   * would let the model omit it and get exactly that.
   */
  it.each(["list_payable_runs", "list_payable_inventory_orders"])(
    "%s refuses to run without partner_id instead of asking for everyone's",
    async (name) => {
      const res = await dispatchAdminTool(CTX, name, { dry_run: true })
      expect(res.ok).toBe(false)
      expect(res.error).toMatch(/partner_id/)
    }
  )

  it("forwards partner_id as a query param the route will actually read", async () => {
    const res = await dispatchAdminTool(CTX, "list_payable_runs", {
      partner_id: "partner_1",
      dry_run: true,
    })
    expect(res.plan?.query).toEqual({ partner_id: "partner_1" })
    // Nothing silently dropped: a dropped argument is the failure mode this
    // whole surface is exposed to.
    expect(res.plan?.dropped_arguments).toBeUndefined()
  })
})

describe("admin: who to pay (#2480)", () => {
  it("asks across every partner — it takes no partner_id and needs none", async () => {
    const res = await dispatchAdminTool(CTX, "list_partners_owed", {
      dry_run: true,
    })
    expect(res.ok).toBe(true)
    expect(res.plan?.path).toBe("/admin/payment-submissions/partners-owed")
  })

  it("forwards include_settled as a query param the route reads", async () => {
    const res = await dispatchAdminTool(CTX, "list_partners_owed", {
      include_settled: "true",
      dry_run: true,
    })
    expect(res.plan?.query).toEqual({ include_settled: "true" })
    expect(res.plan?.dropped_arguments).toBeUndefined()
  })

  it("forwards include_test so test partners can be listed on request", async () => {
    const res = await dispatchAdminTool(CTX, "list_partners_owed", {
      include_test: "true",
      dry_run: true,
    })
    expect(res.plan?.query).toEqual({ include_test: "true" })
    expect(res.plan?.dropped_arguments).toBeUndefined()
  })
})

describe("admin: linking a payment to the payout it settles", () => {
  it("is a guarded write, not an ordinary one — money moves on the ledger", () => {
    const def = adminTool("link_payment_to_payout")!
    expect(def.method).toBe("POST")
    expect(def.path).toBe("/admin/payments/:id/settles")
    expect(def.write).toBe(true)
    expect(isSensitive(def)).toBe(true)
  })

  it("refuses to execute without confirm, and shows the plan it would run", async () => {
    const res = await dispatchAdminTool(CTX, "link_payment_to_payout", {
      id: "pay_1",
      payment_submission_id: "sub_1",
    })
    expect(res.requires_confirmation).toBe(true)
    expect(res.plan?.method).toBe("POST")
    expect(res.plan?.path).toBe("/admin/payments/pay_1/settles")
    /**
     * 🔑 The body is the whole point of the row. `payment_submission_id` is the
     * only field the route's `.strict()` validator accepts, and a version of
     * this tool that failed to forward it would still return a plan, still
     * render a confirmation card, and settle nothing.
     */
    expect(res.plan?.body).toEqual({ payment_submission_id: "sub_1" })
  })

  it("cannot be called without naming the payout — half a link is not a link", async () => {
    const res = await dispatchAdminTool(CTX, "link_payment_to_payout", {
      id: "pay_1",
    })
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/payment_submission_id/)
    expect(res.requires_confirmation).toBeFalsy()
  })

  it("unlink sends payment_submission_id as QUERY, which is where the route reads it first", async () => {
    const def = adminTool("unlink_payment_from_payout")!
    expect(def.method).toBe("DELETE")
    expect(def.write).toBe(true)
    // Every DELETE is implicitly sensitive; this one is undoing a money fact.
    expect(isSensitive(def)).toBe(true)

    const res = await dispatchAdminTool(CTX, "unlink_payment_from_payout", {
      id: "pay_1",
      payment_submission_id: "sub_1",
      dry_run: true,
    })
    expect(res.plan?.path).toBe("/admin/payments/pay_1/settles")
    expect(res.plan?.query).toEqual({ payment_submission_id: "sub_1" })
    expect(res.plan?.body).toBeUndefined()
  })
})

describe("the partner surface stays read-only (founder's decision, #1712)", () => {
  it.each([
    ["list_payable_runs", "/partners/payment-submissions/payable-runs"],
    [
      "list_payable_inventory_orders",
      "/partners/payment-submissions/payable-inventory-orders",
    ],
    ["list_credits", "/partners/credits"],
  ])("%s is a GET with no arguments at all", (name, path) => {
    const def = partnerTool(name)!
    expect(def).toBeTruthy()
    expect(def.method ?? "GET").toBe("GET")
    expect(def.path).toBe(path)
    expect(def.write).toBeFalsy()
    expect(def.pathParams ?? []).toEqual([])
    expect(def.queryParams ?? []).toEqual([])
    expect(def.bodyParams ?? []).toEqual([])
  })

  /**
   * ⚠️ Not merely "takes no partner_id today". A partner-supplied id is how
   * every storefront once rendered every other partner's quote: these routes
   * scope themselves to the authenticated partner, and a tool that offered an
   * id argument would be advertising a parameter the route ignores — or, one
   * route edit later, one it honours.
   */
  it("offers no way to ask about another partner", () => {
    for (const name of [
      "list_payable_runs",
      "list_payable_inventory_orders",
      "list_credits",
    ]) {
      const props = Object.keys(
        partnerTool(name)!.inputSchema?.properties ?? {}
      )
      expect(props).toEqual([])
    }
  })

  it("exposes NO tool that settles a payout or mints a credit", () => {
    const writers = PARTNER_MCP_TOOLS.filter(
      (t) =>
        (t.method ?? "GET") !== "GET" &&
        /\/settles|\/credits/.test(t.path ?? "")
    ).map((t) => t.name)
    expect(writers).toEqual([])
  })

  it("a partner asking about a credit still gets the read", async () => {
    const res = await dispatchPartnerTool(CTX, "list_credits", {
      dry_run: true,
    })
    expect(res.ok).toBe(true)
    expect(res.plan?.method).toBe("GET")
    expect(res.plan?.path).toBe("/partners/credits")
  })
})

/**
 * Slicing. A registered tool the slicer never selects is a tool nobody can
 * reach — the #1612 shape, where `inventory_order_lines` had a validator, a
 * guard, tranche folding and zero rows because no screen offered it.
 */
describe("the ask an operator actually types reaches these tools", () => {
  const sliceFor = (ask: string) =>
    selectAdminToolSlice(ask, ADMIN_MCP_TOOLS).names

  it("'what can I still pay this partner for?' loads both payable reads", () => {
    const names = sliceFor("what can I still pay this partner for?")
    expect(names).toEqual(
      expect.arrayContaining([
        "list_payable_runs",
        "list_payable_inventory_orders",
        "get_partner_ledger",
      ])
    )
  })

  it("'has devnathloom been paid, and what is outstanding?' loads the ledger", () => {
    expect(sliceFor("has devnathloom been paid, and what is outstanding?")).toContain(
      "get_partner_ledger"
    )
  })

  it("'does this partner hold any credit from an overpayment?' loads the credits read", () => {
    expect(
      sliceFor("does this partner hold any credit from an overpayment?")
    ).toContain("get_partner_credits")
  })

  it("'record that this payment settles the payout' loads the link tool", () => {
    expect(sliceFor("record that this payment settles the payout")).toContain(
      "link_payment_to_payout"
    )
  })

  it("a partner's own 'am I owed anything?' loads their payable reads", () => {
    const names = selectPartnerToolSlice("am I owed anything?", PARTNER_MCP_TOOLS)
      .names
    expect(names).toEqual(
      expect.arrayContaining([
        "list_payable_runs",
        "list_payable_inventory_orders",
      ])
    )
  })
})

/**
 * Applying a credit (#1712) — the write that turns money the partner already
 * holds into a reduction of what they are still owed.
 *
 * The generic registry specs prove the row is well-formed. These prove it does
 * the thing it was added for, and that the two guardrails around it are real:
 * it is confirm-gated, and the partner surface cannot reach it.
 */
describe("admin: apply_partner_credit", () => {
  const def = () => adminTool("apply_partner_credit")!

  it("wraps the apply route as a sensitive write", () => {
    expect(def()).toBeTruthy()
    expect(def().method).toBe("POST")
    expect(def().path).toBe("/admin/partners/:id/credits/:creditId/apply")
    expect(def().write).toBe(true)
    expect(isSensitive(def())).toBe(true)
  })

  /**
   * 🔑 `pick()` is an allowlist walk: a field that reached neither queryParams
   * nor bodyParams is dropped in SILENCE. `submission_id` is the whole
   * instruction — dropped, the route would 400, and a future edit to where it
   * reads its argument from would turn this into a no-op 200 that stamps
   * nothing.
   */
  it("forwards submission_id in the body — the field that names the payout", () => {
    expect(def().bodyParams).toContain("submission_id")
  })

  it("carries BOTH path params — a credit id alone names no partner", () => {
    expect(def().pathParams).toEqual(["id", "creditId"])
  })

  it("requires all three inputs", () => {
    expect(def().inputSchema.required).toEqual(
      expect.arrayContaining(["id", "creditId", "submission_id"])
    )
  })

  /**
   * The partner surface is read-only by DECISION. A partner able to apply their
   * own credit could declare their own payout discharged.
   */
  it("is not reachable from the partner surface", () => {
    expect(partnerTool("apply_partner_credit")).toBeUndefined()
  })

  it("an operator's own words reach it", () => {
    const names = selectAdminToolSlice(
      "apply this partner's credit to the payout",
      ADMIN_MCP_TOOLS
    ).names
    expect(names).toContain("apply_partner_credit")
  })

  /**
   * ⚠️ A tool whose next step is not the screen that shows the change leaves
   * the operator with a 200 and no way to see what moved.
   */
  it("points at the ledger afterwards, where credited and outstanding move", () => {
    expect(def().nextSteps).toContain("get_partner_ledger")
  })
})

describe("admin: a partner's prepaid balance with JYT (#3062)", () => {
  const read = () => adminTool("get_partner_jyt_balance")!
  const entry = () => adminTool("record_partner_jyt_balance_entry")!
  const limit = () => adminTool("set_partner_jyt_credit_limit")!

  it("the read wraps the statement route and is not a write", () => {
    expect(read().path).toBe("/admin/partners/:id/link-deposit")
    expect(read().method ?? "GET").toBe("GET")
    expect(read().write).toBeFalsy()
  })

  it("recording money is a sensitive write that forwards every field the route reads", () => {
    expect(entry().method).toBe("POST")
    expect(entry().path).toBe("/admin/partners/:id/link-deposit")
    expect(entry().write).toBe(true)
    expect(isSensitive(entry())).toBe(true)
    expect(entry().bodyParams).toEqual(["kind", "amount", "reason"])
    expect(entry().inputSchema.required).toEqual(expect.arrayContaining(["id", "amount", "reason"]))
  })

  it("the credit limit is a sensitive write too: it is JYT's money at risk", () => {
    expect(limit().path).toBe("/admin/partners/:id/link-deposit/credit-limit")
    expect(limit().write).toBe(true)
    expect(isSensitive(limit())).toBe(true)
    expect(limit().bodyParams).toEqual(["credit_limit", "note", "house"])
  })

  it("both writes point back at the statement, where the change shows", () => {
    expect(entry().nextSteps).toContain("get_partner_jyt_balance")
    expect(limit().nextSteps).toContain("get_partner_jyt_balance")
  })

  /** A partner able to write their own balance could release their own orders unpaid. */
  it("a partner can read their balance and nothing more", () => {
    expect(partnerTool("get_jyt_balance")!.path).toBe("/partners/jyt-balance")
    expect(partnerTool("get_jyt_balance")!.write).toBeFalsy()
    expect(partnerTool("record_partner_jyt_balance_entry")).toBeUndefined()
    expect(partnerTool("set_partner_jyt_credit_limit")).toBeUndefined()
    expect(PARTNER_MCP_TOOLS.filter((t) => String(t.path || "").startsWith("/partners/jyt-balance") && t.write)).toEqual([])
  })

  it("an operator's own words reach them", () => {
    const names = selectAdminToolSlice("record the partner's balance top up and credit limit", ADMIN_MCP_TOOLS).names
    expect(names).toEqual(expect.arrayContaining(["record_partner_jyt_balance_entry", "set_partner_jyt_credit_limit"]))
  })
})

describe("admin: maker agreements and maker orders for a dedicated instance (#3062)", () => {
  it("reading agreements and orders is not a write, and can be read from the maker's side", () => {
    for (const name of ["list_partner_maker_agreements", "list_partner_maker_orders"]) {
      const t = adminTool(name)!
      expect(t.method ?? "GET").toBe("GET")
      expect(t.write).toBeFalsy()
      expect(t.queryParams).toContain("role")
    }
    expect(adminTool("list_partner_maker_orders")!.queryParams).toEqual(["role", "status", "attention"])
  })

  it("recording a seller's payout is a sensitive write; reading what is owed is not; a partner has neither", () => {
    const read = adminTool("list_partner_link_payments")!
    expect(read.write).toBeFalsy()
    expect(read.path).toBe("/admin/partners/:id/link-payments")
    const pay = adminTool("record_partner_link_payout")!
    expect(pay.write).toBe(true)
    expect(isSensitive(pay)).toBe(true)
    expect(pay.bodyParams).toEqual(["txnids", "reference", "include_on_hold"])
    expect(pay.inputSchema.required).toEqual(["id", "txnids", "reference"])
    expect(partnerTool("record_partner_link_payout")).toBeUndefined()
    expect(partnerTool("list_partner_link_payments")).toBeUndefined()
  })

  it("staff acting on a maker order is a sensitive write that forwards every field the route reads", () => {
    const t = adminTool("act_on_partner_maker_order")!
    expect(t.path).toBe("/admin/partners/:id/link-maker-orders/:orderId/act")
    expect(t.write).toBe(true)
    expect(isSensitive(t)).toBe(true)
    expect(t.bodyParams).toEqual([
      "action",
      "reason",
      "carrier",
      "weight_grams",
      "dimensions_cm",
      "kind",
      "return_courier",
      "refund_maker_pay",
      "note",
      "amount",
    ])
    expect(t.inputSchema.required).toEqual(["id", "orderId", "action"])
    expect((t.inputSchema.properties as any).action.enum).toEqual([
      "accept",
      "decline",
      "book_label",
      "cancel_label",
      "record_return",
      "settle_return",
      "adjust_courier",
    ])
    expect(partnerTool("act_on_partner_maker_order")).toBeUndefined()
  })

  it("making an agreement is a sensitive write that forwards every field the route reads", () => {
    const t = adminTool("create_partner_maker_agreement")!
    expect(t.path).toBe("/admin/partners/:id/link-maker-items")
    expect(t.write).toBe(true)
    expect(isSensitive(t)).toBe(true)
    expect(t.bodyParams).toEqual(["maker_partner_id", "title", "unit_price", "paid_by", "weight_grams", "courier_estimate", "from_location_id"])
    expect(t.inputSchema.required).toEqual(["id", "maker_partner_id", "title", "unit_price"])
  })

  it("changing one can pause it but cannot move it to another maker", () => {
    const t = adminTool("update_partner_maker_agreement")!
    expect(t.path).toBe("/admin/partners/:id/link-maker-items/:itemId")
    expect(isSensitive(t)).toBe(true)
    expect(t.bodyParams).toContain("status")
    expect(t.bodyParams).not.toContain("maker_partner_id")
  })

  it("a partner has none of these tools: the maker's price is JYT's to set", () => {
    for (const name of ["create_partner_maker_agreement", "update_partner_maker_agreement", "list_partner_maker_agreements"]) {
      expect(partnerTool(name)).toBeUndefined()
    }
  })
})

describe("partner: buying stock from a maker (#3062)", () => {
  it("reading is not a write; ordering is a sensitive write that forwards exactly what the route reads", () => {
    expect(partnerTool("list_maker_stock_orders")!.write).toBeFalsy()
    const order = partnerTool("order_stock_from_maker")!
    expect(order.path).toBe("/partners/maker-stock-orders")
    expect(order.write).toBe(true)
    expect(isSensitive(order)).toBe(true)
    expect(order.bodyParams).toEqual(["item_id", "quantity", "reference", "to"])
    expect(order.inputSchema.required).toEqual(["item_id", "quantity", "to"])
    // The price and the maker are the agreement's, never the caller's.
    expect(order.bodyParams).not.toContain("unit_price")
    expect(order.bodyParams).not.toContain("maker_partner_id")
  })

  it("cancelling names one stock order by its id", () => {
    const cancel = partnerTool("cancel_maker_stock_order")!
    expect(cancel.path).toBe("/partners/maker-stock-orders/:id/cancel")
    expect(cancel.pathParams).toEqual(["id"])
  })
})

describe("admin: which sales JYT brought (#3062)", () => {
  it("marking is a sensitive write, forwards exactly the two fields, and no partner has it", () => {
    const t = adminTool("mark_partner_link_payments_jyt_brought")!
    expect(t.path).toBe("/admin/partners/:id/link-payments/mark")
    expect(t.write).toBe(true)
    expect(isSensitive(t)).toBe(true)
    expect(t.bodyParams).toEqual(["txnids", "jyt_brought"])
    expect(t.inputSchema.required).toEqual(["id", "txnids", "jyt_brought"])
    expect(partnerTool("mark_partner_link_payments_jyt_brought")).toBeUndefined()
  })
})

describe("partner: shipping for sellers (#3062)", () => {
  it("booking a label and declining are sensitive; reading and accepting are not", () => {
    expect(partnerTool("list_seller_shipments")!.write).toBeFalsy()
    expect(isSensitive(partnerTool("accept_seller_shipment")!)).toBe(false)
    const label = partnerTool("book_seller_shipment_label")!
    expect(isSensitive(label)).toBe(true)
    expect(label.bodyParams).toEqual(["carrier", "weight_grams", "dimensions_cm"])
    expect(label.inputSchema.required).toEqual(["orderId", "carrier", "weight_grams"])
    const decline = partnerTool("decline_seller_shipment")!
    expect(isSensitive(decline)).toBe(true)
    expect(decline.bodyParams).toEqual(["reason"])
  })

  it("cancelling a label is a DELETE on the label, not on the order", () => {
    const t = partnerTool("cancel_seller_shipment_label")!
    expect(t.method).toBe("DELETE")
    expect(t.path).toBe("/partners/dropship-shipments/:orderId/label")
  })
})

