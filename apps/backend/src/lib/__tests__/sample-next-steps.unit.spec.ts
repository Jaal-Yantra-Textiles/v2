import {
  buyerKind,
  composeSampleNextStepsEmail,
  isSampleProductType,
  sendSampleNextSteps,
} from "../sample-next-steps"

jest.mock("../../workflows/feedback/lib/resolve-feedback-store", () => ({
  resolveFeedbackStoreForOrder: async () => ({ origin: "https://neelkala.example", store_name: "Neelkala", source: "partner" }),
}))
jest.mock("../partner-plan-features", () => ({
  PLAN_FEATURE_PRODUCER: "producer",
  partnerHasPlanFeature: async (_c: any, id: string) => id === "partner_producer",
}))

const base = {
  customer_name: "Asha",
  order_display: "#1042",
  samples: ["Fabric Swatch Set"],
  store_name: "Neelkala",
  store_url: "https://neelkala.example",
  portal_url: "https://partner.jaalyantra.com/",
  year: 2026,
}

describe("sample next steps (#2732)", () => {
  it("recognises Sample / Swatch types only", () => {
    expect(isSampleProductType("Sample")).toBe(true)
    expect(isSampleProductType(" swatch ")).toBe(true)
    expect(isSampleProductType("Saree")).toBe(false)
    expect(isSampleProductType(null)).toBe(false)
  })

  it("picks the version by who the buyer is", () => {
    expect(buyerKind({ partner_id: "p", is_producer: true })).toBe("producer")
    expect(buyerKind({ partner_id: "p", is_producer: false })).toBe("partner")
    expect(buyerKind({ partner_id: null, is_producer: false })).toBe("new")
  })

  it("each version points to the right next step, and all offer finished pieces", () => {
    const p = composeSampleNextStepsEmail({ ...base, kind: "producer" }).html
    const q = composeSampleNextStepsEmail({ ...base, kind: "partner" }).html
    const n = composeSampleNextStepsEmail({ ...base, kind: "new" }).html
    expect(p).toContain("https://partner.jaalyantra.com/orders/purchases/create")
    expect(q).toContain("https://partner.jaalyantra.com/settings/plan")
    expect(n).toContain("https://partner.jaalyantra.com/register")
    for (const h of [p, q, n]) {
      expect(h).toContain("Rather buy the finished pieces?")
      expect(h).toContain("through Neelkala")
      expect(h).toContain("#1042")
    }
  })

  it("escapes buyer-supplied text", () => {
    const h = composeSampleNextStepsEmail({ ...base, kind: "new", customer_name: "<b>x</b>" }).html
    expect(h).not.toContain("<b>x</b>")
  })

  const container = (opts: { productType: string | null; email?: string | null; partner?: string | null }) => {
    const sent: any[] = []
    const graph = async ({ entity }: any) => {
      if (entity === "fulfillment") return { data: [{ id: "ful_1", order: { id: "order_1" } }] }
      if (entity === "order")
        return {
          data: [
            {
              id: "order_1",
              display_id: 7,
              email: opts.email === undefined ? "Buyer@Example.com" : opts.email,
              metadata: {},
              shipping_address: { first_name: "Asha" },
              items: [{ product_id: "prod_1", product_title: "Fabric Swatch Set", product_type: null }],
            },
          ],
        }
      if (entity === "product") return { data: [{ id: "prod_1", type: opts.productType ? { value: opts.productType } : null }] }
      if (entity === "partner_admin") return { data: opts.partner ? [{ id: "pa", partner: { id: opts.partner } }] : [] }
      return { data: [] }
    }
    return {
      sent,
      resolve: (k: string) =>
        k === "query" ? { graph } : { createNotifications: async (n: any) => sent.push(n) },
    }
  }

  it("sends once-per-order email for a sample, by buyer kind", async () => {
    const c = container({ productType: "Sample", partner: "partner_producer" })
    const r = await sendSampleNextSteps(c, { fulfillment_id: "ful_1" })
    expect(r).toMatchObject({ sent: true, kind: "producer" })
    expect(c.sent[0]).toMatchObject({
      to: "Buyer@Example.com",
      channel: "email",
      idempotency_key: "sample-next-steps:order_1",
    })
    expect(c.sent[0].data._template_html_content).toContain("/orders/purchases/create")

    const other = container({ productType: "Sample", partner: "partner_plain" })
    expect((await sendSampleNextSteps(other, { fulfillment_id: "ful_1" })).kind).toBe("partner")
    const stranger = container({ productType: "Sample" })
    expect((await sendSampleNextSteps(stranger, { fulfillment_id: "ful_1" })).kind).toBe("new")
  })

  it("sends nothing for a normal order, without an email, or when muted", async () => {
    const normal = container({ productType: "Saree" })
    expect(await sendSampleNextSteps(normal, { fulfillment_id: "ful_1" })).toMatchObject({ sent: false })
    expect(normal.sent).toHaveLength(0)
    const noEmail = container({ productType: "Sample", email: null })
    expect((await sendSampleNextSteps(noEmail, { fulfillment_id: "ful_1" })).sent).toBe(false)
    const muted = container({ productType: "Sample" })
    expect((await sendSampleNextSteps(muted, { fulfillment_id: "ful_1", no_notification: true })).sent).toBe(false)
    expect(muted.sent).toHaveLength(0)
  })
})
