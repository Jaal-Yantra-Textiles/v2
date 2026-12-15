import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import * as fs from "fs"
import * as path from "path"
import {
  SELLER_TERMS_VERSION,
  SUPPLY_TERMS_VERSION,
  termsAcceptance,
  withTermsAccepted,
  withTermsAcceptedFor,
} from "../../apps/backend/src/lib/seller-terms"
import {
  mintBody,
  setupQuoteFixture,
  TEST_PARTNER_PASSWORD,
} from "../../apps/backend/integration-tests/helpers/setup-quote-fixture"

/**
 * Fixture for `partner-buying-request-gst.spec.ts` (#2858, 2026-12-15): a
 * buying request whose supplier quote shows its GST and the total to pay.
 *
 * Made the way the real flow makes it: admin posts the request for a producer,
 * the supplier mints its quote from it. The supplier is the integration
 * suite's quote fixture (own store, INR prices, a flat freight option), so the
 * quote is priced and taxed by the same code prod runs.
 *
 * 🔴 Needs the backend RUNNING on :9000 (E2E_BACKEND_URL to override): the
 * HTTP steps go through it. The container is used only where the fixture
 * needs it (the freight option).
 *
 * Run: pnpm --filter @jyt/backend exec medusa exec ../../e2e/helpers/e2e-seed-buying-request.ts
 * Writes apps/backend/.e2e-buying-request-seed.json for the spec.
 */
const SEED_FILE = path.resolve(__dirname, "../../apps/backend/.e2e-buying-request-seed.json")
const BACKEND = process.env.E2E_BACKEND_URL || "http://localhost:9000"
const ADMIN_PASSWORD = "supersecret"

/** The slice of axios the fixture uses, over fetch: `{ data }`, throws on non-2xx. */
const api = {
  async post(url: string, body?: any, opts: { headers?: Record<string, string> } = {}) {
    return call("POST", url, body, opts.headers)
  },
  async get(url: string, opts: { headers?: Record<string, string> } = {}) {
    return call("GET", url, undefined, opts.headers)
  },
}

async function call(method: string, url: string, body?: any, headers: Record<string, string> = {}) {
  const res = await fetch(`${BACKEND}${url}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data: any = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${JSON.stringify(data)}`)
  return { data, status: res.status }
}

async function partnerLogin(email: string) {
  const { data } = await api.post("/auth/partner/emailpass", { email, password: TEST_PARTNER_PASSWORD })
  return { Authorization: `Bearer ${data.token}` }
}

export default async function seedBuyingRequest({ container }: ExecArgs) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const partnerModule: any = container.resolve("partner")
  const userModule: any = container.resolve(Modules.USER)
  const authModule: any = container.resolve(Modules.AUTH)
  const stamp = Date.now()

  // ── Supplier: own store, INR prices, freight ──
  const supplier = await setupQuoteFixture(api, () => container)

  // A product name a reader recognises (the fixture's carries a run stamp).
  const productModule: any = container.resolve(Modules.PRODUCT)
  await productModule.updateProducts(supplier.productId, { title: "Kani Pashmina Shawl" })

  // ── Producer: a partner with no shop ──
  const producerEmail = `e2e-producer-${stamp}@jyt.test`
  await api.post("/auth/partner/emailpass/register", { email: producerEmail, password: TEST_PARTNER_PASSWORD })
  const created = await api.post(
    "/partners",
    {
      name: "Dal Lake Designs",
      handle: `dal-lake-designs-${stamp}`,
      admin: { email: producerEmail, first_name: "Aamir", last_name: "Producer" },
    },
    { headers: await partnerLogin(producerEmail) }
  )
  const producerId: string = created.data.partner.id

  // Names a reader recognises in the screenshots, and both terms accepted so
  // the portal's re-accept gate stays out of the way.
  for (const [id, name] of [
    [supplier.partnerId, "Srinagar Shawl House"],
    [producerId, "Dal Lake Designs"],
  ] as const) {
    const [p] = await partnerModule.listPartners({ id }, { select: ["id", "metadata"] })
    const seller = withTermsAccepted(p.metadata, termsAcceptance(SELLER_TERMS_VERSION, { "user-agent": "e2e-seed" }, null))
    await partnerModule.updatePartners({
      id,
      name,
      metadata: withTermsAcceptedFor("supply", seller, termsAcceptance(SUPPLY_TERMS_VERSION, { "user-agent": "e2e-seed" }, null)),
    })
  }

  // ── Admin who posts the request ──
  const adminEmail = `e2e-buying-admin-${stamp}@jyt.test`
  const user = await userModule.createUsers({ first_name: "E2E", last_name: "Admin", email: adminEmail })
  const reg: any = await authModule.register("emailpass", { body: { email: adminEmail, password: ADMIN_PASSWORD } } as any)
  await authModule.updateAuthIdentities({ id: reg.authIdentity.id, app_metadata: { user_id: user.id } })
  const adminLogin = await api.post("/auth/user/emailpass", { email: adminEmail, password: ADMIN_PASSWORD })
  const adminHeaders = { Authorization: `Bearer ${adminLogin.data.token}` }

  const enquiry = await api.post(
    "/admin/quote-enquiries",
    {
      buyer_partner_id: producerId,
      title: "Pashmina shawls for the spring range",
      quantity: 29,
      supplier_partner_ids: [supplier.partnerId],
    },
    { headers: adminHeaders }
  )
  const enquiryId: string = enquiry.data.enquiry.id

  // ── The supplier quotes from the request ──
  const { buyer_email, ...body } = mintBody(supplier)
  void buyer_email
  const minted = await api.post("/partners/quotes", { ...body, enquiry_id: enquiryId }, { headers: supplier.headers })
  const quote = minted.data.quote

  // What the cards will show. A quote whose tax never worked out would make the
  // screenshots say "Added when you pay", which is not what they are for.
  const view = await api.get(`/partners/enquiries/${enquiryId}`, { headers: await partnerLogin(producerEmail) })
  const q = (view.data.enquiry?.quotes ?? []).find((x: any) => x.id === quote.id)
  logger.info(
    `E2E buying-request seed: landed ${q?.quoted_landed_total} · tax ${JSON.stringify(q?.tax)} · total ${q?.gross_total}`
  )

  const out = {
    producerEmail,
    producerPassword: TEST_PARTNER_PASSWORD,
    producerId,
    supplierEmail: supplier.partnerEmail,
    supplierId: supplier.partnerId,
    adminEmail,
    adminPassword: ADMIN_PASSWORD,
    enquiryId,
    quoteId: quote.id,
    tax: q?.tax ?? null,
    grossTotal: q?.gross_total ?? null,
  }
  fs.writeFileSync(SEED_FILE, JSON.stringify(out, null, 2))
  logger.info(`E2E buying-request seed written to ${SEED_FILE}`)
}
