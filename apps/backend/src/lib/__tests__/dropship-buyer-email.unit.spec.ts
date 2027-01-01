import * as Handlebars from "handlebars"

import {
  carrierDisplayName,
  DROPSHIP_PREPARING_TEMPLATE,
  dropshipPreparingEmailData,
  emailBuyerDropshipPreparing,
} from "../dropship-buyer-email"

const order5024 = {
  id: "order_1",
  display_id: 5024,
  email: "buyer@example.com",
  metadata: {
    dropship_supplier: { partner_id: "maker_1", location_id: "sloc_1" },
    dropship_supplier_pay: { total: 4203.39 },
  },
  shipping_address: { first_name: "Kamala" },
  items: [{ title: "Kantha Quilt — White Cotton, Queen", detail: { quantity: 1 } }],
  fulfillments: [
    {
      id: "ful_1",
      canceled_at: null,
      created_at: "2026-12-07T10:52:44Z",
      data: { carrier: "dtdc", waybill: "7D138870716" },
      labels: [{ tracking_number: "7D138870716", tracking_url: "https://cicilabel.com/track/7D138870716" }],
    },
  ],
}

function fakeContainer(order: any) {
  const sent: any[] = []
  const graph = jest.fn(async ({ entity }: any) => {
    if (entity === "order") return { data: order ? [order] : [] }
    if (entity === "partners") return { data: [{ id: "maker_1", name: "Loomcraft Fabric Studio" }] }
    if (entity === "stock_location") {
      return { data: [{ id: "sloc_1", address: { city: "Murshidabad", province: "West Bengal" } }] }
    }
    return { data: [] }
  })
  const container = {
    resolve: (key: string) => {
      if (key === "query") return { graph }
      if (key === "logger") return { info: jest.fn(), warn: jest.fn() }
      if (key === "email_templates") {
        return { getTemplateByKey: async () => { throw new Error("not found") } }
      }
      if (key === "notification") return { createNotifications: async (n: any) => sent.push(n) }
      throw new Error(`unexpected resolve ${key}`)
    },
  }
  return { container, sent }
}

describe("drop-ship buyer 'being prepared' email", () => {
  it("names the courier the way buyers know it", () => {
    expect(carrierDisplayName("dtdc")).toBe("DTDC")
    expect(carrierDisplayName("bluedart")).toBe("Blue Dart")
    expect(carrierDisplayName("ekart")).toBe("Ekart")
    expect(carrierDisplayName("")).toBe("Courier")
  })

  it("builds maker, place, items, courier and AWB", () => {
    const d = dropshipPreparingEmailData({
      order: order5024,
      maker_name: "Loomcraft Fabric Studio",
      maker_city: "Murshidabad",
      maker_province: "West Bengal",
      carrier: "dtdc",
      awb: "7D138870716",
      tracking_url: "https://cicilabel.com/track/7D138870716",
      now: new Date("2026-12-07T00:00:00Z"),
    })
    expect(d).toMatchObject({
      customer_name: "Kamala",
      order_display_id: "#5024",
      maker_name: "Loomcraft Fabric Studio",
      maker_place: "Murshidabad, West Bengal",
      items: [{ title: "Kantha Quilt — White Cotton, Queen", quantity: 1 }],
      carrier: "DTDC",
      awb: "7D138870716",
      current_year: "2026",
    })
  })

  it("the built-in template renders the facts and drops the place line when unknown", () => {
    const d = dropshipPreparingEmailData({
      order: order5024,
      maker_name: "Loomcraft Fabric Studio",
      carrier: "dtdc",
      awb: "7D138870716",
      tracking_url: "",
    })
    const html = Handlebars.compile(DROPSHIP_PREPARING_TEMPLATE.html_content)(d)
    const subject = Handlebars.compile(DROPSHIP_PREPARING_TEMPLATE.subject)(d)
    expect(subject).toBe("Loomcraft Fabric Studio is preparing your order #5024")
    expect(html).toContain("7D138870716")
    expect(html).toContain("DTDC")
    expect(html).toContain("1 × Kantha Quilt")
    expect(html).not.toContain(" in ,")
    expect(html).not.toContain("Track your parcel")
  })

  it("sends once per order and waybill, with the tracking link and no prices", async () => {
    const { container, sent } = fakeContainer(order5024)
    const r = await emailBuyerDropshipPreparing(container, "order_1")
    expect(r).toMatchObject({ sent: true, to: "buyer@example.com", awb: "7D138870716" })
    expect(sent).toHaveLength(1)
    const n = sent[0]
    expect(n.idempotency_key).toBe("dropship-preparing:order_1:7D138870716")
    expect(n.channel).toBe("email")
    expect(n.data._template_subject).toBe("Loomcraft Fabric Studio is preparing your order #5024")
    expect(n.data._template_html_content).toContain("Murshidabad, West Bengal")
    expect(n.data._template_html_content).toContain("https://cicilabel.com/track/7D138870716")
    expect(n.data._template_html_content).not.toContain("4203")
  })

  it("dry run builds the mail and sends nothing", async () => {
    const { container, sent } = fakeContainer(order5024)
    const r = await emailBuyerDropshipPreparing(container, "order_1", { dryRun: true })
    expect(r).toMatchObject({ sent: false, to: "buyer@example.com", awb: "7D138870716" })
    expect(sent).toHaveLength(0)
  })

  it("sends nothing without a waybill, or on an order that is not drop-ship", async () => {
    const noAwb = { ...order5024, fulfillments: [] }
    const a = fakeContainer(noAwb)
    expect(await emailBuyerDropshipPreparing(a.container, "order_1")).toMatchObject({ sent: false })
    expect(a.sent).toHaveLength(0)

    const house = { ...order5024, metadata: {} }
    const b = fakeContainer(house)
    expect(await emailBuyerDropshipPreparing(b.container, "order_1")).toMatchObject({ sent: false })
    expect(b.sent).toHaveLength(0)
  })

  it("skips a cancelled fulfilment's waybill", async () => {
    const cancelled = {
      ...order5024,
      fulfillments: [{ ...order5024.fulfillments[0], canceled_at: "2026-12-07T11:00:00Z" }],
    }
    const { container, sent } = fakeContainer(cancelled)
    expect(await emailBuyerDropshipPreparing(container, "order_1")).toMatchObject({ sent: false })
    expect(sent).toHaveLength(0)
  })
})
