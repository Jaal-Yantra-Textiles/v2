import { readPartnerRoleSignals } from "../partner-role-signals"

/**
 * #2942 — producer / maker are read from records the partner has. Each test
 * gives the partner exactly one record and checks which role it turns on.
 */
type Rows = Partial<Record<string, unknown[]>>

const scopeWith = (rows: Rows, linked: any = { inventory_orders: [], designs: [] }) => {
  const list = (name: string) => jest.fn(async () => rows[name] ?? [])
  const services: Record<string, any> = {
    design: { listDesigns: list("designs") },
    design_inquiry: { listDesignInquiries: list("inquiries") },
    inventory_orders: {
      listInventoryOrders: jest.fn(async (filter: any) =>
        filter.buyer_partner_id ? rows.bought ?? [] : rows.supplied ?? []
      ),
    },
    partner_capability: {
      listPartnerCapabilityRates: list("rates"),
      listPartnerCapabilitySamples: list("samples"),
    },
    partnerQuote: {
      listPartnerQuoteEnquiries: list("enquiries"),
      listPartnerQuoteEnquirySuppliers: list("invites"),
      listPartnerQuotes: list("quotes"),
    },
    production_runs: { listProductionRuns: list("runs") },
    query: { graph: jest.fn(async () => ({ data: [{ id: "p1", ...linked }] })) },
  }
  return { resolve: (key: string) => services[key] }
}

const partner = { id: "p1" }

describe("readPartnerRoleSignals", () => {
  it("a partner with no records is neither producer nor maker", async () => {
    const s = await readPartnerRoleSignals(scopeWith({}), partner)
    expect(s).toEqual({
      producer: false,
      maker: false,
      sells_direct: false,
      dropship_listed: false,
      has_design_work: false,
    })
  })

  it.each([
    ["designs", "owns a design"],
    ["bought", "bought from a supplier"],
    ["enquiries", "asked for a buying request"],
    ["inquiries", "sent an estimate request"],
  ])("producer when it %s (%s)", async (key) => {
    const s = await readPartnerRoleSignals(scopeWith({ [key]: [{ id: "x" }] }), partner)
    expect(s.producer).toBe(true)
    expect(s.maker).toBe(false)
  })

  it.each([
    ["rates"],
    ["samples"],
    ["runs"],
    ["invites"],
    ["quotes"],
    ["supplied"],
  ])("maker when it has %s", async (key) => {
    const s = await readPartnerRoleSignals(scopeWith({ [key]: [{ id: "x" }] }), partner)
    expect(s.maker).toBe(true)
    expect(s.producer).toBe(false)
  })

  it("a linked inventory order is supply only when the partner never bought", async () => {
    const linked = { inventory_orders: [{ id: "io1" }], designs: [] }
    expect((await readPartnerRoleSignals(scopeWith({}, linked), partner)).maker).toBe(true)
    const buyer = await readPartnerRoleSignals(scopeWith({ bought: [{ id: "io1" }] }, linked), partner)
    expect(buyer.maker).toBe(false)
    expect(buyer.producer).toBe(true)
  })

  it("own store and drop-ship come from the partner row", async () => {
    const s = await readPartnerRoleSignals(scopeWith({}), {
      id: "p1",
      vercel_linked: true,
      storefront_domain: "x.cicilabel.com",
      dropship_listed: true,
    })
    expect(s.sells_direct).toBe(true)
    expect(s.dropship_listed).toBe(true)
  })

  it("a module that throws reads as no record, not a crash", async () => {
    const scope = scopeWith({})
    const real = scope.resolve
    const broken = {
      resolve: (k: string) =>
        k === "design" ? { listDesigns: async () => { throw new Error("down") } } : real(k),
    }
    await expect(readPartnerRoleSignals(broken, partner)).resolves.toMatchObject({ producer: false })
  })
})
