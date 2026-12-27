/**
 * Shared set-up for the drop-ship maker scenarios (#3096): a seller's shared
 * store, a maker with a login, a drop-ship point and a WhatsApp thread, a real
 * store checkout, and the WhatsApp webhook driven the way Meta calls it.
 *
 * Service calls appear ONLY to arrange state no route can make (marked
 * "arrange:" where used). Everything the scenarios assert goes through HTTP.
 */
import crypto from "crypto"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { markSystemSessionPaidOutOfBand } from "./pick-payment-provider"
import { TEST_PARTNER_PASSWORD, type QuoteFixture } from "./setup-quote-fixture"
import { MESSAGING_MODULE } from "../../src/modules/messaging"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { SOCIAL_PROVIDER_MODULE } from "../../src/modules/social-provider"

/** The app secret the webhook verifies against; set before the server boots. */
export const DS_WA_APP_SECRET = "ds_test_app_secret"

export type Maker = { id: string; phone: string; email: string; headers: { headers: Record<string, string> } }

let phoneSeq = 0

export const attempt = (p: Promise<any>) => p.then((r) => r, (e) => e.response)
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Poll until `pick` returns something truthy (or ~10 s pass). */
export async function eventually<T>(pick: () => Promise<T>, tries = 40): Promise<T> {
  let v: T = await pick()
  for (let i = 0; i < tries && !v; i++) {
    await sleep(250)
    v = await pick()
  }
  return v
}

export function dropshipScenario(env: { api: () => any; container: () => any }) {
  const { api, container } = env

  const makeProducer = async (partnerId: string) => {
    // arrange: plans have no partner-facing route.
    const plans: any = container().resolve(PARTNER_PLAN_MODULE)
    const plan = await plans.createPartnerPlans({
      name: `Producer ${partnerId}`,
      slug: `producer-${partnerId.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}`,
      price: 2000,
      currency_code: "inr",
      features: { producer: true },
    })
    await plans.createPartnerSubscriptions({ partner_id: partnerId, plan_id: plan.id, status: "active", current_period_start: new Date() })
  }

  /** A maker with a login, a warehouse, and a WhatsApp thread they have opted into. */
  const makeMaker = async (opts: { optedIn?: boolean; wroteToday?: boolean } = {}): Promise<Maker> => {
    const unique = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    const email = `dsm-${unique}@jyt.test`
    const phone = `9191000${String(++phoneSeq).padStart(5, "0")}${Math.floor(Math.random() * 10)}`
    await api().post("/auth/partner/emailpass/register", { email, password: TEST_PARTNER_PASSWORD })
    const l1 = await api().post("/auth/partner/emailpass", { email, password: TEST_PARTNER_PASSWORD })
    const p = await api().post(
      "/partners",
      { name: `Kantha Makers ${unique}`, handle: `dsm-${unique}`, admin: { email, first_name: "Rahim", last_name: "M" } },
      { headers: { Authorization: `Bearer ${l1.data.token}` } }
    )
    const id = p.data.partner.id as string
    // arrange: activation and a verified WhatsApp number are staff/Meta steps.
    await (container().resolve(PARTNER_MODULE) as any).updatePartners({
      id,
      status: "active",
      whatsapp_number: phone,
      whatsapp_verified: true,
    })
    const messaging: any = container().resolve(MESSAGING_MODULE)
    // arrange: the thread the maker already has with us (opted in, English).
    const conv = await messaging.createMessagingConversations({
      partner_id: id,
      phone_number: phone,
      title: `Maker ${unique}`,
      status: "active",
      metadata: opts.optedIn === false ? {} : { consent_given: true, language: "en" },
    })
    if (opts.wroteToday !== false) {
      // arrange: they wrote to us today, so the 24-hour window is open.
      await messaging.createMessagingMessages({
        conversation_id: conv.id,
        direction: "inbound",
        sender_name: "Rahim",
        content: "hi",
        message_type: "text",
        status: "delivered",
      })
    }
    const l2 = await api().post("/auth/partner/emailpass", { email, password: TEST_PARTNER_PASSWORD })
    const stock: any = container().resolve(Modules.STOCK_LOCATION)
    // arrange: the maker's workshop address (a courier collects from it).
    const wh = await stock.createStockLocations({
      name: `Kantha workshop ${unique}`,
      address: { address_1: "12 Bolpur Road", city: "Santiniketan", province: "WB", postal_code: "731235", country_code: "in", phone: "+919000000002" },
    })
    const link: any = container().resolve(ContainerRegistrationKeys.LINK)
    await link.create([{ [PARTNER_MODULE]: { partner_id: id }, [Modules.STOCK_LOCATION]: { stock_location_id: wh.id } }])
    return { id, phone, email, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
  }

  /** The seller turns drop-ship on with this maker; a buyer pays for 2; the order lands. */
  const orderFromMaker = async (seller: QuoteFixture, sellerHeaders: any, storeHeaders: any, maker: { id: string }) => {
    const on = await attempt(
      api().post(
        `/partners/products/${seller.productId}/dropship`,
        { supplier_partner_id: maker.id, supplier_pay: { mode: "cut", cut_percent: 15 } },
        sellerHeaders
      )
    )
    expect(on.status).toBe(200)
    const cart = (
      await api().post(
        "/store/carts",
        {
          region_id: seller.regionId,
          email: `buyer-${seller.unique}@jaalyantra.test`,
          items: [{ variant_id: seller.variantA.id, quantity: 2 }],
          shipping_address: {
            first_name: "Quilt", last_name: "Buyer", address_1: "4 Lal Chowk", city: "Srinagar",
            province: "JK", postal_code: "190002", country_code: "in", phone: "+919000000001",
          },
        },
        storeHeaders
      )
    ).data.cart
    const options = (await api().get(`/store/shipping-options?cart_id=${cart.id}`, storeHeaders)).data.shipping_options as any[]
    const courier = options.find((o) => o.provider_id === "delhivery_delhivery")
    expect(courier).toBeTruthy()
    expect((await attempt(api().post(`/store/carts/${cart.id}/shipping-methods`, { option_id: courier.id }, storeHeaders))).status).toBe(200)
    const pc = (await api().post("/store/payment-collections", { cart_id: cart.id }, storeHeaders)).data.payment_collection
    // arrange: the buyer's payment, as a PayU link would mark it.
    await markSystemSessionPaidOutOfBand(container(), pc.id)
    const done = await attempt(api().post(`/store/carts/${cart.id}/complete`, {}, storeHeaders))
    expect(done.data?.type).toBe("order")
    return done.data.order.id as string
  }

  /** App messages one partner got for one order: [channel, trigger], oldest first. */
  const heard = async (partnerId: string, resourceId?: string) => {
    const n: any = container().resolve(Modules.NOTIFICATION)
    const rows = (await n.listNotifications({ receiver_id: partnerId }, { take: 500, order: { created_at: "ASC" } })) as any[]
    // Email rows carry the receiver too; they are counted on their own (`emailsTo`).
    return rows
      .filter((r) => r.channel !== "email" && (!resourceId || r.resource_id === resourceId))
      .map((r) => [r.channel, r.trigger_type])
  }
  const emailsTo = async (to: string, template?: string) => {
    const n: any = container().resolve(Modules.NOTIFICATION)
    const rows = (await n.listNotifications({ to, channel: "email" }, { take: 100 })) as any[]
    return rows.filter((r) => !template || r.template === template)
  }
  const adminFeed = async (titleStart: string) => {
    const n: any = container().resolve(Modules.NOTIFICATION)
    const rows = (await n.listNotifications({ channel: "feed", template: "admin-ui" }, { take: 500 })) as any[]
    return rows.filter((r) => String(r.data?.title || "").startsWith(titleStart))
  }
  /** WhatsApp the code recorded in the maker's thread: [type, context_type, context_id, content]. */
  const threadOut = async (partnerId: string) => {
    const messaging: any = container().resolve(MESSAGING_MODULE)
    const [convs] = await messaging.listAndCountMessagingConversations({ partner_id: partnerId })
    if (!convs.length) return []
    const msgs = (await messaging.listMessagingMessages(
      { conversation_id: convs.map((c: any) => c.id), direction: "outbound" },
      { take: 200, order: { created_at: "ASC" } }
    )) as any[]
    return msgs.map((m) => [m.message_type, m.context_type, m.context_id, String(m.content ?? "")])
  }

  /** Every WhatsApp send, recorded instead of going to Meta. */
  const wa: Array<{ type: string; to: string; payload: any }> = []
  let restoreWa = () => {}
  const spyWhatsApp = () => {
    const sp: any = container().resolve(SOCIAL_PROVIDER_MODULE)
    const whatsapp = sp.getWhatsApp(container())
    const originals = {
      sendTextMessage: whatsapp.sendTextMessage.bind(whatsapp),
      sendInteractiveMessage: whatsapp.sendInteractiveMessage.bind(whatsapp),
      sendTemplateMessage: whatsapp.sendTemplateMessage.bind(whatsapp),
      markAsRead: whatsapp.markAsRead?.bind(whatsapp),
    }
    const record = (type: string) => async (to: string, payload: any) => {
      wa.push({ type, to, payload })
      return { messages: [{ id: `wamid.out_${Date.now()}_${wa.length}` }] }
    }
    whatsapp.sendTextMessage = record("text")
    whatsapp.sendInteractiveMessage = record("interactive")
    whatsapp.sendTemplateMessage = record("template")
    whatsapp.markAsRead = async () => ({ success: true })
    const getters = { r: sp.getWhatsAppForRecipient, p: sp.getWhatsAppForPlatform, i: sp.getWhatsAppForInboundPhoneNumberId }
    sp.getWhatsAppForRecipient = async () => whatsapp
    sp.getWhatsAppForPlatform = async () => whatsapp
    sp.getWhatsAppForInboundPhoneNumberId = async () => whatsapp
    restoreWa = () => {
      Object.assign(whatsapp, originals)
      sp.getWhatsAppForRecipient = getters.r
      sp.getWhatsAppForPlatform = getters.p
      sp.getWhatsAppForInboundPhoneNumberId = getters.i
    }
    wa.length = 0
  }
  const sentTo = (phone: string) => wa.filter((m) => m.to === phone)

  /** Post one inbound WhatsApp message through the real, signed webhook. */
  let inboundSeq = 0
  const inbound = async (
    from: string,
    msg: { text: string } | { button: { id: string; title: string } } | { list: { id: string; title: string } }
  ) => {
    const id = `wamid.in_${Date.now()}_${++inboundSeq}`
    const base: any = { id, from, timestamp: String(Math.floor(Date.now() / 1000)) }
    if ("text" in msg) Object.assign(base, { type: "text", text: { body: msg.text } })
    else if ("button" in msg) Object.assign(base, { type: "interactive", interactive: { type: "button_reply", button_reply: msg.button } })
    else Object.assign(base, { type: "interactive", interactive: { type: "list_reply", list_reply: msg.list } })
    const payload = {
      object: "whatsapp_business_account",
      entry: [
        {
          id: "wabai_test",
          changes: [
            {
              field: "messages",
              value: {
                messaging_product: "whatsapp",
                metadata: { display_phone_number: "15555550000", phone_number_id: "phone_test_ds" },
                contacts: [{ profile: { name: "Maker" }, wa_id: from }],
                messages: [base],
              },
            },
          ],
        },
      ],
    }
    const raw = JSON.stringify(payload)
    const before = wa.length
    const res = await api().post("/webhooks/social/whatsapp", raw, {
      headers: {
        "Content-Type": "application/json",
        "X-Hub-Signature-256": "sha256=" + crypto.createHmac("sha256", DS_WA_APP_SECRET).update(raw).digest("hex"),
      },
      validateStatus: () => true,
      transformRequest: [(d: any) => d],
    })
    expect(res.status).toBe(200)
    // The webhook answers Meta first and handles the message after: wait for the bot's reply.
    await eventually(async () => wa.length > before)
    await sleep(300)
    return wa.slice(before)
  }

  const myShipment = async (maker: { headers: any }, orderId: string) =>
    ((await api().get("/partners/dropship-shipments", maker.headers)).data.shipments as any[]).find((s) => s.order_id === orderId)

  return {
    makeProducer,
    makeMaker,
    orderFromMaker,
    heard,
    emailsTo,
    adminFeed,
    threadOut,
    spyWhatsApp,
    restoreWhatsApp: () => restoreWa(),
    wa,
    sentTo,
    inbound,
    myShipment,
  }
}
