/**
 * Scoped store credit (founder, 2026-12-23), end to end against a real
 * database, the real loyalty plugin and the real cart-completion workflow.
 *
 *   give (preview writes nothing) -> list -> a partner's credit is refused in
 *   another partner's store and in JYT's own -> network credit is refused in a
 *   store that opted out -> both apply in the right store -> the order
 *   completes and the balances drop -> who paid is recorded -> a credit that
 *   stopped being valid is refused when the cart is placed -> void -> cancel
 *   gives the credit back.
 *
 * Why integration: the rules are unit-tested, but whether the plugin really
 * debits an account that has no customer on it, whether core copies the credit
 * line to the order, and whether the one completeCart `validate` hook really
 * runs before the debit can only be shown by running them.
 *
 * Run (from apps/backend, with a local Postgres):
 *   pnpm test:integration:http:shared ./integration-tests/http/scoped-store-credit --watchman=false
 */
import { linkSalesChannelsToApiKeyWorkflow } from "@medusajs/medusa/core-flows"
import jwt from "jsonwebtoken"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { createTestCustomer, getCustomerAuthHeaders } from "../helpers/create-customer"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { PARTNER_BILLING_MODULE } from "../../src/modules/partner_billing"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PAYMENT_SCHEDULE_MODULE } from "../../src/modules/payment_schedule"
import { STORE_CREDIT_GRANT_MODULE } from "../../src/modules/store_credit_grant"
import {
  STORE_CREDIT_GIVEN_FROM,
  STORE_CREDIT_GIVEN_HTML,
  STORE_CREDIT_GIVEN_SUBJECT,
  STORE_CREDIT_GIVEN_TEMPLATE,
} from "../../src/lib/store-credit/store-credit-given-template"

jest.setTimeout(240 * 1000)

const PARTNER_PASSWORD = "supersecret"

setupSharedTestSuite(() => {
  describe("scoped store credit", () => {
    const container = () => getSharedTestEnv().getContainer()
    const grantsSvc = () => container().resolve(STORE_CREDIT_GRANT_MODULE) as any

    /** Never throw on a 4xx: the refusals are what is being tested. */
    const soft = { validateStatus: () => true }

    const makePartner = async (label: string) => {
      const { api } = getSharedTestEnv()
      const unique = `${label}-${Date.now()}${Math.random().toString(36).slice(2, 6)}`
      const email = `${unique}@jyt.test`
      await api.post("/auth/partner/emailpass/register", { email, password: PARTNER_PASSWORD })
      let login = await api.post("/auth/partner/emailpass", { email, password: PARTNER_PASSWORD })
      const created = await api.post(
        "/partners",
        { name: `Store ${label}`, handle: `store-${unique}`, admin: { email, first_name: label, last_name: "Partner" } },
        { headers: { Authorization: `Bearer ${login.data.token}` } }
      )
      const partnerId = created.data.partner.id as string
      login = await api.post("/auth/partner/emailpass", { email, password: PARTNER_PASSWORD })
      const headers = { Authorization: `Bearer ${login.data.token}` }

      // The partner's own store: a store on its own sales channel, linked to them.
      const channel = await (container().resolve(Modules.SALES_CHANNEL) as any).createSalesChannels({
        name: `Channel ${unique}`,
      })
      const store = await (container().resolve(Modules.STORE) as any).createStores({
        name: `Store ${label}`,
        default_sales_channel_id: channel.id,
        supported_currencies: [{ currency_code: "inr", is_default: true }],
      })
      await (container().resolve(ContainerRegistrationKeys.LINK) as any).create({
        [PARTNER_MODULE]: { partner_id: partnerId },
        [Modules.STORE]: { store_id: store.id },
      })
      return { partnerId, headers, channelId: channel.id as string }
    }

    const makeCart = async (channelId: string, customer: { id: string; email: string }, amount: number) => {
      const cart = await (container().resolve(Modules.CART) as any).createCarts({
        currency_code: "inr",
        sales_channel_id: channelId,
        customer_id: customer.id,
        email: customer.email,
        items: [{ title: "Handloom piece", quantity: 1, unit_price: amount, requires_shipping: false }],
      })
      return cart.id as string
    }

    const poll = async <T>(read: () => Promise<T>, done: (v: T) => boolean, tries = 60): Promise<T> => {
      let last = await read()
      for (let i = 0; i < tries && !done(last); i++) {
        await new Promise((r) => setTimeout(r, 250))
        last = await read()
      }
      return last
    }

    it("gives, scopes, spends, records who paid, and gives back on cancel", async () => {
      const { api } = getSharedTestEnv()
      await createAdminUser(container())
      const adminHeaders = await getAuthHeaders(api)

      const { customer, email, apiKey } = await createTestCustomer(container())
      const buyer = { id: customer.id as string, email: email as string }
      const customerHeaders = await getCustomerAuthHeaders()

      const A = await makePartner("alpha")
      const B = await makePartner("beta")
      const C = await makePartner("gamma")
      // One of JYT's own stores: a store no partner is linked to.
      const houseChannel = await (container().resolve(Modules.SALES_CHANNEL) as any).createSalesChannels({
        name: `House ${Date.now()}`,
      })
      await (container().resolve(Modules.STORE) as any).createStores({
        name: "JYT house store",
        default_sales_channel_id: houseChannel.id,
        supported_currencies: [{ currency_code: "inr", is_default: true }],
      })
      await linkSalesChannelsToApiKeyWorkflow(container()).run({
        input: { id: apiKey.id, add: [A.channelId, B.channelId, C.channelId, houseChannel.id] },
      })

      const notifications = async () =>
        (await (container().resolve(Modules.NOTIFICATION) as any).listNotifications({ template: STORE_CREDIT_GIVEN_TEMPLATE }))
          .filter((n: any) => n.to === buyer.email)

      // ── 1. Partner A gives ₹300 for their own store ──────────────────────
      // A preview writes nothing and returns the exact email.
      const preview = await api.post(
        "/partners/store-credits",
        { email: buyer.email, amount: 300, note: "Sorry for the delay", preview: true },
        { headers: A.headers }
      )
      expect(preview.status).toBe(200)
      expect(preview.data.preview).toBe(true)
      expect(preview.data.grant).toMatchObject({ scope: "partner", partner_id: A.partnerId, funded_by: "partner", amount: 300 })
      expect(preview.data.email.subject).toBe("You have ₹300.00 to spend at Store alpha")
      expect(preview.data.email.html).toContain("Sorry for the delay")
      expect(preview.data.email.html).toContain("It works only at Store alpha")
      expect(await grantsSvc().listStoreCreditGrants({})).toHaveLength(0)
      expect(await notifications()).toHaveLength(0)

      // No confirm, no credit. A partner cannot choose the scope or who pays.
      expect((await api.post("/partners/store-credits", { email: buyer.email, amount: 300 }, { headers: A.headers, ...soft })).status).toBe(400)
      expect(
        (
          await api.post(
            "/partners/store-credits",
            { email: buyer.email, amount: 300, scope: "network", confirm: true },
            { headers: A.headers, ...soft }
          )
        ).status
      ).toBe(400)
      expect(await grantsSvc().listStoreCreditGrants({})).toHaveLength(0)

      const givenByA = await api.post(
        "/partners/store-credits",
        { email: buyer.email, amount: 300, notify_customer: false, confirm: true },
        { headers: A.headers }
      )
      expect(givenByA.status).toBe(201)
      expect(givenByA.data.grant).toMatchObject({
        scope: "partner",
        partner_id: A.partnerId,
        funded_by: "partner",
        amount: 300,
        remaining: 300,
        status: "active",
        customer_id: buyer.id,
      })
      expect(givenByA.data.email.sent).toBe(false)
      const partnerGrantId = givenByA.data.grant.id as string

      // A sees what they gave; B sees nothing of it and cannot cancel it.
      expect((await api.get("/partners/store-credits", { headers: A.headers })).data.count).toBe(1)
      expect((await api.get("/partners/store-credits", { headers: B.headers })).data.count).toBe(0)
      expect(
        (await api.post(`/partners/store-credits/${partnerGrantId}/void`, { confirm: true }, { headers: B.headers, ...soft })).status
      ).toBe(404)

      // ── 2. A partner's credit works in THEIR store only ──────────────────
      const cartB = await makeCart(B.channelId, buyer, 2000)
      const inB = await api.post(`/store/carts/${cartB}/credits`, {}, { ...customerHeaders, ...soft })
      expect(inB.status).toBe(400)
      expect(inB.data.message).toBe("This credit is for a different store.")

      const cartHouse = await makeCart(houseChannel.id, buyer, 2000)
      const inHouse = await api.post(`/store/carts/${cartHouse}/credits`, {}, { ...customerHeaders, ...soft })
      expect(inHouse.status).toBe(400)
      expect(inHouse.data.message).toBe("This credit is for a different store.")

      // Not signed in: no credit at all.
      expect(
        (await api.get(`/store/carts/${cartB}/credits`, { headers: { "x-publishable-api-key": apiKey.token }, ...soft })).status
      ).toBe(401)

      // ── 3. JYT gives ₹1,000 of network credit, and the customer is emailed ─
      await api.post(
        "/admin/email-templates",
        {
          name: "Store Credit Given",
          template_key: STORE_CREDIT_GIVEN_TEMPLATE,
          subject: STORE_CREDIT_GIVEN_SUBJECT,
          html_content: STORE_CREDIT_GIVEN_HTML,
          from: STORE_CREDIT_GIVEN_FROM,
          variables: { credit_amount: "credit" },
          template_type: "transactional",
        },
        adminHeaders
      )
      expect(
        (await api.post("/admin/store-credits", { email: buyer.email, amount: 1000, scope: "network" }, { ...adminHeaders, ...soft })).status
      ).toBe(400)
      // The scope and who pays cannot disagree.
      expect(
        (
          await api.post(
            "/admin/store-credits",
            { email: buyer.email, amount: 1000, scope: "network", partner_id: A.partnerId, confirm: true },
            { ...adminHeaders, ...soft }
          )
        ).status
      ).toBe(400)
      const givenByJyt = await api.post(
        "/admin/store-credits",
        { email: buyer.email, amount: 1000, scope: "network", confirm: true },
        adminHeaders
      )
      expect(givenByJyt.status).toBe(201)
      expect(givenByJyt.data.grant).toMatchObject({ scope: "network", partner_id: null, funded_by: "jyt", remaining: 1000 })
      expect(givenByJyt.data.email).toMatchObject({ sent: true, to: buyer.email })
      expect(await notifications()).toHaveLength(1)
      const networkGrantId = givenByJyt.data.grant.id as string

      // An address with no customer yet gets a customer row and NO login.
      const stranger = `new-${Date.now()}@jyt.test`
      const toStranger = await api.post(
        "/admin/store-credits",
        { email: stranger, amount: 50, scope: "network", notify_customer: false, confirm: true },
        adminHeaders
      )
      expect(toStranger.data.customer).toMatchObject({ created: true, has_account: false })
      const identities = await (container().resolve(Modules.AUTH) as any).listProviderIdentities({ entity_id: stranger })
      expect(identities).toHaveLength(0)

      const mine = await api.get("/store/credits", customerHeaders)
      expect(mine.data.store_credits).toHaveLength(2)
      expect(mine.data.balances).toEqual([{ currency_code: "inr", network: 1000, partner_stores: 300 }])

      // ── 4. A store that opted out refuses network credit ─────────────────
      expect((await api.get("/partners/store-credit-settings", { headers: C.headers })).data.store_credit_settings).toEqual({
        accepts_network_credit: true,
      })
      const optedOut = await api.post("/partners/store-credit-settings", { accepts_network_credit: false }, { headers: C.headers })
      expect(optedOut.data.store_credit_settings).toEqual({ accepts_network_credit: false })

      const cartC = await makeCart(C.channelId, buyer, 2000)
      const seenInC = (await api.get(`/store/carts/${cartC}/credits`, customerHeaders)).data.store_credit
      expect(seenInC.available_total).toBe(0)
      expect(seenInC.store).toMatchObject({ partner_id: C.partnerId, accepts_network_credit: false })
      expect(seenInC.credits.find((c: any) => c.scope === "network")).toMatchObject({ usable: false, reason: "store_opted_out" })
      expect(seenInC.credits.find((c: any) => c.scope === "partner")).toMatchObject({ usable: false, reason: "other_store" })
      const inC = await api.post(`/store/carts/${cartC}/credits`, {}, { ...customerHeaders, ...soft })
      expect(inC.status).toBe(400)

      // In B (which accepts it) only the network credit counts; A's ₹300 does not.
      const seenInB = (await api.get(`/store/carts/${cartB}/credits`, customerHeaders)).data.store_credit
      expect(seenInB.available_total).toBe(1000)
      expect(
        (await api.post(`/store/carts/${cartB}/credits`, { amount: 1200 }, { ...customerHeaders, ...soft })).status
      ).toBe(400)

      // Someone else's cart: refused.
      const otherCustomer = await (container().resolve(Modules.CUSTOMER) as any).createCustomers({ email: `other-${Date.now()}@jyt.test` })
      const notMine = await makeCart(A.channelId, { id: otherCustomer.id, email: otherCustomer.email }, 500)
      expect((await api.post(`/store/carts/${notMine}/credits`, {}, { ...customerHeaders, ...soft })).status).toBeGreaterThanOrEqual(400)

      // An order paid by deposit: credit is refused there for now.
      const depositCart = await makeCart(A.channelId, buyer, 900)
      await (container().resolve(PAYMENT_SCHEDULE_MODULE) as any).openForCart({
        cart_id: depositCart,
        currency_code: "inr",
        total_due: 900,
        source_type: "manual",
        rail: "manual",
        quote_deposit_pct: 50,
      })
      const onDeposit = await api.post(`/store/carts/${depositCart}/credits`, {}, { ...customerHeaders, ...soft })
      expect(onDeposit.status).toBe(400)
      expect(onDeposit.data.message).toBe("Store credit cannot be used on an order paid by deposit yet.")

      // ── 5. In partner A's store both apply: the partner's own first ──────
      const cartA = await makeCart(A.channelId, buyer, 1100)
      const seenInA = (await api.get(`/store/carts/${cartA}/credits`, customerHeaders)).data.store_credit
      expect(seenInA).toMatchObject({ to_pay: 1100, available_total: 1300, max_applicable: 1100, applied_total: 0, cart_is_yours: true })

      const applied = (await api.post(`/store/carts/${cartA}/credits`, {}, customerHeaders)).data.store_credit
      expect(applied.applied_total).toBe(1100)
      expect(applied.total_after_credit).toBe(0)
      expect(applied.applied).toEqual(
        expect.arrayContaining([
          { credit_id: partnerGrantId, scope: "partner", amount: 300 },
          { credit_id: networkGrantId, scope: "network", amount: 800 },
        ])
      )
      // Nothing is debited until the order is placed.
      expect((await api.get("/store/credits", customerHeaders)).data.balances).toEqual([
        { currency_code: "inr", network: 1000, partner_stores: 300 },
      ])

      // Taking it off and putting it back leaves one set of lines, not two.
      const removed = (await api.delete(`/store/carts/${cartA}/credits`, customerHeaders)).data.store_credit
      expect(removed).toMatchObject({ applied_total: 0, total_after_credit: 1100 })
      const reapplied = (await api.post(`/store/carts/${cartA}/credits`, {}, customerHeaders)).data.store_credit
      expect(reapplied.applied_total).toBe(1100)

      // ── 6. The order completes and the balances drop ─────────────────────
      const completed = await api.post(`/store/carts/${cartA}/complete`, {}, customerHeaders)
      expect(completed.data.type).toBe("order")
      const orderId = completed.data.order.id as string

      const after = await api.get("/store/credits", customerHeaders)
      expect(after.data.balances).toEqual([{ currency_code: "inr", network: 200, partner_stores: 0 }])
      expect(after.data.store_credits.find((c: any) => c.id === partnerGrantId)).toMatchObject({ remaining: 0, status: "spent" })
      expect(after.data.store_credits.find((c: any) => c.id === networkGrantId)).toMatchObject({ remaining: 200, status: "active" })

      // Who paid, on the typed record the payout code reads.
      const redemptions: any[] = await poll(
        () => grantsSvc().listStoreCreditRedemptions({ order_id: orderId }),
        (rows: any[]) => rows.length === 2
      )
      const byGrant = new Map(redemptions.map((r) => [r.grant_id, r]))
      expect(byGrant.get(networkGrantId)).toMatchObject({
        funded_by: "jyt",
        scope: "network",
        store_partner_id: A.partnerId,
        collected_by: "jyt",
      })
      expect(Number(byGrant.get(networkGrantId).amount)).toBe(800)
      expect(Number(byGrant.get(networkGrantId).jyt_owes_partner_amount)).toBe(0)
      expect(byGrant.get(partnerGrantId)).toMatchObject({ funded_by: "partner", grant_partner_id: A.partnerId })
      expect(Number(byGrant.get(partnerGrantId).amount)).toBe(300)

      // JYT's fee base: the buyer paid ₹0, and JYT's own ₹800 goes back in.
      // The partner's own ₹300 does not.
      const fee: any = await poll(
        () => (container().resolve(PARTNER_BILLING_MODULE) as any).findFeeForOrder(orderId),
        (row: any) => !!row
      )
      expect(fee).toBeTruthy()
      expect(fee.partner_id).toBe(A.partnerId)
      expect(Number(fee.order_total)).toBe(800)

      // ── 7. A credit that stopped being valid is refused when placing ─────
      const cartB2 = await makeCart(B.channelId, buyer, 200)
      const appliedInB = (await api.post(`/store/carts/${cartB2}/credits`, {}, customerHeaders)).data.store_credit
      expect(appliedInB).toMatchObject({ applied_total: 200, total_after_credit: 0 })
      await api.post("/partners/store-credit-settings", { accepts_network_credit: false }, { headers: B.headers })
      const refused = await api.post(`/store/carts/${cartB2}/complete`, {}, { ...customerHeaders, ...soft })
      expect(refused.data?.type).not.toBe("order")
      expect(JSON.stringify(refused.data)).toContain("This store does not accept JYT credit.")
      expect((await api.get("/store/credits", customerHeaders)).data.balances).toEqual([
        { currency_code: "inr", network: 200, partner_stores: 0 },
      ])

      // ── 8. Cancelling the order gives the credit back ────────────────────
      const cancelled = await api.post(`/admin/orders/${orderId}/cancel`, {}, { ...adminHeaders, ...soft })
      expect(cancelled.status).toBe(200)
      const restored = await poll(
        async () => (await api.get("/store/credits", customerHeaders)).data.balances,
        (b: any[]) => b?.[0]?.network === 1000 && b?.[0]?.partner_stores === 300
      )
      expect(restored).toEqual([{ currency_code: "inr", network: 1000, partner_stores: 300 }])

      // ── 9. Void: preview changes nothing, confirm takes away what is left ─
      const voidPreview = await api.post(`/admin/store-credits/${networkGrantId}/void`, { preview: true }, adminHeaders)
      expect(voidPreview.data).toMatchObject({ preview: true, voided: false, cancelled_amount: 1000 })
      expect(voidPreview.data.grant.status).toBe("active")
      const voided = await api.post(
        `/admin/store-credits/${networkGrantId}/void`,
        { reason: "Given by mistake", confirm: true },
        adminHeaders
      )
      expect(voided.data).toMatchObject({ voided: true, cancelled_amount: 1000 })
      expect(voided.data.grant).toMatchObject({ status: "voided", remaining: 0, void_reason: "Given by mistake" })
      expect((await api.get("/store/credits", customerHeaders)).data.balances).toEqual([
        { currency_code: "inr", network: 0, partner_stores: 300 },
      ])

      const listed = await api.get(`/admin/store-credits?customer_email=${encodeURIComponent(buyer.email)}`, adminHeaders)
      expect(listed.data.count).toBe(2)
    })

    it("credit given to an address is found after a first sign-in by emailed code, and only then", async () => {
      const { api } = getSharedTestEnv()
      await createAdminUser(container())
      const adminHeaders = await getAuthHeaders(api)
      const { apiKey } = await createTestCustomer(container())

      // Credit is given to an address nobody has signed in with: a guest row.
      const address = `firsttime-${Date.now()}@jyt.test`
      const given = await api.post(
        "/admin/store-credits",
        { email: address, amount: 750, scope: "network", notify_customer: false, confirm: true },
        adminHeaders
      )
      expect(given.data.customer).toMatchObject({ created: true, has_account: false })

      // The first sign-in creates a NEW customer row (an account) for that address.
      const account = await (container().resolve(Modules.CUSTOMER) as any).createCustomers({ email: address, has_account: true })
      expect(account.id).not.toBe(given.data.customer.id)

      const auth: any = container().resolve(Modules.AUTH)
      const headersFor = (identityId: string) => ({
        headers: {
          Authorization: `Bearer ${jwt.sign(
            { actor_id: account.id, actor_type: "customer", auth_identity_id: identityId },
            process.env.JWT_SECRET || "supersecret",
            { expiresIn: "1d" }
          )}`,
          "x-publishable-api-key": apiKey.token,
        },
      })

      // Signed in with a password for that address: the address was only typed,
      // never proved, so the credit is not shown.
      const typed = await auth.createAuthIdentities({
        provider_identities: [{ provider: "emailpass", entity_id: address, provider_metadata: {} }],
        app_metadata: { customer_id: account.id },
      })
      expect((await api.get("/store/credits", headersFor(typed.id))).data.store_credits).toHaveLength(0)

      // Signed in by emailed code: the address is proved, and the credit is theirs.
      const proved = await auth.createAuthIdentities({
        provider_identities: [
          { provider: "email-otp", entity_id: address, provider_metadata: { verified_at: new Date().toISOString() } },
        ],
        app_metadata: { customer_id: account.id },
      })
      const mine = await api.get("/store/credits", headersFor(proved.id))
      expect(mine.data.store_credits).toHaveLength(1)
      expect(mine.data.balances).toEqual([{ currency_code: "inr", network: 750, partner_stores: 0 }])
    })
  })
})
