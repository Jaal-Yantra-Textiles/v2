import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

const updateVariantsRun = jest.fn().mockResolvedValue({ result: [] })
const updateProductsRun = jest.fn().mockResolvedValue({ result: [] })
const classifyMock = jest.fn()
const resolveClassifiersMock = jest.fn()

jest.mock("@medusajs/medusa/core-flows", () => ({
  updateProductVariantsWorkflow: () => ({ run: updateVariantsRun }),
  updateProductsWorkflow: () => ({ run: updateProductsRun }),
}))
jest.mock("../../../lib/ai/classify", () => ({
  classify: (...args: any[]) => classifyMock(...args),
  resolveClassifiers: (...args: any[]) => resolveClassifiersMock(...args),
}))

import {
  alreadyChecked,
  CHECK_KEY,
  fillProductCustomsFacts,
  partnerCountry,
  toFacts,
} from "../product-customs-facts"

/**
 * The container half of the customs flow, with the DB and the AI mocked. What
 * is pinned here is what actually reaches the product update: only empty
 * fields, nothing at all in a dry run, and no code when confidence is short.
 */

const updateInventoryItems = jest.fn().mockResolvedValue([])

/** A fake `query.graph` over an in-memory catalogue. */
const makeContainer = (rows: { products: any[]; partners?: any[]; channels?: any[] }) => {
  const graph = jest.fn(async ({ entity, filters }: any) => {
    if (entity === "partner") return { data: rows.partners ?? [] }
    if (entity === "sales_channel") return { data: rows.channels ?? [] }
    let data = rows.products
    if (filters?.id && Array.isArray(filters.id)) data = data.filter((p) => filters.id.includes(p.id))
    if (filters?.id?.$gt) data = data.filter((p) => p.id > filters.id.$gt)
    if (filters?.$or) data = data.filter((p) => !p.hs_code || !p.origin_country)
    return { data }
  })
  const container = {
    resolve: (key: string) => {
      if (key === ContainerRegistrationKeys.QUERY) return { graph }
      if (key === ContainerRegistrationKeys.LOGGER) return { warn: jest.fn(), info: jest.fn() }
      if (key === Modules.INVENTORY) return { updateInventoryItems }
      return undefined
    },
  } as any
  return { container, graph }
}

const IN_PARTNER = { id: "partner_in", country_code: "IN" }

const dhurrie = (over: Record<string, any> = {}) => ({
  id: "prod_dhurrie",
  title: "Handloom Cotton Dhurrie",
  description: "Pure cotton, handwoven.",
  material: null,
  hs_code: null,
  origin_country: null,
  metadata: null,
  partners: [IN_PARTNER],
  variants: [{ id: "var_1", title: "4x6" }],
  ...over,
})

const lastProductUpdate = () => updateProductsRun.mock.calls.at(-1)?.[0]?.input?.products?.[0]

beforeEach(() => {
  updateVariantsRun.mockClear()
  updateProductsRun.mockClear()
  updateInventoryItems.mockClear()
  classifyMock.mockReset()
  resolveClassifiersMock.mockReset().mockResolvedValue([])
})

describe("fillProductCustomsFacts", () => {
  it("dry run reports the writes and writes nothing", async () => {
    const { container } = makeContainer({ products: [dhurrie()] })
    const out = await fillProductCustomsFacts(container, { productIds: ["prod_dhurrie"], dryRun: true })

    expect(out.written).toBe(1)
    expect(out.changes.map((c) => [c.field, c.after])).toEqual([
      ["hs_code", "57050024"],
      ["origin_country", "in"],
      ["material", "Cotton"],
    ])
    expect(out.changes[0].note).toMatch(/handloom/i)
    expect(updateProductsRun).not.toHaveBeenCalled()
    expect(updateVariantsRun).not.toHaveBeenCalled()
  })

  it("apply writes the three fields, the reason and the check stamp in ONE product update", async () => {
    const { container } = makeContainer({ products: [dhurrie({ metadata: { keep: "me" } })] })
    await fillProductCustomsFacts(container, { productIds: ["prod_dhurrie"], dryRun: false })

    expect(updateProductsRun).toHaveBeenCalledTimes(1)
    const sent = lastProductUpdate()
    expect(sent).toMatchObject({ id: "prod_dhurrie", hs_code: "57050024", origin_country: "in", material: "Cotton" })
    expect(sent.metadata.keep).toBe("me")
    expect(sent.metadata.customs_auto.hs_code).toMatchObject({ value: "57050024" })
    expect(sent.metadata.customs_auto.hs_code.why).toMatch(/rule:handloom_cotton_dhurrie/)
    expect(sent.metadata[CHECK_KEY].hash).toEqual(expect.any(String))
  })

  it("never sends a field a person already set", async () => {
    const { container } = makeContainer({
      products: [dhurrie({ hs_code: "6304", material: "Organic cotton" })],
    })
    await fillProductCustomsFacts(container, { productIds: ["prod_dhurrie"], dryRun: false })

    const sent = lastProductUpdate()
    expect(sent.origin_country).toBe("in")
    expect(sent).not.toHaveProperty("hs_code")
    expect(sent).not.toHaveProperty("material")
  })

  it("low confidence: stores a proposal and sends no hs_code", async () => {
    const { container } = makeContainer({
      products: [dhurrie({ title: "Cotton Dhurrie", description: "Cotton floor rug.", partners: [] })],
    })
    const out = await fillProductCustomsFacts(container, { productIds: ["prod_dhurrie"], dryRun: false })

    expect(out.proposed).toBe(1)
    const sent = lastProductUpdate()
    expect(sent).not.toHaveProperty("hs_code")
    expect(sent).not.toHaveProperty("origin_country") // seller's country not established
    expect(sent.metadata.customs_proposal).toMatchObject({
      status: "needs_review",
      hs_code: "57050024",
      confidence_level: "medium",
    })
  })

  it("a complete product is left untouched", async () => {
    const { container } = makeContainer({
      products: [dhurrie({ hs_code: "57050024", origin_country: "in", material: "Cotton" })],
    })
    const out = await fillProductCustomsFacts(container, { productIds: ["prod_dhurrie"], dryRun: false })
    expect(out.nothing_to_do).toBe(1)
    expect(updateProductsRun).not.toHaveBeenCalled()
  })

  it("the product as written reads as already checked, so our own update event is a no-op", async () => {
    const row = dhurrie({ title: "Cotton Dhurrie", description: "Cotton floor rug.", partners: [] })
    const { container } = makeContainer({ products: [row] })
    await fillProductCustomsFacts(container, { productIds: [row.id], dryRun: false })
    const sent = lastProductUpdate()
    Object.assign(row, sent) // what the DB now holds

    updateProductsRun.mockClear()
    const again = await fillProductCustomsFacts(container, { productIds: [row.id], dryRun: false })
    expect(again.already_checked).toBe(1)
    expect(again.inspected).toBe(0)
    expect(updateProductsRun).not.toHaveBeenCalled()

    // ...until the product itself changes.
    row.title = "Handloom Cotton Dhurrie"
    expect(alreadyChecked(toFacts(row), false)).toBe(false)
  })

  it("cotton fabric on both sides of 200 g/m²: chapter 52 on the product, exact heading per variant", async () => {
    const { container } = makeContainer({
      products: [
        {
          id: "prod_fabric",
          title: "Handloom Cotton Fabric",
          material: "Cotton",
          hs_code: null,
          origin_country: "in",
          partners: [IN_PARTNER],
          variants: [
            { id: "var_light", title: "1 m", metadata: { gsm: 180 }, manage_inventory: true, inventory_items: [{ inventory: { id: "iitem_light" } }] },
            { id: "var_heavy", title: "1 m", metadata: { gsm: 260 } },
          ],
        },
      ],
    })
    await fillProductCustomsFacts(container, { productIds: ["prod_fabric"], dryRun: false })

    expect(lastProductUpdate()).toMatchObject({ id: "prod_fabric", hs_code: "52" })
    expect(updateInventoryItems).toHaveBeenCalledWith([{ id: "iitem_light", hs_code: "5208" }])
    expect(updateVariantsRun).toHaveBeenCalledWith({
      input: { product_variants: [{ id: "var_heavy", hs_code: "5209" }] },
    })
  })

  it("asks the AI only where rules are silent, and never sends it an id", async () => {
    resolveClassifiersMock.mockResolvedValue([{ provider: "typesafe" }])
    classifyMock.mockResolvedValue({
      answers: { family: { type: "choice", choice: "womens_dress_skirt_trouser_jacket", confidence: 0.97, probabilities: {} } },
      usage: { input_tokens: 900, output_tokens: 4 },
    })
    const { container } = makeContainer({
      products: [dhurrie(), { id: "prod_dress", title: "Block Print Wrap Dress", partners: [IN_PARTNER], variants: [{ id: "v", title: "M" }] }],
    })
    const out = await fillProductCustomsFacts(container, { productIds: ["prod_dhurrie", "prod_dress"], dryRun: true })

    expect(classifyMock).toHaveBeenCalledTimes(1) // the dhurrie was a rule
    expect(JSON.stringify(classifyMock.mock.calls[0][1].state)).not.toContain("prod_dress")
    expect(out.ai).toMatchObject({ configured: true, asked: 1, answered: 1, input_tokens: 900 })
    expect(out.changes.find((c) => c.id === "prod_dress" && c.field === "hs_code")?.after).toBe("6204")
  })

  it("an AI that does not answer leaves no proposal and no check stamp, so it is tried again", async () => {
    resolveClassifiersMock.mockResolvedValue([{ provider: "typesafe" }])
    classifyMock.mockResolvedValue(null)
    const { container } = makeContainer({
      products: [{ id: "prod_dress", title: "Block Print Wrap Dress", partners: [IN_PARTNER], variants: [] }],
    })
    const out = await fillProductCustomsFacts(container, { productIds: ["prod_dress"], dryRun: false })

    expect(out.proposed).toBe(0)
    const sent = lastProductUpdate() // origin is still a sure write
    expect(sent).toMatchObject({ origin_country: "in" })
    expect(sent).not.toHaveProperty("hs_code")
    expect(sent.metadata).not.toHaveProperty(CHECK_KEY)
    expect(sent.metadata).not.toHaveProperty("customs_proposal")
  })

  it("catalogue mode takes `limit` unchecked products and hands back a cursor", async () => {
    const products = ["a", "b", "c"].map((s) => dhurrie({ id: `prod_${s}` }))
    const { container } = makeContainer({ products })
    const out = await fillProductCustomsFacts(container, { limit: 2, dryRun: true })

    expect(out.inspected).toBe(2)
    expect(out.next_cursor).toBe("prod_b")
    expect(out.has_more).toBe(true)

    const rest = await fillProductCustomsFacts(container, { limit: 2, cursor: out.next_cursor!, dryRun: true })
    expect(rest.inspections.map((i) => i.product_id)).toEqual(["prod_c"])
    expect(rest.has_more).toBe(false)
  })

  it("reports a field that does not read back", async () => {
    const { container, graph } = makeContainer({ products: [dhurrie()] })
    await fillProductCustomsFacts(container, { productIds: ["prod_dhurrie"], dryRun: false }).then((out) => {
      // The fake DB never changes, so the read-back must flag every written field.
      expect(out.errors.map((e) => e.message).join(" ")).toMatch(/hs_code reads back as null/)
    })
    expect(graph).toHaveBeenCalled()
  })
})

describe("seller country", () => {
  it("billing country, then GSTIN, then the partner's own warehouses", () => {
    expect(partnerCountry({ country_code: "IN" })).toBe("in")
    expect(partnerCountry({ tax_id_type: "GSTIN" })).toBe("in")
    expect(partnerCountry({ stock_locations: [{ address: { country_code: "in" } }] })).toBe("in")
    expect(partnerCountry({ stock_locations: [{ address: { country_code: "in" } }, { address: { country_code: "it" } }] })).toBeNull()
    expect(partnerCountry({})).toBeNull()
  })

  it("a drop-ship supplier counts as a partner behind the product", () => {
    const row = { id: "p", title: "Quilt", metadata: { supplier_partner_id: "sup_1" }, partners: [IN_PARTNER], variants: [] }
    expect(toFacts(row).seller.partners).toEqual([
      { id: "partner_in", country: "in" },
      { id: "sup_1", country: null }, // not looked up → unknown → origin stays empty
    ])
    const known = toFacts(row, { partnersById: new Map([["sup_1", { id: "sup_1", country_code: "in" }]]) })
    expect(known.seller.partners[1]).toEqual({ id: "sup_1", country: "in" })
  })
})
