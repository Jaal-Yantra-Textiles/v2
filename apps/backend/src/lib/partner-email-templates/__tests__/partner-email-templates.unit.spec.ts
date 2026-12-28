/**
 * Settings → Emails: the builder's specs, shared JYT and a
 * dedicated store. The adversarial pass is in
 * partner-email-templates-adversarial.unit.spec.ts.
 */
jest.mock("../../../modules/partner_billing/resolve-retail-partner", () => ({
  resolveRetailPartnerId: async (_c: any, sc: string | null) =>
    ({ sc_partner_a: "partner_a", sc_partner_b: "partner_b" } as Record<string, string>)[sc ?? ""] ?? null,
}))

import { STORE_EMAIL_TEMPLATES, storeTemplateRow } from "../../store-email-templates"
import { __resetStoreEmailBranding } from "../../store-email-templates/branding"
import { PARTNER_EMAILS } from "../catalogue"
import {
  getPartnerEmail,
  listPartnerEmails,
  previewPartnerEmail,
  resetPartnerEmail,
  savePartnerEmail,
} from "../manage"
import { prepareEmail } from "../prepare-email"
import { validatePartnerEmail } from "../validate"
import { fakeContainer, fakeTemplates } from "./fake"

const JYT_ORDER_PLACED = {
  template_key: "order-placed",
  name: "Order placed",
  subject: "Thanks for your order {{orderRef order.display_id}}",
  html_content: "<p>Hi {{customer.first_name}}, JYT got order {{order.display_id}}.</p>",
}

const ENV = { ...process.env }
afterEach(() => {
  process.env = { ...ENV }
  __resetStoreEmailBranding()
})

describe("the catalogue", () => {
  it("is exactly the shop's own set", () => {
    expect(PARTNER_EMAILS.map((e) => e.template_key).sort()).toEqual(
      STORE_EMAIL_TEMPLATES.map((t) => t.template_key).sort()
    )
  })
})

describe("validatePartnerEmail", () => {
  const def = { subject: "Order {{order_display_id}}", html_content: "<p>{{customer_name}} {{#each items}}{{title}}{{/each}}</p>" }
  it("accepts the default's own variables, store.* and helpers", () => {
    expect(
      validatePartnerEmail(
        { subject: "Your order {{orderRef order_display_id}}", html_content: "<p>Hi {{customer_name}} from {{store.name}}</p>{{#each items}}<b>{{title}}</b>{{/each}}" },
        def
      )
    ).toEqual({ ok: true })
  })
  it("names an unknown variable and what is available", () => {
    const r = validatePartnerEmail({ subject: "x", html_content: "<p>{{oder_total}}</p>" }, def) as any
    expect(r.ok).toBe(false)
    expect(r.errors.join(" ")).toMatch(/\{\{oder_total\}\} isn't available in this email/)
    expect(r.errors.join(" ")).toMatch(/\{\{customer_name\}\}/)
  })
  it("refuses broken Handlebars with a clear message", () => {
    const r = validatePartnerEmail({ subject: "x", html_content: "<p>{{#if customer_name}}open</p>" }, def) as any
    expect(r.ok).toBe(false)
    expect(r.errors.join(" ")).toMatch(/broken \{\{…\}\}/)
  })
})

describe("shared JYT", () => {
  beforeEach(() => {
    delete process.env.JYT_INSTANCE_PROFILE
  })

  it("lists every shop email as default until the partner writes their own", async () => {
    const templates = fakeTemplates([JYT_ORDER_PLACED])
    const c: any = fakeContainer({ templates })
    const list = await listPartnerEmails(c, "partner_a")
    expect(list).toHaveLength(PARTNER_EMAILS.length)
    expect(new Set(list.map((e) => e.status))).toEqual(new Set(["default"]))
    expect(list.find((e) => e.template_key === "order-placed")?.audience).toBe("buyer")
  })

  it("shows JYT's wording as the starting point and saves the partner's own as a partner row", async () => {
    const templates = fakeTemplates([JYT_ORDER_PLACED])
    const c: any = fakeContainer({ templates })
    const before = await getPartnerEmail(c, "partner_a", "order-placed")
    expect(before.status).toBe("default")
    expect(before.subject).toBe(JYT_ORDER_PLACED.subject)

    const after = await savePartnerEmail(c, "partner_a", "order-placed", {
      subject: "Order {{orderRef order.display_id}} from {{store.name}}",
      html_content: "<p>Hello {{customer.first_name}}, thank you!</p>",
    })
    expect(after.status).toBe("customised")
    const own = templates.rows.filter((r: any) => r.partner_id === "partner_a")
    expect(own).toHaveLength(1)
    // JYT's own row is untouched.
    expect(templates.rows.find((r: any) => r.partner_id === null).subject).toBe(JYT_ORDER_PLACED.subject)
    expect((await listPartnerEmails(c, "partner_a")).find((e) => e.template_key === "order-placed")?.status).toBe("customised")
  })

  it("sends the partner's wording for their order, with their shop's details", async () => {
    const templates = fakeTemplates([JYT_ORDER_PLACED])
    const c: any = fakeContainer({ templates, orders: { order_1: { sales_channel_id: "sc_partner_a" } } })
    await savePartnerEmail(c, "partner_a", "order-placed", {
      subject: "Order {{order.display_id}} is in",
      html_content: "<p>Hello {{customer.first_name}}</p>",
    })
    const out = await prepareEmail(c, {
      templateKey: "order-placed",
      data: { order: { id: "order_1", display_id: 7 }, customer: { first_name: "Asha" } },
    })
    expect(out.subject).toBe("Order 7 is in")
    expect(out.html_content).toBe("<p>Hello Asha</p>")
    expect(out.sender_partner_id).toBe("partner_a")
  })

  it("previews unsaved text with sample data", async () => {
    const templates = fakeTemplates([JYT_ORDER_PLACED])
    const c: any = fakeContainer({ templates })
    const p = await previewPartnerEmail(c, "partner_a", "order-placed", {
      subject: "Hi {{customer.first_name}}",
      html_content: "<p>{{order.display_id}}</p>",
    })
    expect(p).toEqual({ subject: "Hi Asha", html: "<p>1042</p>" })
  })
})

describe("a dedicated store", () => {
  beforeEach(() => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    process.env.JYT_LINK_PARTNER_ID = "partner_a"
  })

  const installed = () =>
    STORE_EMAIL_TEMPLATES.map((t) => {
      const { metadata, ...row } = storeTemplateRow(t)
      return { ...row, metadata }
    })

  it("lists the instance's own rows: default when untouched, off when removed", async () => {
    const seed: any[] = installed()
    seed.find((r: any) => r.template_key === "order-refunded")!.deleted_at = new Date()
    const templates = fakeTemplates(seed)
    const c: any = fakeContainer({ templates })
    const list = await listPartnerEmails(c, "partner_a")
    expect(list.find((e) => e.template_key === "order-placed")?.status).toBe("default")
    expect(list.find((e) => e.template_key === "order-refunded")?.status).toBe("off")
  })

  it("an edit is saved on the instance's row and reads as customised; reset writes the shipped wording back", async () => {
    const templates = fakeTemplates(installed())
    const c: any = fakeContainer({ templates })
    const saved = await savePartnerEmail(c, "partner_a", "order-placed", {
      subject: "{{store.name}}: order received",
      html_content: "<p>Thank you</p>",
    })
    expect(saved.status).toBe("customised")
    expect(templates.rows.filter((r: any) => r.template_key === "order-placed")).toHaveLength(1)
    expect(templates.rows.some((r: any) => r.partner_id)).toBe(false)

    const reset = await resetPartnerEmail(c, "partner_a", "order-placed")
    const shipped = STORE_EMAIL_TEMPLATES.find((t) => t.template_key === "order-placed")!
    expect(reset.status).toBe("default")
    expect(reset.subject).toBe(shipped.subject)
  })

  it("reset brings back an email the shop removed", async () => {
    const seed: any[] = installed()
    seed.find((r: any) => r.template_key === "order-refunded")!.deleted_at = new Date()
    const templates = fakeTemplates(seed)
    const c: any = fakeContainer({ templates })
    const back = await resetPartnerEmail(c, "partner_a", "order-refunded")
    expect(back.status).toBe("default")
  })
})
