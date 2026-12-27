/**
 * Shared set-up for the producer ↔ maker scenario specs: partners with a login
 * and a WhatsApp thread, a producer plan, maker rates, own warehouses, PayU
 * settles, and readers for every message a partner got.
 *
 * Used by producer-stages-stall-scenario, producer-maker-responses-edge-scenario
 * and producer-transfers-locations-scenario.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { MESSAGING_MODULE } from "../../src/modules/messaging"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { SOCIAL_PROVIDER_MODULE } from "../../src/modules/social-provider"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"

export type ScenarioPartner = { id: string; phone: string; headers: { headers: Record<string, string> } }

const PASSWORD = "supersecret"
let phoneSeq = 0

export function producerScenario(api: any, getContainer: () => any) {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
  /** Subscribers run after the response: give them time before counting. */
  const quiet = () => sleep(1500)
  const fail = (p: Promise<any>) => p.catch((e: any) => e.response)

  const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean, ms = 20000): Promise<T> => {
    const end = Date.now() + ms
    let v = await read()
    while (!ok(v) && Date.now() < end) {
      await sleep(300)
      v = await read()
    }
    return v
  }

  const partner = async (tag: string): Promise<ScenarioPartner> => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `pscen-${unique}@jyt.test`
    const phone = `9180000${String(++phoneSeq).padStart(5, "0")}`
    await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
    const l1 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
    const res = await api.post(
      "/partners",
      { name: `Partner ${unique}`, handle: `pscen-${unique}`, admin: { email, first_name: "Asha", last_name: tag } },
      { headers: { Authorization: `Bearer ${l1.data.token}` } }
    )
    const id = res.data.partner.id as string
    await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({
      id,
      status: "active",
      whatsapp_number: phone,
      whatsapp_verified: true,
    })
    await (getContainer().resolve(MESSAGING_MODULE) as any).createMessagingConversations({
      partner_id: id,
      phone_number: phone,
      title: `Partner ${tag}`,
      status: "active",
    })
    const l2 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
    return { id, phone, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
  }

  const makeProducer = async (partnerId: string) => {
    const plans: any = getContainer().resolve(PARTNER_PLAN_MODULE)
    const plan = await plans.createPartnerPlans({
      name: `Producer plan ${partnerId}`,
      slug: `producer-${partnerId.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}`,
      price: 2000,
      currency_code: "inr",
      features: { producer: true },
    })
    await plans.createPartnerSubscriptions({
      partner_id: partnerId,
      plan_id: plan.id,
      status: "active",
      current_period_start: new Date(),
    })
  }

  const rate = (partnerId: string, technique: string, price_low = 800, price_high = 1500) =>
    createCapabilityRateWorkflow(getContainer()).run({
      input: {
        partner_id: partnerId,
        technique,
        unit: "piece",
        price_low,
        price_high,
        setup_fee: 0,
        lead_days: 10,
        source: "partner_quoted",
        status: "confirmed",
      } as any,
    })

  /** A stock location of the partner's own. */
  const warehouse = async (admin: any, partnerId: string, name: string) => {
    const created = await api.post("/admin/stock-locations", { name: `${name} ${partnerId.slice(-6)}` }, admin)
    const id = created.data.stock_location.id as string
    const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
    await link.create([
      { [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: id } },
    ])
    return id
  }

  const design = async (producer: ScenarioPartner, name: string) =>
    (
      await api.post(
        "/partners/designs",
        { name, description: "scenario", design_type: "Original", priority: "High" },
        producer.headers
      )
    ).data.design.id as string

  // PayU stand-in: the settle path re-verifies with PayU; injected here.
  const payuPaid = async () => ({ paid: true, status: "success", amount: null, raw: {} })
  const pendingPayment = async (billId: string) => {
    const rows = await (getContainer().resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillPayments({
      bill_id: billId,
      status: "pending",
    })
    return rows[0] as any
  }
  const settle = async (paymentId: string, txnid = `T-${paymentId}`) =>
    processPayuLinkWebhook(
      getContainer(),
      { status: "success", udf1: `pbill:${paymentId}`, txnid },
      { verifyTransaction: payuPaid as any }
    )
  /** Pay whatever is open on the bill now (deposit, or full, or balance). */
  const payBill = async (billId: string) => {
    const row = await pendingPayment(billId)
    if (!row) throw new Error(`No pending payment on bill ${billId}`)
    const out = await settle(row.id)
    if (!out.completed) throw new Error(`Payment ${row.id} did not settle: ${JSON.stringify(out)}`)
    return row.id as string
  }

  const jobOf = async (billId: string) => {
    const bills: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
    const [job] = await bills.listPurchaseBillJobs({ bill_id: billId })
    return job as any
  }
  const run = (id: string) => (getContainer().resolve("production_runs") as any).retrieveProductionRun(id)

  /** Every app message one partner got: [channel, trigger, title], oldest first. */
  const heard = async (partnerId: string) => {
    const n: any = getContainer().resolve(Modules.NOTIFICATION)
    const rows = (await n.listNotifications(
      { receiver_id: partnerId },
      { take: 500, order: { created_at: "ASC" } }
    )) as any[]
    return rows.map((r) => [r.channel, r.trigger_type, r.data?.title] as [string, string, string])
  }
  const feedOf = async (partnerId: string, trigger: string) => {
    const n: any = getContainer().resolve(Modules.NOTIFICATION)
    return ((await n.listNotifications({ receiver_id: partnerId, trigger_type: trigger }, { take: 50 })) as any[]).filter(
      (r) => r.channel === "feed"
    )
  }
  /** WhatsApp the code recorded as sent: [context_type, context_id, text]. */
  const whatsappTo = async (partnerId: string) => {
    const messaging: any = getContainer().resolve(MESSAGING_MODULE)
    const [convs] = await messaging.listAndCountMessagingConversations({ partner_id: partnerId })
    if (!convs.length) return [] as Array<[string, string, string]>
    const msgs = (await messaging.listMessagingMessages(
      { conversation_id: convs.map((c: any) => c.id), direction: "outbound" },
      { take: 200, order: { created_at: "ASC" } }
    )) as any[]
    return msgs.map((m) => [m.context_type, m.context_id, String(m.content ?? "")] as [string, string, string])
  }

  /** WhatsApp records instead of sending. Call in beforeEach; returns the restore. */
  const stubWhatsApp = () => {
    const sp: any = getContainer().resolve(SOCIAL_PROVIDER_MODULE)
    const whatsapp = sp.getWhatsApp(getContainer())
    const originals = {
      sendTextMessage: whatsapp.sendTextMessage.bind(whatsapp),
      sendInteractiveMessage: whatsapp.sendInteractiveMessage.bind(whatsapp),
      sendTemplateMessage: whatsapp.sendTemplateMessage.bind(whatsapp),
    }
    const sent: Array<{ type: string; to: string }> = []
    const record = (type: string) => async (to: string) => {
      sent.push({ type, to })
      return { messages: [{ id: `wamid.mock_${Date.now()}_${sent.length}` }] }
    }
    whatsapp.sendTextMessage = record("text")
    whatsapp.sendInteractiveMessage = record("interactive")
    whatsapp.sendTemplateMessage = record("template")
    const getters = { r: sp.getWhatsAppForRecipient, p: sp.getWhatsAppForPlatform }
    sp.getWhatsAppForRecipient = async () => whatsapp
    sp.getWhatsAppForPlatform = async () => whatsapp
    return {
      sent,
      restore: () => {
        Object.assign(whatsapp, originals)
        sp.getWhatsAppForRecipient = getters.r
        sp.getWhatsAppForPlatform = getters.p
      },
    }
  }

  /** Accept → start → finish → complete with the count made. */
  const makeIt = async (maker: ScenarioPartner, runId: string, produced: number, extra: Record<string, unknown> = {}) => {
    for (const step of ["accept", "start", "finish"]) {
      const r = await fail(api.post(`/partners/production-runs/${runId}/${step}`, {}, maker.headers))
      if (r.status !== 200) throw new Error(`${step} on ${runId}: ${r.status} ${JSON.stringify(r.data)}`)
    }
    const done = await fail(
      api.post(`/partners/production-runs/${runId}/complete`, { produced_quantity: produced, ...extra }, maker.headers)
    )
    if (done.status !== 200) throw new Error(`complete on ${runId}: ${done.status} ${JSON.stringify(done.data)}`)
    return done.data.production_run
  }

  /** Wait until the quality-check task for a job is open (subscribers are async). */
  const checkOpened = async (jobId: string) => {
    const bills: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
    return until(
      async () => (await bills.listPurchaseBillJobs({ id: jobId }))[0],
      (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming"
    )
  }

  const level = async (itemId: string, locationId: string) => {
    const inventory: any = getContainer().resolve(Modules.INVENTORY)
    const [row] = await inventory.listInventoryLevels({ inventory_item_id: itemId, location_id: locationId })
    return Number(row?.stocked_quantity ?? 0)
  }

  return {
    sleep,
    quiet,
    fail,
    until,
    partner,
    makeProducer,
    rate,
    warehouse,
    design,
    payuPaid,
    pendingPayment,
    settle,
    payBill,
    jobOf,
    run,
    heard,
    feedOf,
    whatsappTo,
    stubWhatsApp,
    makeIt,
    checkOpened,
    level,
  }
}
