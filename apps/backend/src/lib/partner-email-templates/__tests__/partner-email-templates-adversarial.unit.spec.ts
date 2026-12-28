/**
 * Adversarial pass (founder 2026-12-28): try to break Settings → Emails.
 * Each test is a way a partner, a bug or a broken edit could reach someone
 * else's buyers, JYT's own emails, or nobody at all.
 */
jest.mock("../../../modules/partner_billing/resolve-retail-partner", () => ({
  resolveRetailPartnerId: async (_c: any, sc: string | null) =>
    ({ sc_partner_a: "partner_a", sc_partner_b: "partner_b" } as Record<string, string>)[sc ?? ""] ?? null,
}))

import EmailTemplatesService from "../../../modules/email_templates/service"
import { STORE_EMAIL_TEMPLATES, storeTemplateRow, NOT_IN_STORE_SET } from "../../store-email-templates"
import { __resetStoreEmailBranding } from "../../store-email-templates/branding"
import {
  getPartnerEmail,
  partnerAdminEmail,
  resetPartnerEmail,
  savePartnerEmail,
  sendPartnerTestEmail,
} from "../manage"
import { prepareEmail } from "../prepare-email"
import { fakeContainer, fakeTemplates } from "./fake"

const JYT_ROWS = [
  {
    template_key: "order-placed",
    name: "Order placed",
    subject: "JYT order {{order.display_id}}",
    html_content: "<p>JYT says hi {{customer.first_name}}</p>",
  },
  {
    template_key: "design-approved",
    name: "Design approved",
    subject: "Your design",
    html_content: "<p>internal</p>",
  },
]

const ORDERS = {
  order_a: { sales_channel_id: "sc_partner_a" },
  order_b: { sales_channel_id: "sc_partner_b" },
  order_jyt: { sales_channel_id: "sc_jyt" },
}

const ENV = { ...process.env }
beforeEach(() => {
  delete process.env.JYT_INSTANCE_PROFILE
  delete process.env.JYT_LINK_PARTNER_ID
})
afterEach(() => {
  process.env = { ...ENV }
  __resetStoreEmailBranding()
})

const orderData = (id: string) => ({ order: { id, display_id: 9 }, customer: { first_name: "Ravi" } })

async function partnerAWrote(c: any, html = "<p>A's own words for {{customer.first_name}}</p>") {
  await savePartnerEmail(c, "partner_a", "order-placed", { subject: "From shop A", html_content: html })
}

describe("another partner's wording", () => {
  it("is never what partner B sees: B gets JYT's default, not A's text", async () => {
    const templates = fakeTemplates(JYT_ROWS)
    const c: any = fakeContainer({ templates, orders: ORDERS })
    await partnerAWrote(c)
    const b = await getPartnerEmail(c, "partner_b", "order-placed")
    expect(b.status).toBe("default")
    expect(b.subject).toBe("JYT order {{order.display_id}}")
  })

  it("B's reset never removes A's wording", async () => {
    const templates = fakeTemplates(JYT_ROWS)
    const c: any = fakeContainer({ templates, orders: ORDERS })
    await partnerAWrote(c)
    await resetPartnerEmail(c, "partner_b", "order-placed")
    expect((await getPartnerEmail(c, "partner_a", "order-placed")).status).toBe("customised")
  })

  it("never reaches partner B's buyers or JYT's own buyers", async () => {
    const templates = fakeTemplates(JYT_ROWS)
    const c: any = fakeContainer({ templates, orders: ORDERS })
    await partnerAWrote(c)

    const toB = await prepareEmail(c, { templateKey: "order-placed", data: orderData("order_b") })
    const toJyt = await prepareEmail(c, { templateKey: "order-placed", data: orderData("order_jyt") })
    const noOrder = await prepareEmail(c, { templateKey: "order-placed", data: { customer: { first_name: "Ravi" } } })
    for (const out of [toB, toJyt, noOrder]) {
      expect(out.subject).toBe("JYT order " + (out === noOrder ? "" : "9"))
      expect(out.html_content).not.toMatch(/A's own words/)
    }
    expect(toJyt.sender_partner_id).toBeUndefined()

    const toA = await prepareEmail(c, { templateKey: "order-placed", data: orderData("order_a") })
    expect(toA.subject).toBe("From shop A")
  })

  it("JYT's own send never picks a partner row, even when that row comes first", async () => {
    const templates = fakeTemplates([
      { ...JYT_ROWS[0], partner_id: "partner_a", subject: "From shop A", html_content: "<p>A</p>" },
      ...JYT_ROWS,
    ])
    const c: any = fakeContainer({ templates, orders: ORDERS })
    const toJyt = await prepareEmail(c, { templateKey: "order-placed", data: orderData("order_jyt") })
    expect(toJyt.subject).toBe("JYT order 9")
    const toB = await prepareEmail(c, { templateKey: "order-placed", data: orderData("order_b") })
    expect(toB.subject).toBe("JYT order 9")
  })

  it("getTemplateByKey (every JYT send) reads JYT's rows only, even when a partner's row is the only active one", async () => {
    const calls: any[] = []
    const fake = {
      async listAndCountEmailTemplates(filters: any) {
        calls.push(filters)
        return [[], 0]
      },
    }
    await expect(EmailTemplatesService.prototype.getTemplateByKey.call(fake, "order-placed")).rejects.toThrow()
    expect(calls.length).toBeGreaterThan(0)
    for (const f of calls) expect(f).toHaveProperty("partner_id", null)

    const templates = fakeTemplates([])
    const c: any = fakeContainer({ templates, orders: ORDERS })
    await savePartnerEmail(c, "partner_a", "order-placed", { subject: "A only", html_content: "<p>A</p>" }).catch(() => undefined)
    // With no JYT row, a JYT send fails loudly as before: it never borrows A's.
    await expect(templates.getTemplateByKey("order-placed")).rejects.toThrow(/not found/i)
  })
})

describe("emails a partner may not word", () => {
  it.each([
    ["a JYT-internal key", "design-approved"],
    ["a key from the not-in-store list", Object.keys(NOT_IN_STORE_SET)[0]],
    ["an unknown key", "nope"],
    ["a path trick", "../order-placed"],
  ])("refuses %s with a 404, read or write", async (_label, key) => {
    const templates = fakeTemplates(JYT_ROWS)
    const c: any = fakeContainer({ templates })
    await expect(getPartnerEmail(c, "partner_a", key)).rejects.toMatchObject({ type: "not_found" })
    await expect(
      savePartnerEmail(c, "partner_a", key, { subject: "x", html_content: "<p>x</p>" })
    ).rejects.toMatchObject({ type: "not_found" })
    await expect(resetPartnerEmail(c, "partner_a", key)).rejects.toMatchObject({ type: "not_found" })
    expect(templates.rows.filter((r: any) => r.partner_id)).toHaveLength(0)
  })

  it("on a dedicated store, a partner who is not the store's owner gets 404", async () => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    process.env.JYT_LINK_PARTNER_ID = "partner_a"
    const templates = fakeTemplates(STORE_EMAIL_TEMPLATES.map((t) => storeTemplateRow(t)))
    const c: any = fakeContainer({ templates })
    await expect(getPartnerEmail(c, "partner_b", "order-placed")).rejects.toMatchObject({ type: "not_found" })
  })
})

describe("unsafe wording", () => {
  it.each([
    ["<script>alert(1)</script>", /Scripts aren't allowed/],
    ['<img src=x onerror="alert(1)">', /Event handlers/],
    ['<a href="javascript:alert(1)">x</a>', /Links must start/],
    ['<iframe src="https://x.test"></iframe>', /Frames/],
    ["<p>{{{customer.first_name}}}</p>", /raw values/],
    ["<p>{{> partial}}</p>", /Partials/],
    ["<p>{{process.env.SECRET}}</p>", /isn't available/],
  ])("refuses %s and saves nothing", async (html, why) => {
    const templates = fakeTemplates(JYT_ROWS)
    const c: any = fakeContainer({ templates })
    await expect(
      savePartnerEmail(c, "partner_a", "order-placed", { subject: "Hi", html_content: html })
    ).rejects.toMatchObject({ type: "invalid_data", message: expect.stringMatching(why) })
    expect(templates.rows.filter((r: any) => r.partner_id)).toHaveLength(0)
  })
})

describe("a wording that breaks at send time", () => {
  it("shared: the buyer still gets JYT's default", async () => {
    const templates = fakeTemplates(JYT_ROWS)
    const c: any = fakeContainer({ templates, orders: ORDERS })
    await partnerAWrote(c)
    // Corrupt the saved row behind the validator's back (an old row, a DB edit).
    templates.rows.find((r: any) => r.partner_id === "partner_a").html_content = "<p>{{#each}}"
    const errors = jest.spyOn(console, "error").mockImplementation(() => undefined)
    const out = await prepareEmail(c, { templateKey: "order-placed", data: orderData("order_a") })
    expect(out.html_content).toBe("<p>JYT says hi Ravi</p>")
    expect(errors.mock.calls.flat().join(" ")).toMatch(/sent the default instead/)
    errors.mockRestore()
  })

  it("dedicated store: the shop's edit falls back to the shipped wording", async () => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    const rows = STORE_EMAIL_TEMPLATES.map((t) => storeTemplateRow(t))
    rows.find((r: any) => r.template_key === "order-canceled")!.html_content = "<p>{{#if}}"
    const templates = fakeTemplates(rows)
    const c: any = fakeContainer({ templates })
    const errors = jest.spyOn(console, "error").mockImplementation(() => undefined)
    const out = await prepareEmail(c, { templateKey: "order-canceled", data: orderData("order_x") })
    expect(out.html_content).not.toBe("<p>{{#if}}")
    expect(out.html_content.length).toBeGreaterThan(100)
    errors.mockRestore()
  })
})

describe("a test send", () => {
  const partner = { id: "partner_a", admins: [{ email: "Owner@ShopA.test" }] }

  it("goes only to the signed-in admin's own address", async () => {
    const templates = fakeTemplates(JYT_ROWS)
    const c: any = fakeContainer({ templates, identities: { ai_owner: "owner@shopa.test" } })
    const to = await partnerAdminEmail(c, partner, "ai_owner")
    expect(to).toBe("Owner@ShopA.test")
    await sendPartnerTestEmail(c, "partner_a", "order-placed", to)
    expect(c.notifications.sent).toHaveLength(1)
    expect(c.notifications.sent[0].to).toBe("Owner@ShopA.test")
    expect(c.notifications.sent[0].data._template_subject).toMatch(/^\[Test\] /)
  })

  it("is refused for a session that is not one of this partner's admins", async () => {
    const templates = fakeTemplates(JYT_ROWS)
    const c: any = fakeContainer({ templates, identities: { ai_other: "someone@else.test" } })
    await expect(partnerAdminEmail(c, partner, "ai_other")).rejects.toMatchObject({ type: "not_allowed" })
    await expect(partnerAdminEmail(c, partner, undefined)).rejects.toMatchObject({ type: "unauthorized" })
    expect(c.notifications.sent).toHaveLength(0)
  })
})

describe("reset", () => {
  it("shared: removes the partner's wording and the next send is JYT's default", async () => {
    const templates = fakeTemplates(JYT_ROWS)
    const c: any = fakeContainer({ templates, orders: ORDERS })
    await partnerAWrote(c)
    const back = await resetPartnerEmail(c, "partner_a", "order-placed")
    expect(back.status).toBe("default")
    const out = await prepareEmail(c, { templateKey: "order-placed", data: orderData("order_a") })
    expect(out.subject).toBe("JYT order 9")
  })
})
