/**
 * Scoped store credit (founder, 2026-12-23), end to end against a real
 * database, the real loyalty plugin and the real cart-completion workflow.
 *
 *   1. give (preview writes nothing) -> list -> scope rules -> apply -> the
 *      order completes and the balances drop -> who paid -> cancel gives back
 *      -> void.
 *   2. Only a PROVEN address owns credit (an account registered for someone
 *      else's address sees none of it).
 *   3. A hand-written order credit line is not a spend: nothing is given back
 *      on cancel and nothing is owed to the partner for it.
 *   4. Credit plus a real payment; one credit on two carts; a credit voided,
 *      expired, put on a deposit order, or someone else's, refused when the
 *      cart is placed; money taken + order refused is made loud.
 *   5. A store's own credit is capped at what the store earns; a shared
 *      channel takes no credit; a retry does not give twice; 30 gives a day.
 *
 * Why integration: the rules are unit-tested, but whether the plugin really
 * debits an account that has no customer on it, what it writes in its ledger,
 * whether core copies the credit line to the order, and whether the one
 * completeCart `validate` hook really runs before the debit can only be shown
 * by running them.
 *
 * Run (from apps/backend, with a local Postgres):
 *   pnpm test:integration:http:shared ./integration-tests/http/scoped-store-credit --watchman=false
 */
import { createCartCreditLinesWorkflow, linkSalesChannelsToApiKeyWorkflow } from "@medusajs/medusa/core-flows"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import jwt from "jsonwebtoken"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { createTestCustomer, getCustomerAuthHeaders } from "../helpers/create-customer"
import { markSystemSessionPaidOutOfBand } from "../helpers/pick-payment-provider"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { PARTNER_BILLING_MODULE } from "../../src/modules/partner_billing"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PAYMENT_SCHEDULE_MODULE } from "../../src/modules/payment_schedule"
import { STORE_CREDIT_GRANT_MODULE } from "../../src/modules/store_credit_grant"
import { listStoreSaleSettlements } from "../../src/lib/seller-store-settlement"
import { STORE_CREDIT_PAYMENT_ISSUES_KEY } from "../../src/lib/store-credit/payment-issue"
import { creditUseOfOrder } from "../../src/lib/store-credit/redemptions"
import { PARTNER_GIVES_PER_DAY } from "../../src/lib/store-credit/rules"
import {
  STORE_CREDIT_GIVEN_FROM,
  STORE_CREDIT_GIVEN_HTML,
  STORE_CREDIT_GIVEN_SUBJECT,
  STORE_CREDIT_GIVEN_TEMPLATE,
} from "../../src/lib/store-credit/store-credit-given-template"

jest.setTimeout(300 * 1000)

const PARTNER_PASSWORD = "supersecret"

setupSharedTestSuite(() => {
  describe("scoped store credit", () => {
    const container = () => getSharedTestEnv().getContainer()
    const grantsSvc = () => container().resolve(STORE_CREDIT_GRANT_MODULE) as any

    /** Never throw on a 4xx: the refusals are what is being tested. */
    const soft = { validateStatus: () => true }

    const makeChannelStore = async (name: string) => {
      const channel = await (container().resolve(Modules.SALES_CHANNEL) as any).createSalesChannels({ name })
      const store = await (container().resolve(Modules.STORE) as any).createStores({
        name,
        default_sales_channel_id: channel.id,
        supported_currencies: [{ currency_code: "inr", is_default: true }],
      })
      return { channelId: channel.id as string, storeId: store.id as string }
    }

    const linkStore = (partnerId: string, storeId: string) =>
      (container().resolve(ContainerRegistrationKeys.LINK) as any).create({
        [PARTNER_MODULE]: { partner_id: partnerId },
        [Modules.STORE]: { store_id: storeId },
      })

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
      const { channelId, storeId } = await makeChannelStore(`Store ${label}`)
      await linkStore(partnerId, storeId)
      return { partnerId, headers, channelId, storeId }
    }

    const makeCart = async (
      channelId: string,
      customer: { id: string; email: string },
      amount: number,
      regionId?: string
    ) => {
      const cart = await (container().resolve(Modules.CART) as any).createCarts({
        currency_code: "inr",
        sales_channel_id: channelId,
        customer_id: customer.id,
        email: customer.email,
        ...(regionId ? { region_id: regionId } : {}),
        items: [{ title: "Handloom piece", quantity: 1, unit_price: amount, requires_shipping: false }],
      })
      return cart.id as string
    }

    /** A sign-in by emailed code: the only thing that proves an address. */
    const signInByCode = async (customerId: string, email: string, publishableKey: string) => {
      const identity = await (container().resolve(Modules.AUTH) as any).createAuthIdentities({
        provider_identities: [
          { provider: "email-otp", entity_id: email, provider_metadata: { verified_at: new Date().toISOString() } },
        ],
        app_metadata: { customer_id: customerId },
      })
      return {
        headers: {
          Authorization: `Bearer ${jwt.sign(
            { actor_id: customerId, actor_type: "customer", auth_identity_id: identity.id },
            process.env.JWT_SECRET || "supersecret",
            { expiresIn: "1d" }
          )}`,
          "x-publishable-api-key": publishableKey,
        },
      }
    }

    /** A sign-in by password for an address: proves nothing about the address. */
    const signInByPassword = async (customerId: string, email: string, publishableKey: string) => {
      const identity = await (container().resolve(Modules.AUTH) as any).createAuthIdentities({
        provider_identities: [{ provider: "emailpass", entity_id: email, provider_metadata: {} }],
        app_metadata: { customer_id: customerId },
      })
      return {
        headers: {
          Authorization: `Bearer ${jwt.sign(
            { actor_id: customerId, actor_type: "customer", auth_identity_id: identity.id },
            process.env.JWT_SECRET || "supersecret",
            { expiresIn: "1d" }
          )}`,
          "x-publishable-api-key": publishableKey,
        },
      }
    }

    const poll = async <T>(read: () => Promise<T>, done: (v: T) => boolean, tries = 60): Promise<T> => {
      let last = await read()
      for (let i = 0; i < tries && !done(last); i++) {
        await new Promise((r) => setTimeout(r, 250))
        last = await read()
      }
      return last
    }

    /** Admin, a buyer who signed in by code, and JYT's own house store. */
    const base = async () => {
      const { api } = getSharedTestEnv()
      await createAdminUser(container())
      const adminHeaders = await getAuthHeaders(api)
      const { customer, email, apiKey } = await createTestCustomer(container())
      const buyer = { id: customer.id as string, email: email as string }
      const customerHeaders = await signInByCode(buyer.id, buyer.email, apiKey.token)
      const house = await makeChannelStore(`House ${Date.now()}`)
      const publish = (channelIds: string[]) =>
        linkSalesChannelsToApiKeyWorkflow(container()).run({ input: { id: apiKey.id, add: channelIds } })
      await publish([house.channelId])
      const give = async (body: Record<string, unknown>) =>
        (
          await api.post(
            "/admin/store-credits",
            { email: buyer.email, scope: "network", notify_customer: false, confirm: true, ...body },
            adminHeaders
          )
        ).data
      const balances = async () => (await api.get("/store/credits", customerHeaders)).data.balances
      return { api, adminHeaders, buyer, apiKey, customerHeaders, house, publish, give, balances }
    }

    /** A region whose carts can be paid with the system provider. */
    const payableRegion = async () => {
      const region = await (container().resolve(Modules.REGION) as any).createRegions({
        name: `India ${Date.now()}`,
        currency_code: "inr",
        countries: [],
      })
      await (container().resolve(ContainerRegistrationKeys.LINK) as any).create({
        [Modules.REGION]: { region_id: region.id },
        [Modules.PAYMENT]: { payment_provider_id: "pp_system_default" },
      })
      return region.id as string
    }

    /** "The buyer paid the rest": a session carrying the marker a paid link sets. */
    const payRest = async (api: any, cartId: string, headers: any) => {
      const coll = (await api.post("/store/payment-collections", { cart_id: cartId }, headers)).data.payment_collection
      await markSystemSessionPaidOutOfBand(container(), coll.id)
      return coll.id as string
    }

    it("gives, scopes, spends, records who paid, and gives back on cancel", async () => {
      const { api, adminHeaders, buyer, apiKey, customerHeaders, house, publish } = await base()
      const A = await makePartner("alpha")
      const B = await makePartner("beta")
      const C = await makePartner("gamma")
      await publish([A.channelId, B.channelId, C.channelId])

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
      // The partner learns nothing about the address: not whether it is a
      // customer, not its id, not its name (the buyer never ordered from them).
      expect(preview.data.customer).toEqual({ email: buyer.email })
      expect(preview.data.email.html).toContain(`Hi ${buyer.email.split("@")[0]},`)
      expect(preview.data.email.html).not.toContain("Hi Test,")
      expect(JSON.stringify(preview.data)).not.toContain(buyer.id)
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
        customer_email: buyer.email,
      })
      expect(givenByA.data.customer).toEqual({ email: buyer.email })
      expect(givenByA.data.grant.customer_id).toBeUndefined()
      expect(givenByA.data.grant.account_id).toBeUndefined()
      expect(givenByA.data.email.sent).toBe(false)
      const partnerGrantId = givenByA.data.grant.id as string

      // A sees what they gave (and no customer id); B sees nothing of it and cannot cancel it.
      const listedByA = await api.get("/partners/store-credits", { headers: A.headers })
      expect(listedByA.data.count).toBe(1)
      expect(listedByA.data.store_credits[0].customer_id).toBeUndefined()
      expect((await api.get("/partners/store-credits", { headers: B.headers })).data.count).toBe(0)
      expect(
        (await api.post(`/partners/store-credits/${partnerGrantId}/void`, { confirm: true }, { headers: B.headers, ...soft })).status
      ).toBe(404)

      // ── 2. A partner's credit works in THEIR store only ──────────────────
      const cartB = await makeCart(B.channelId, buyer, 2000)
      const inB = await api.post(`/store/carts/${cartB}/credits`, {}, { ...customerHeaders, ...soft })
      expect(inB.status).toBe(400)
      expect(inB.data.message).toBe("This credit is for a different store.")

      const cartHouse = await makeCart(house.channelId, buyer, 2000)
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
      expect(mine.data.email_verified).toBe(true)
      expect(mine.data.store_credits).toHaveLength(2)
      expect(mine.data.balances).toEqual([{ currency_code: "inr", network: 1000, partner_stores: 300 }])

      // The same customer signed in by PASSWORD proved no address: no credit shown, none usable.
      const byPassword = await getCustomerAuthHeaders()
      const unproven = await api.get("/store/credits", byPassword)
      expect(unproven.data).toMatchObject({ email_verified: false, store_credits: [], balances: [] })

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
      const onNotMine = await api.post(`/store/carts/${notMine}/credits`, {}, { ...customerHeaders, ...soft })
      expect(onNotMine.status).toBe(400)
      expect(onNotMine.data.message).toBe("Store credit can only be used on your own cart. Sign in and try again.")
      // By password on their own cart: refused, with what to do.
      const cartPw = await makeCart(B.channelId, buyer, 500)
      const pwApply = await api.post(`/store/carts/${cartPw}/credits`, {}, { ...byPassword, ...soft })
      expect(pwApply.status).toBe(400)
      expect(pwApply.data.message).toBe("Sign in with a code sent to your email to use store credit.")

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
      expect(seenInA).toMatchObject({
        to_pay: 1100,
        available_total: 1300,
        max_applicable: 1100,
        applied_total: 0,
        cart_is_yours: true,
        email_verified: true,
        // The store earns ₹1,100 less JYT's 17% (₹187) on this cart: more than the ₹300 held.
        partner_credit_cap: 913,
        partner_credit_cap_message: null,
      })

      const applied = (await api.post(`/store/carts/${cartA}/credits`, {}, customerHeaders)).data.store_credit
      expect(applied.applied_total).toBe(1100)
      expect(applied.total_after_credit).toBe(0)
      expect(applied.removed_from_other_carts).toEqual([])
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
        // The cart whose ledger debits these amounts were read from.
        cart_id: cartA,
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
      expect(refused.status).toBe(400)
      expect(refused.data.message).toContain("This store does not accept JYT credit.")
      expect((await api.get("/store/credits", customerHeaders)).data.balances).toEqual([
        { currency_code: "inr", network: 200, partner_stores: 0 },
      ])

      // ── 8. Cancelling the order gives the credit back, once ──────────────
      const cancelled = await api.post(`/admin/orders/${orderId}/cancel`, {}, { ...adminHeaders, ...soft })
      expect(cancelled.status).toBe(200)
      const restored = await poll(
        async () => (await api.get("/store/credits", customerHeaders)).data.balances,
        (b: any[]) => b?.[0]?.network === 1000 && b?.[0]?.partner_stores === 300
      )
      expect(restored).toEqual([{ currency_code: "inr", network: 1000, partner_stores: 300 }])
      // The claim is one conditional update: a second claim on the same row gets nothing.
      const [row] = await grantsSvc().listStoreCreditRedemptions({ order_id: orderId, grant_id: networkGrantId })
      expect(row.restored_at).toBeTruthy()
      expect(await grantsSvc().claimRedemptionRestore(row.id, 800)).toBe(false)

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

    it("only a PROVEN address owns credit: an account registered for someone else's address gets none of it", async () => {
      const { api, adminHeaders, apiKey, house } = await base()
      const customers: any = container().resolve(Modules.CUSTOMER)

      // ── The attacker registers FIRST, with a password, for an address that is not theirs.
      const address = `owner-${Date.now()}@jyt.test`
      const squatted = await customers.createCustomers({ email: address, has_account: true, first_name: "Mallory" })
      const attacker = await signInByPassword(squatted.id, address, apiKey.token)

      // ── Credit is given to that address AFTER. It is filed under the only account there is: the attacker's.
      const given = await api.post(
        "/admin/store-credits",
        { email: address, amount: 750, scope: "network", notify_customer: false, confirm: true },
        adminHeaders
      )
      expect(given.data.grant.customer_id).toBe(squatted.id)
      const grantId = given.data.grant.id as string

      // The attacker sees none of it and cannot spend it.
      const seen = await api.get("/store/credits", attacker)
      expect(seen.data).toMatchObject({ email_verified: false, store_credits: [], balances: [] })
      const attackerCart = await makeCart(house.channelId, { id: squatted.id, email: address }, 500)
      const onCart = (await api.get(`/store/carts/${attackerCart}/credits`, attacker)).data.store_credit
      expect(onCart).toMatchObject({ available_total: 0, credits: [], email_verified: false })
      const tried = await api.post(`/store/carts/${attackerCart}/credits`, {}, { ...attacker, ...soft })
      expect(tried.status).toBe(400)
      // Even with a credit line forced onto their cart, the order is refused:
      // nobody proved the address on that account.
      const [grantRow] = await grantsSvc().listStoreCreditGrants({ id: grantId })
      await createCartCreditLinesWorkflow(container()).run({
        input: [{ cart_id: attackerCart, amount: 500, reference: "store-credit", reference_id: grantRow.account_id, metadata: {} }] as any,
      })
      const forced = await api.post(`/store/carts/${attackerCart}/complete`, {}, { ...attacker, ...soft })
      expect(forced.status).toBe(400)
      expect(forced.data.message).toContain("This store credit belongs to someone else.")
      expect((await api.get(`/admin/store-credits?customer_email=${encodeURIComponent(address)}`, adminHeaders)).data.store_credits[0].remaining).toBe(750)

      // ── The real owner signs in by a code sent to the address. (The platform
      // attaches that sign-in to the existing account for the address.)
      const owner = await signInByCode(squatted.id, address, apiKey.token)
      const mine = await api.get("/store/credits", owner)
      expect(mine.data.email_verified).toBe(true)
      expect(mine.data.balances).toEqual([{ currency_code: "inr", network: 750, partner_stores: 0 }])
      const ownerCart = await makeCart(house.channelId, { id: squatted.id, email: address }, 500)
      const applied = (await api.post(`/store/carts/${ownerCart}/credits`, {}, owner)).data.store_credit
      expect(applied.applied_total).toBe(500)
      const done = await api.post(`/store/carts/${ownerCart}/complete`, {}, owner)
      expect(done.data.type).toBe("order")
      expect((await api.get("/store/credits", owner)).data.balances).toEqual([{ currency_code: "inr", network: 250, partner_stores: 0 }])

      // The password sign-in still proves nothing.
      expect((await api.get("/store/credits", attacker)).data.store_credits).toHaveLength(0)

      // ── Credit given to an address nobody has an account for: a guest row,
      // found after the first sign-in by code (which makes a NEW customer row).
      const fresh = `firsttime-${Date.now()}@jyt.test`
      const toFresh = await api.post(
        "/admin/store-credits",
        { email: fresh, amount: 120, scope: "network", notify_customer: false, confirm: true },
        adminHeaders
      )
      expect(toFresh.data.customer).toMatchObject({ created: true, has_account: false })
      const account = await customers.createCustomers({ email: fresh, has_account: true })
      expect(account.id).not.toBe(toFresh.data.customer.id)
      const firstTime = await signInByCode(account.id, fresh, apiKey.token)
      expect((await api.get("/store/credits", firstTime)).data.balances).toEqual([
        { currency_code: "inr", network: 120, partner_stores: 0 },
      ])
    })

    it("a hand-written order credit line is not a spend: nothing back on cancel, nothing owed to the partner", async () => {
      const { api, adminHeaders, buyer, customerHeaders, publish, give, balances } = await base()
      const A = await makePartner("alpha")
      await publish([A.channelId])
      const regionId = await payableRegion()
      const orders: any = container().resolve(Modules.ORDER)

      const grant = (await give({ amount: 1000 })).grant
      const accountId = grant.account_id as string

      // ── The routes refuse a credit line that looks like a spend.
      // An order in A's store the buyer really spent ₹100 of JYT credit on.
      const cart = await makeCart(A.channelId, buyer, 100)
      await api.post(`/store/carts/${cart}/credits`, {}, customerHeaders)
      const realOrder = (await api.post(`/store/carts/${cart}/complete`, {}, customerHeaders)).data.order.id as string
      expect(await balances()).toEqual([{ currency_code: "inr", network: 900, partner_stores: 0 }])
      await poll(
        () => grantsSvc().listStoreCreditRedemptions({ order_id: realOrder }),
        (rows: any[]) => rows.length === 1
      )

      for (const reference of ["store-credit", "gift-card", "Store_Credit"]) {
        const viaPartner = await api.post(
          `/partners/orders/${realOrder}/credit-lines`,
          { amount: 100000, reference, reference_id: accountId },
          { headers: A.headers, ...soft }
        )
        expect(viaPartner.status).toBe(400)
        const viaAdmin = await api.post(
          `/admin/orders/${realOrder}/credit-lines`,
          { amount: 100000, reference, reference_id: accountId },
          { ...adminHeaders, ...soft }
        )
        expect(viaAdmin.status).toBe(400)
      }
      // Extra fields no longer reach the order module.
      expect(
        (
          await api.post(
            `/partners/orders/${realOrder}/credit-lines`,
            { amount: 5, reference: "refund", reference_id: realOrder, order_id: "order_someone_else" },
            { headers: A.headers, ...soft }
          )
        ).status
      ).toBe(400)
      // The partner app's own use still works.
      const honest = await api.post(
        `/partners/orders/${realOrder}/credit-lines`,
        { amount: 5, reference: "refund", reference_id: realOrder },
        { headers: A.headers, ...soft }
      )
      expect(honest.status).toBe(200)

      // ── And if a forged line gets in anyway (written straight to the order
      // module here), it changes nothing: the ledger is what counts.
      await orders.createOrderCreditLines({
        order_id: realOrder,
        amount: 100000,
        reference: "store-credit",
        reference_id: accountId,
      })
      expect(await creditUseOfOrder(container(), realOrder)).toEqual({ jyt_funded: 100, partner_funded: 0, jyt_owes_partner: 0 })

      // FORGED LINE -> CANCEL: only the ₹100 really spent comes back, not ₹100,100.
      expect((await api.post(`/admin/orders/${realOrder}/cancel`, {}, { ...adminHeaders, ...soft })).status).toBe(200)
      const back = await poll(balances, (b: any[]) => b?.[0]?.network !== 900)
      expect(back).toEqual([{ currency_code: "inr", network: 1000, partner_stores: 0 }])
      await new Promise((r) => setTimeout(r, 1500))
      expect(await balances()).toEqual([{ currency_code: "inr", network: 1000, partner_stores: 0 }])

      // FORGED LINE -> PAYABLE: an order the PARTNER collected, with no store
      // credit on it at all. A forged ₹100,000 line must not make JYT owe it.
      const paidCart = await makeCart(A.channelId, buyer, 700, regionId)
      const coll = (await api.post("/store/payment-collections", { cart_id: paidCart }, customerHeaders)).data.payment_collection
      const { createPaymentSessionsWorkflow } = await import("@medusajs/medusa/core-flows")
      await createPaymentSessionsWorkflow(container()).run({
        input: {
          payment_collection_id: coll.id,
          provider_id: "pp_system_default",
          // Paid into the partner's own account (what a partner-routed PayU payment carries).
          data: { external_payment: { source: "test-fixture" }, partner_merchant_key: "partners-own-key" },
        },
      })
      const sellerOrder = (await api.post(`/store/carts/${paidCart}/complete`, {}, customerHeaders)).data.order.id as string
      // The system provider keeps no caller data on the payment, so the marker a
      // partner-routed gateway payment carries is written on the row itself.
      const pg: any = container().resolve(ContainerRegistrationKeys.PG_CONNECTION)
      const marked = await pg.raw(
        `update payment set data = ?::jsonb where payment_collection_id = ? returning id`,
        [JSON.stringify({ partner_merchant_key: "partners-own-key" }), coll.id]
      )
      expect(marked.rows).toHaveLength(1)
      await orders.createOrderCreditLines({
        order_id: sellerOrder,
        amount: 100000,
        reference: "store-credit",
        reference_id: accountId,
      })
      expect(await creditUseOfOrder(container(), sellerOrder)).toEqual({ jyt_funded: 0, partner_funded: 0, jyt_owes_partner: 0 })
      expect(await grantsSvc().listStoreCreditRedemptions({ order_id: sellerOrder })).toHaveLength(0)
      const [sale] = await listStoreSaleSettlements(container(), A.partnerId, {
        orderId: sellerOrder,
        includePending: true,
        includePaid: true,
      })
      // The partner collected this one, so nothing is payable on it at all.
      expect(sale).toMatchObject({ collected_by: "seller", status: "seller_collected", network_credit: 0, credit_owed: 0, payable: 0 })
      // Cancelling it gives nothing back either.
      expect((await api.post(`/admin/orders/${sellerOrder}/cancel`, {}, { ...adminHeaders, ...soft })).status).toBe(200)
      await new Promise((r) => setTimeout(r, 1500))
      expect(await balances()).toEqual([{ currency_code: "inr", network: 1000, partner_stores: 0 }])
    })

    it("a forged store-credit line on an order that spent none, then a cancel: not one rupee is given back", async () => {
      const { api, adminHeaders, buyer, customerHeaders, publish, give, balances } = await base()
      const A = await makePartner("alpha")
      await publish([A.channelId])
      const regionId = await payableRegion()

      // ₹1,000 of JYT credit, never spent.
      const grant = (await give({ amount: 1000 })).grant

      // An order in the partner's store, paid in full with money. No credit on it.
      const cart = await makeCart(A.channelId, buyer, 700, regionId)
      await payRest(api, cart, customerHeaders)
      const orderId = (await api.post(`/store/carts/${cart}/complete`, {}, customerHeaders)).data.order.id as string

      // The forged line: "₹100,000 of that credit was spent here".
      await (container().resolve(Modules.ORDER) as any).createOrderCreditLines({
        order_id: orderId,
        amount: 100000,
        reference: "store-credit",
        reference_id: grant.account_id,
      })

      // Cancel. The ledger holds no debit for this order's cart, so nothing
      // is recorded as spent and nothing is given back.
      expect((await api.post(`/admin/orders/${orderId}/cancel`, {}, { ...adminHeaders, ...soft })).status).toBe(200)
      await new Promise((r) => setTimeout(r, 2500))
      expect(await grantsSvc().listStoreCreditRedemptions({ order_id: orderId })).toHaveLength(0)
      expect(await balances()).toEqual([{ currency_code: "inr", network: 1000, partner_stores: 0 }])
      const [listed] = (await api.get(`/admin/store-credits?customer_email=${encodeURIComponent(buyer.email)}`, adminHeaders)).data
        .store_credits
      expect(listed).toMatchObject({ amount: 1000, remaining: 1000 })
    })

    it("credit with a real payment, one credit on two carts, and every refusal when the cart is placed", async () => {
      const { api, adminHeaders, buyer, customerHeaders, house, give, balances } = await base()
      const regionId = await payableRegion()
      const carts: any = container().resolve(Modules.CART)

      // ── Credit pays part, a real payment pays the rest.
      const first = (await give({ amount: 1000 })).grant
      const cart1 = await makeCart(house.channelId, buyer, 1000, regionId)
      const part = (await api.post(`/store/carts/${cart1}/credits`, { amount: 400 }, customerHeaders)).data.store_credit
      expect(part).toMatchObject({ applied_total: 400, total_after_credit: 600 })
      await payRest(api, cart1, customerHeaders)
      const placed = await api.post(`/store/carts/${cart1}/complete`, {}, customerHeaders)
      expect(placed.data.type).toBe("order")
      const order1 = placed.data.order.id as string
      expect(await balances()).toEqual([{ currency_code: "inr", network: 600, partner_stores: 0 }])
      const [paidOrder] = (
        await (container().resolve(ContainerRegistrationKeys.QUERY) as any).graph({
          entity: "order",
          fields: ["id", "total", "payment_collections.payments.amount"],
          filters: { id: order1 },
        })
      ).data
      expect(Number(paidOrder.total)).toBe(600)
      expect(Number(paidOrder.payment_collections[0].payments[0].amount)).toBe(600)
      expect(await creditUseOfOrder(container(), order1)).toEqual({ jyt_funded: 400, partner_funded: 0, jyt_owes_partner: 0 })

      // ── The same credit cannot sit on two open carts.
      const cartX = await makeCart(house.channelId, buyer, 600, regionId)
      const cartY = await makeCart(house.channelId, buyer, 1000, regionId)
      const paymentOf = async (cartId: string) => {
        const [row] = (
          await (container().resolve(ContainerRegistrationKeys.QUERY) as any).graph({
            entity: "cart",
            fields: ["id", "total", "payment_collection.amount", "payment_collection.payment_sessions.id"],
            filters: { id: cartId },
          })
        ).data
        return {
          total: Number(row.total),
          amount: Number(row.payment_collection?.amount),
          sessions: (row.payment_collection?.payment_sessions || []).length,
        }
      }
      const creditLinesOn = async (cartId: string) =>
        (await carts.listCreditLines({ cart_id: cartId, reference: "store-credit" }, { take: 50 })).map((l: any) => ({
          account: l.reference_id,
          amount: Number(l.amount),
        }))

      // X carries ₹500 of the ₹600 credit, and a payment is opened for the ₹100 left.
      const onX = (await api.post(`/store/carts/${cartX}/credits`, { amount: 500 }, customerHeaders)).data.store_credit
      expect(onX).toMatchObject({ applied_total: 500, total_after_credit: 100, removed_from_other_carts: [] })
      await payRest(api, cartX, customerHeaders)
      expect(await paymentOf(cartX)).toEqual({ total: 100, amount: 100, sessions: 1 })

      // Only ₹100 of it goes on Y. X still loses ALL ₹500 of that credit (not
      // just what Y took), and the payment opened for ₹100 is reset to ₹600.
      const partOnY = (await api.post(`/store/carts/${cartY}/credits`, { amount: 100 }, customerHeaders)).data.store_credit
      expect(partOnY).toMatchObject({ applied_total: 100, total_after_credit: 900, removed_from_other_carts: [cartX] })
      expect(await creditLinesOn(cartX)).toEqual([])
      expect(await creditLinesOn(cartY)).toEqual([{ account: first.account_id, amount: 100 }])
      expect(await paymentOf(cartX)).toEqual({ total: 600, amount: 600, sessions: 0 })
      const xNow = (await api.get(`/store/carts/${cartX}/credits`, customerHeaders)).data.store_credit
      expect(xNow).toMatchObject({ applied_total: 0, total_after_credit: 600 })

      const onY = (await api.post(`/store/carts/${cartY}/credits`, {}, customerHeaders)).data.store_credit
      expect(onY).toMatchObject({ applied_total: 600, total_after_credit: 400, removed_from_other_carts: [] })

      // ── VOIDED between apply and paying: the buyer pays the ₹400 left on Y,
      // staff cancel the credit, the order is refused, and that is made LOUD.
      await payRest(api, cartY, customerHeaders)
      await api.post(`/admin/store-credits/${first.id}/void`, { reason: "test", confirm: true }, adminHeaders)
      const refused = await api.post(`/store/carts/${cartY}/complete`, {}, { ...customerHeaders, ...soft })
      expect(refused.status).toBe(400)
      expect(refused.data.message).toContain("This credit was cancelled.")
      const [yRow] = await carts.listCarts({ id: cartY }, { select: ["id", "metadata", "completed_at"] })
      expect(yRow.completed_at).toBeFalsy()
      const issues = yRow.metadata?.[STORE_CREDIT_PAYMENT_ISSUES_KEY]
      expect(issues).toHaveLength(1)
      expect(issues[0].reason).toContain("This credit was cancelled.")
      expect(issues[0].payments).toEqual([{ provider_id: "pp_system_default", reference: null, amount: 400 }])
      const feed: any[] = await (container().resolve(Modules.NOTIFICATION) as any).listNotifications({ channel: "feed" })
      const alert = feed.find((n) => String(n?.data?.title).includes("Payment taken, order not placed"))
      expect(alert).toBeTruthy()
      expect(alert.data.description).toContain(cartY)
      expect(alert.data.description).toContain("INR 400.00")
      // A retry does not stack a second alert.
      await api.post(`/store/carts/${cartY}/complete`, {}, { ...customerHeaders, ...soft })
      const [yAgain] = await carts.listCarts({ id: cartY }, { select: ["id", "metadata"] })
      expect(yAgain.metadata[STORE_CREDIT_PAYMENT_ISSUES_KEY]).toHaveLength(1)

      // A refusal with NO payment taken raises no alert.
      const second = (await give({ amount: 300 })).grant
      const cartE = await makeCart(house.channelId, buyer, 300)
      await api.post(`/store/carts/${cartE}/credits`, {}, customerHeaders)
      // ── EXPIRED between apply and placing.
      await grantsSvc().updateStoreCreditGrants({ id: second.id, expires_at: new Date(Date.now() - 60_000) })
      const expired = await api.post(`/store/carts/${cartE}/complete`, {}, { ...customerHeaders, ...soft })
      expect(expired.status).toBe(400)
      expect(expired.data.message).toContain("This credit has expired.")
      const [eRow] = await carts.listCarts({ id: cartE }, { select: ["id", "metadata"] })
      expect(eRow.metadata?.[STORE_CREDIT_PAYMENT_ISSUES_KEY]).toBeUndefined()
      await grantsSvc().updateStoreCreditGrants({ id: second.id, expires_at: null })

      // ── A DEPOSIT set after the credit went on: refused when placed.
      await (container().resolve(PAYMENT_SCHEDULE_MODULE) as any).openForCart({
        cart_id: cartE,
        currency_code: "inr",
        total_due: 300,
        source_type: "manual",
        rail: "manual",
        quote_deposit_pct: 50,
      })
      const onDeposit = await api.post(`/store/carts/${cartE}/complete`, {}, { ...customerHeaders, ...soft })
      expect(onDeposit.status).toBe(400)
      expect(onDeposit.data.message).toContain("Store credit cannot be used on an order paid by deposit yet.")

      // ── SOMEONE ELSE'S credit, forced onto this buyer's cart: refused when placed.
      const other = (await give({ email: `someone-${Date.now()}@jyt.test`, amount: 200 })).grant
      const cartS = await makeCart(house.channelId, buyer, 200)
      await createCartCreditLinesWorkflow(container()).run({
        input: [{ cart_id: cartS, amount: 200, reference: "store-credit", reference_id: other.account_id, metadata: {} }] as any,
      })
      const stolen = await api.post(`/store/carts/${cartS}/complete`, {}, { ...customerHeaders, ...soft })
      expect(stolen.status).toBe(400)
      expect(stolen.data.message).toContain("This store credit belongs to someone else.")
      expect(
        (await api.get(`/admin/store-credits?customer_email=${encodeURIComponent(other.customer_email)}`, adminHeaders)).data
          .store_credits[0].remaining
      ).toBe(200)
      expect(await balances()).toEqual([{ currency_code: "inr", network: 300, partner_stores: 0 }])
    })

    it("caps a store's own credit, refuses credit on a shared channel, does not give twice on a retry, and limits a partner's gives", async () => {
      const { api, adminHeaders, buyer, customerHeaders, publish, give } = await base()
      const A = await makePartner("alpha")
      const B = await makePartner("beta")
      await publish([A.channelId])

      // ── A retry with the same key returns the first credit and gives nothing new.
      const key = `retry-${Date.now()}`
      const body = { email: buyer.email, amount: 5000, notify_customer: false, confirm: true, idempotency_key: key }
      const once = await api.post("/partners/store-credits", body, { headers: A.headers })
      expect(once.status).toBe(201)
      expect(once.data.replayed).toBe(false)
      const twice = await api.post("/partners/store-credits", body, { headers: A.headers })
      expect(twice.status).toBe(200)
      expect(twice.data).toMatchObject({ replayed: true, given: true })
      expect(twice.data.grant.id).toBe(once.data.grant.id)
      expect(twice.data.email.sent).toBe(false)
      expect(await grantsSvc().listStoreCreditGrants({})).toHaveLength(1)
      // The same key for a different credit is refused, not silently replayed.
      expect(
        (await api.post("/partners/store-credits", { ...body, amount: 6000 }, { headers: A.headers, ...soft })).status
      ).toBe(400)
      // Another giver's use of the same key is their own.
      const byAdmin = await api.post(
        "/admin/store-credits",
        { email: buyer.email, amount: 50, scope: "network", notify_customer: false, confirm: true, idempotency_key: key },
        adminHeaders
      )
      expect(byAdmin.status).toBe(201)
      const adminAgain = await api.post(
        "/admin/store-credits",
        { email: buyer.email, amount: 50, scope: "network", notify_customer: false, confirm: true, idempotency_key: key },
        adminHeaders
      )
      expect(adminAgain.status).toBe(200)
      expect(adminAgain.data.grant.id).toBe(byAdmin.data.grant.id)
      await api.post(`/admin/store-credits/${byAdmin.data.grant.id}/void`, { confirm: true }, adminHeaders)

      // ── The store's OWN credit is capped at what the store earns on the cart.
      // ₹1,000 cart, JYT's fee 17% = ₹170: the store earns ₹830. Of the ₹5,000 held, ₹830 applies.
      const cart = await makeCart(A.channelId, buyer, 1000)
      const seen = (await api.get(`/store/carts/${cart}/credits`, customerHeaders)).data.store_credit
      expect(seen).toMatchObject({
        to_pay: 1000,
        partner_credit_cap: 830,
        available_total: 830,
        max_applicable: 830,
        partner_credit_cap_message: "At most ₹830.00 of Store alpha's own credit can be used on this order.",
      })
      const tooMuch = await api.post(`/store/carts/${cart}/credits`, { amount: 1000 }, { ...customerHeaders, ...soft })
      expect(tooMuch.status).toBe(400)
      expect(tooMuch.data.message).toContain("At most ₹830.00 of Store alpha's own credit can be used on this order.")
      const applied = (await api.post(`/store/carts/${cart}/credits`, {}, customerHeaders)).data.store_credit
      expect(applied).toMatchObject({ applied_total: 830, total_after_credit: 170 })
      // Forced past the cap (a line written around the route): refused when placed.
      const [own] = await grantsSvc().listStoreCreditGrants({ id: once.data.grant.id })
      const forcedCart = await makeCart(A.channelId, buyer, 1000)
      await createCartCreditLinesWorkflow(container()).run({
        input: [{ cart_id: forcedCart, amount: 1000, reference: "store-credit", reference_id: own.account_id, metadata: {} }] as any,
      })
      const forced = await api.post(`/store/carts/${forcedCart}/complete`, {}, { ...customerHeaders, ...soft })
      expect(forced.status).toBe(400)
      expect(forced.data.message).toContain("At most ₹830.00 of Store alpha's own credit can be used on this order.")

      // ── A channel SHARED by two partners' stores: nobody's, so no credit works there.
      const shared = await makeChannelStore(`Shared ${Date.now()}`)
      await linkStore(A.partnerId, shared.storeId)
      const second = await (container().resolve(Modules.STORE) as any).createStores({
        name: "Second store on the shared channel",
        default_sales_channel_id: shared.channelId,
        supported_currencies: [{ currency_code: "inr", is_default: true }],
      })
      await linkStore(B.partnerId, second.id)
      await publish([shared.channelId])
      await give({ amount: 400 })
      const sharedCart = await makeCart(shared.channelId, buyer, 300)
      const inShared = (await api.get(`/store/carts/${sharedCart}/credits`, customerHeaders)).data.store_credit
      expect(inShared.available_total).toBe(0)
      expect(inShared.store).toMatchObject({ partner_id: null, accepts_network_credit: false })
      expect(inShared.credits.find((c: any) => c.scope === "network")).toMatchObject({
        usable: false,
        reason: "store_unclear",
        message: "JYT credit cannot be used in this store yet.",
      })
      const refused = await api.post(`/store/carts/${sharedCart}/credits`, {}, { ...customerHeaders, ...soft })
      expect(refused.status).toBe(400)

      // ── A partner can give 30 times in 24 hours; previews are free.
      const have = (await grantsSvc().listStoreCreditGrants({ created_by_type: "partner", partner_id: A.partnerId })).length
      const filler = Array.from({ length: PARTNER_GIVES_PER_DAY - have }, (_, n) => ({
        customer_id: buyer.id,
        customer_email: buyer.email,
        currency_code: "inr",
        amount: 1,
        scope: "partner",
        partner_id: A.partnerId,
        funded_by: "partner",
        account_id: `sc_acc_filler_${n}`,
        created_by_type: "partner",
      }))
      await grantsSvc().createStoreCreditGrants(filler)
      const limited = await api.post(
        "/partners/store-credits",
        { email: buyer.email, amount: 10, notify_customer: false, confirm: true },
        { headers: A.headers, ...soft }
      )
      expect(limited.status).toBe(429)
      expect(limited.data).toMatchObject({ type: "rate_limited", limit_per_day: PARTNER_GIVES_PER_DAY })
      expect(
        (await api.post("/partners/store-credits", { email: buyer.email, amount: 10, preview: true }, { headers: A.headers })).status
      ).toBe(200)
      // A retry of something already given is not a new give.
      expect((await api.post("/partners/store-credits", body, { headers: A.headers })).status).toBe(200)
      // Another partner is not affected.
      expect((await api.get("/partners/store-credits", { headers: B.headers })).data.count).toBe(0)
    })
  })
})
