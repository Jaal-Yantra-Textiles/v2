import JytLinkFulfillmentService, { estimateWeightGrams } from "../service"
import { LinkBookSchema, LinkRatesSchema } from "../../../api/link/shipping/validators"

const make = (answers: Record<string, any>) => {
  const svc: any = new JytLinkFulfillmentService({}, { carrier: "shiprocket" })
  const calls: { path: string; init: any }[] = []
  svc.request = jest.fn(async (path: string, init: any = {}) => {
    calls.push({ path, init })
    const key = Object.keys(answers).find((k) => path.startsWith(k))
    return key ? answers[key] : {}
  })
  return { svc, calls }
}

describe("jyt-link fulfillment provider (instance side, #343)", () => {
  it("quotes the cheapest INR rate JYT returns for the cart's pincode", async () => {
    const { svc, calls } = make({
      "/link/shipping/rates": { rates: [{ amount: 120, currency_code: "INR" }, { amount: 95, currency_code: "INR" }] },
    })
    const price = await svc.calculatePrice({}, {}, {
      currency_code: "inr",
      shipping_address: { postal_code: "411001", country_code: "in" },
      items: [{ quantity: 2, variant: { weight: 300 } }],
    })
    expect(price).toEqual({ calculated_amount: 95, is_calculated_price_tax_inclusive: true })
    expect(calls[0].init.body).toMatchObject({ destination_pincode: "411001", weight_grams: 600 })
    // The instance never sends a ship-from: JYT decides it.
    expect(calls[0].init.body.from).toBeUndefined()
  })

  it("refuses to quote a non-INR cart rather than quoting rupees as another currency", async () => {
    const { svc } = make({})
    await expect(
      svc.calculatePrice({}, {}, { currency_code: "usd", shipping_address: { postal_code: "10001" }, items: [] })
    ).rejects.toThrow(/INR/)
  })

  it("books through the link with the fulfillment id as the reference and stores the AWB", async () => {
    const { svc, calls } = make({
      "/link/shipping/book": {
        shipment: { id: "lshp_1", carrier: "shiprocket", awb: "AWB9", tracking_url: "https://t", label_url: "https://l" },
      },
    })
    const out = await svc.createFulfillment(
      {},
      [{ line_item_id: "li_1", quantity: 1, title: "Top" }],
      {
        items: [{ id: "li_1", unit_price: 2000, quantity: 1, variant: { weight: 500 } }],
        shipping_address: { first_name: "B", phone: "9000000002", address_1: "2 Road", city: "Pune", province: "MH", postal_code: "411001", country_code: "in" },
      },
      { id: "ful_1" }
    )
    expect(calls[0].path).toBe("/link/shipping/book")
    const body = calls[0].init.body
    expect(body).toMatchObject({ reference_id: "ful_1", carrier: "shiprocket", payment_mode: "prepaid", weight_grams: 500 })
    expect(body.to).toMatchObject({ pincode: "411001", state: "MH", country: "IN" })
    // What the instance sends must pass JYT's strict schema.
    expect(LinkBookSchema.safeParse(body).success).toBe(true)
    expect(out.data).toMatchObject({ waybill: "AWB9", via: "jyt-link", jyt_link_shipment_id: "lshp_1" })
    expect(out.labels[0]).toMatchObject({ tracking_number: "AWB9" })
  })

  it("cancels and fetches labels by AWB through the link", async () => {
    const { svc, calls } = make({ "/link/shipping/label/": { label: { label_url: "https://label" } } })
    await svc.cancelFulfillment({ data: { waybill: "AWB9" } })
    expect(calls[0]).toMatchObject({ path: "/link/shipping/cancel", init: { body: { awb: "AWB9" } } })
    expect(await svc.getFulfillmentDocuments({ waybill: "AWB9" })).toEqual([{ label_url: "https://label" }])
  })

  it("estimates weight from variants, else by count", () => {
    expect(estimateWeightGrams([{ quantity: 2, variant: { weight: 250 } }])).toBe(500)
    expect(estimateWeightGrams([{ quantity: 3 }])).toBe(1400)
  })
})

describe("link request schemas (JYT side)", () => {
  it("refuse a ship-from or partner id from the instance", () => {
    const base = { destination_pincode: "411001", weight_grams: 500 }
    expect(LinkRatesSchema.safeParse(base).success).toBe(true)
    expect(LinkRatesSchema.safeParse({ ...base, origin_pincode: "176215" }).success).toBe(false)
    expect(LinkRatesSchema.safeParse({ ...base, partner_id: "ptr_other" }).success).toBe(false)
  })
})
