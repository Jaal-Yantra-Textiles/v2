import fs from "node:fs"
import path from "node:path"

import * as Handlebars from "handlebars"

import { registerEmailTemplateHelpers } from "../../../workflows/email/steps/fetch-email-template"
import { EMAIL_TEMPLATES_MODULE } from "../../../modules/email_templates"
import {
  NOT_IN_STORE_SET,
  STORE_EMAIL_TEMPLATES,
  STORE_EMAIL_TEMPLATES_SOURCE,
  STORE_EMAIL_TEMPLATES_VERSION,
  STORE_EMAIL_TEMPLATE_KEYS,
  buildStoreEmailBranding,
  storeTemplateRow,
} from ".."
import { installStoreEmailTemplates, planStoreTemplate } from "../install"

const SRC = path.resolve(__dirname, "../../..")
const JYT_WORDS = /jaal\s*yantra|jaalyantra|cicilabel|\bJYT\b/i

/** Every .ts under src that runs in the server (not tests, seeds, or the admin UI bundle). */
function serverSources(dir = SRC, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) {
      if (["__tests__", "scripts", "node_modules", "store-email-templates"].includes(e.name)) continue
      if (p === path.join(SRC, "admin")) continue // the dashboard bundle, not the server
      serverSources(p, out)
    } else if (/\.ts$/.test(e.name) && !/\.spec\.ts$/.test(e.name)) {
      out.push(p)
    }
  }
  return out
}

/** Template keys the code sends: `template…: "key"`, `TEMPLATE… = "key"`, `trySend(c, to, "key"`. */
function sentKeys(): Map<string, string> {
  const found = new Map<string, string>()
  const patterns = [
    /(?:template|templateKey|template_key|TEMPLATE_KEY|TEMPLATE)[A-Za-z_]*\s*[:=]\s*["']([a-z0-9]+(?:-[a-z0-9]+)+)["']/g,
    /trySend\([^,]+,[^,]+,\s*["']([a-z0-9]+(?:-[a-z0-9]+)+)["']/g,
  ]
  for (const f of serverSources()) {
    const text = fs.readFileSync(f, "utf8")
    for (const re of patterns) {
      for (const m of text.matchAll(re)) {
        if (!found.has(m[1])) found.set(m[1], path.relative(SRC, f))
      }
    }
  }
  return found
}

const BRAND = buildStoreEmailBranding({
  partner: { name: "Sila Studio", storefront_domain: "sila.you", whatsapp_number: "+91 90000 00000" },
  theme: { colors: { primary: "#7a2e1d" } },
  env: { STORE_SUPPORT_EMAIL: "hello@sila.you" },
  now: new Date("2026-12-27T00:00:00Z"),
})

const render = (t: { subject: string; html_content: string }, data: Record<string, any>) => {
  registerEmailTemplateHelpers()
  const vars = { ...data, store: BRAND }
  return {
    subject: Handlebars.compile(t.subject)(vars),
    html: Handlebars.compile(t.html_content)(vars),
  }
}

describe("the store email set: which keys", () => {
  it("every key the code sends is either in the store set or listed as not a store's, with a reason", () => {
    const sent = sentKeys()
    expect(sent.size).toBeGreaterThan(40) // the scan itself works
    const unclassified = [...sent.entries()]
      .filter(([k]) => !STORE_EMAIL_TEMPLATE_KEYS.includes(k) && !(k in NOT_IN_STORE_SET))
      .map(([k, f]) => `${k} (${f})`)
    expect(unclassified).toEqual([])
    // …and the not-a-store list holds no key the code no longer sends.
    expect(Object.keys(NOT_IN_STORE_SET).filter((k) => !sent.has(k))).toEqual([])
  })

  it("every key in the store set has a sender in the code, and none is also on the not-a-store list", () => {
    const sent = sentKeys()
    const all = serverSources().map((f) => fs.readFileSync(f, "utf8")).join("\n")
    const noSender = STORE_EMAIL_TEMPLATE_KEYS.filter((k) => !sent.has(k) && !all.includes(`"${k}"`) && !all.includes(`'${k}'`))
    expect(noSender).toEqual([])
    expect(STORE_EMAIL_TEMPLATE_KEYS.filter((k) => k in NOT_IN_STORE_SET)).toEqual([])
    expect(new Set(STORE_EMAIL_TEMPLATE_KEYS).size).toBe(STORE_EMAIL_TEMPLATE_KEYS.length)
  })

  it("covers the order updates from placed to delivered, money, account and the shop owner", () => {
    expect(STORE_EMAIL_TEMPLATE_KEYS).toEqual(
      expect.arrayContaining([
        "order-placed",
        "order-canceled",
        "order-edit-confirmed",
        "order-fulfillment-procured",
        "order-shipment-created",
        "order-shipment-delivered",
        "order-pickup-handed-over",
        "order-refunded",
        "order-payment-link",
        "order-invoice",
        "password-reset",
        "customer-login-code",
        "partner-order-placed",
      ])
    )
  })
})

describe("the store email set: branding", () => {
  it("no template names JYT, Jaal Yantra, jaalyantra.com or cicilabel", () => {
    for (const t of STORE_EMAIL_TEMPLATES) {
      expect(`${t.template_key}: ${t.subject} ${t.html_content}`).not.toMatch(JYT_WORDS)
    }
  })

  it("every template compiles and renders with the store's name, address and colour", () => {
    for (const t of STORE_EMAIL_TEMPLATES) {
      const out = render(t, { order_display_id: 5024, order_id: "5024", customer_first_name: "Asha" })
      expect(out.html).toContain("Sila Studio")
      expect(out.html).toContain("https://sila.you")
      expect(out.html).toContain("#7a2e1d")
      expect(out.html).toContain("hello@sila.you")
      expect(out.html).not.toMatch(JYT_WORDS)
      expect(out.subject).not.toMatch(/\{\{|\}\}/)
    }
  })

  it("order-placed reads the variables its sender passes", () => {
    const t = STORE_EMAIL_TEMPLATES.find((x) => x.template_key === "order-placed")!
    const out = render(t, {
      customer_first_name: "Asha",
      order_display_id: "#5024",
      order_total: "₹8,000.00",
      items: [{ title: "Silk top", variant: "M", quantity: 1, line_total: "₹8,000.00", thumbnail: null }],
      payment: { paid: "₹8,000.00", method: "UPI via PayU", balance_due: null },
      delivery: { address_lines: ["Asha K", "Mumbai"], pickup: null, made_to_order: false },
    })
    expect(out.subject).toBe("Thank you for your order #5024 · Sila Studio")
    expect(out.html).toContain("Hi Asha,")
    expect(out.html).toContain("Silk top")
    expect(out.html).toContain("UPI via PayU")
  })

  it("order-shipment-created shows the tracking link and the order number once", () => {
    const t = STORE_EMAIL_TEMPLATES.find((x) => x.template_key === "order-shipment-created")!
    const out = render(t, {
      customer_name: "Asha K",
      order_id: 5024,
      tracking_links: [{ url: "https://track.example/7D1", label: "7D1" }],
      tracking_numbers: ["7D1"],
      items: [{ title: "Silk top", quantity: 1 }],
    })
    expect(out.subject).toBe("Your order #5024 is on its way")
    expect(out.html).toContain('href="https://track.example/7D1"')
    expect(out.html).not.toContain("##")
  })

  it("the store's name falls back from theme to partner to store row, and the URL from env to domains", () => {
    expect(buildStoreEmailBranding({ theme: { branding: { store_name: "Theme Name" } }, partner: { name: "P" }, env: {} }).name).toBe("Theme Name")
    expect(buildStoreEmailBranding({ partner: { name: "P" }, storeName: "S", env: {} }).name).toBe("P")
    expect(buildStoreEmailBranding({ storeName: "S", env: {} }).name).toBe("S")
    expect(
      buildStoreEmailBranding({
        partner: { storefront_domain: "a.cicilabel.com", custom_domain: "sila.you", custom_domain_verified: true },
        env: { JYT_LINK_STOREFRONT_URL: "https://shop.sila.you/" },
      }).url
    ).toBe("https://shop.sila.you")
    expect(
      buildStoreEmailBranding({
        partner: { storefront_domain: "a.example.com", custom_domain: "sila.you", custom_domain_verified: true },
        env: {},
      }).url
    ).toBe("https://sila.you")
    expect(
      buildStoreEmailBranding({ partner: { storefront_domain: "a.example.com", custom_domain: "sila.you" }, env: {} }).url
    ).toBe("https://a.example.com")
  })

  it("replies go to the shop: support email, then reply-to env, then the partner admin; a bad colour falls back", () => {
    const b = buildStoreEmailBranding({
      partner: { admins: [{ email: "owner@sila.you" }] },
      theme: { colors: { primary: "red; background:url(x)" } },
      env: {},
    })
    expect(b.support_email).toBe("owner@sila.you")
    expect(b.primary_color).toBe("#1f1f1f")
    expect(buildStoreEmailBranding({ env: { EMAIL_REPLY_TO: "Sila <care@sila.you>" } }).support_email).toBe("care@sila.you")
  })

  it("installs with an empty sender, so the provider sends from the instance's own address", () => {
    for (const t of STORE_EMAIL_TEMPLATES) expect(storeTemplateRow(t).from).toBe("")
  })
})

describe("installing the store set", () => {
  const ENV = process.env.JYT_INSTANCE_PROFILE
  afterEach(() => {
    if (ENV === undefined) delete process.env.JYT_INSTANCE_PROFILE
    else process.env.JYT_INSTANCE_PROFILE = ENV
  })

  const fakeService = (initial: any[] = []) => {
    const rows = initial.map((r, i) => ({ id: `et_${i}`, locale: "en", is_active: true, ...r }))
    const svc = {
      rows,
      created: [] as any[],
      updated: [] as any[],
      listEmailTemplates: jest.fn(async (f: any) =>
        rows.filter((r) => f.template_key.includes(r.template_key) && r.locale === f.locale)
      ),
      createEmailTemplates: jest.fn(async (d: any) => {
        const row = { id: `et_new_${rows.length}`, ...d }
        rows.push(row)
        svc.created.push(row)
        return row
      }),
      updateEmailTemplates: jest.fn(async (d: any) => {
        const row = rows.find((r) => r.id === d.id)!
        Object.assign(row, d)
        svc.updated.push(d)
        return row
      }),
    }
    return svc
  }
  const containerWith = (svc: any) =>
    ({ resolve: (k: string) => (k === EMAIL_TEMPLATES_MODULE ? svc : null) }) as any

  it("does nothing on JYT", async () => {
    delete process.env.JYT_INSTANCE_PROFILE
    const svc = fakeService()
    const r = await installStoreEmailTemplates(containerWith(svc))
    expect(r).toEqual({ ran: false, reason: expect.any(String) })
    expect(svc.listEmailTemplates).not.toHaveBeenCalled()
    expect(svc.createEmailTemplates).not.toHaveBeenCalled()
  })

  it("on a store, creates every missing key once, stamped with its source and version", async () => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    const svc = fakeService()
    const first: any = await installStoreEmailTemplates(containerWith(svc))
    expect(first.created.sort()).toEqual([...STORE_EMAIL_TEMPLATE_KEYS].sort())
    expect(svc.created[0].metadata).toMatchObject({
      source: STORE_EMAIL_TEMPLATES_SOURCE,
      version: STORE_EMAIL_TEMPLATES_VERSION,
      content_hash: expect.any(String),
    })

    const second: any = await installStoreEmailTemplates(containerWith(svc))
    expect(second.created).toEqual([])
    expect(second.skipped.every((s: any) => s.reason === "present")).toBe(true)
  })

  it("never replaces a row the shop edited or made, even when asked to refresh", async () => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    const placed = STORE_EMAIL_TEMPLATES.find((t) => t.template_key === "order-placed")!
    const edited = { ...storeTemplateRow(placed), subject: "Our own words" }
    edited.metadata = { ...edited.metadata, version: 0 }
    const own = { template_key: "order-canceled", subject: "Mine", html_content: "<p>mine</p>", from: "a@b.c", metadata: null }
    const svc = fakeService([edited, own])

    const r: any = await installStoreEmailTemplates(containerWith(svc), { updateUntouched: true })
    expect(r.skipped).toEqual(
      expect.arrayContaining([
        { template_key: "order-placed", reason: "edited", version: 0 },
        { template_key: "order-canceled", reason: "own", version: undefined },
      ])
    )
    expect(svc.updateEmailTemplates).not.toHaveBeenCalled()
    expect(svc.rows.find((x) => x.template_key === "order-placed")!.subject).toBe("Our own words")
    expect(svc.rows.find((x) => x.template_key === "order-canceled")!.subject).toBe("Mine")
    expect(r.created).not.toContain("order-placed")
  })

  it("an untouched row from an older version is refreshed only when asked; switched off stays off", async () => {
    const placed = STORE_EMAIL_TEMPLATES.find((t) => t.template_key === "order-placed")!
    const old = storeTemplateRow(placed)
    old.metadata = { ...old.metadata, version: STORE_EMAIL_TEMPLATES_VERSION - 1 }
    expect(planStoreTemplate({ ...old, is_active: false })).toEqual({
      action: "skip",
      reason: "outdated",
      version: STORE_EMAIL_TEMPLATES_VERSION - 1,
    })
    expect(planStoreTemplate(old, { updateUntouched: true })).toEqual({ action: "update" })

    process.env.JYT_INSTANCE_PROFILE = "store"
    const svc = fakeService([{ ...old, is_active: false }])
    const r: any = await installStoreEmailTemplates(containerWith(svc), { updateUntouched: true })
    expect(r.updated).toEqual(["order-placed"])
    expect(svc.updated[0]).not.toHaveProperty("is_active")
  })
})
