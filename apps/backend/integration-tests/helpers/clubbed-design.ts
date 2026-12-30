/**
 * The founder's clubbing scenario, set up through real routes: a producer with
 * a design, a weaver who sells fabric, JYT's own fabric, and makers who price
 * the work. Used by the clubbed-price scenario and its adversarial spec.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { createAdminUser, getAuthHeaders } from "./create-admin-user"
import { ensureHouseStoreRegion } from "./ensure-house-store-region"

export type Person = { id: string; name: string; headers: { headers: Record<string, string> } }

/** PayU's record for this payment, paid: it carries the udf1 the link was made with. */
export const payuPaid = async (_txnid?: string, _min?: number, ref?: string) =>
  ({ paid: true, status: "success", amount: null, raw: { udf1: ref } }) as any

export const answer = (p: Promise<any>) => p.catch((e) => e.response)

export async function clubbedWorld(env: { api: any; container: any }) {
  const { api, container } = env
  const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  await ensureHouseStoreRegion(container)
  await createAdminUser(container)
  const admin = await getAuthHeaders(api)
  const adminPost = async (url: string, body: any) => (await api.post(url, body, admin)).data
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  const inventory: any = container.resolve(Modules.INVENTORY)
  const link: any = container.resolve(ContainerRegistrationKeys.LINK)

  for (const name of ["partner-order-sent", "partner-order-received", "partner-order-shipped"]) {
    await answer(
      api.post(
        "/admin/task-templates",
        { name, description: name, priority: "medium", estimated_duration: 30, eventable: true, notifiable: true, metadata: { workflow_type: "partner_assignment" } },
        admin
      )
    )
  }

  const person = async (label: string): Promise<Person> => {
    const email = `club-${label.toLowerCase()}-${tag}@jyt.test`
    const password = "supersecret"
    await api.post("/auth/partner/emailpass/register", { email, password })
    const l1 = await api.post("/auth/partner/emailpass", { email, password })
    const res = await api.post(
      "/partners",
      { name: `${label} ${tag}`, handle: `club-${label.toLowerCase()}-${tag}`, admin: { email, first_name: "T", last_name: "P" } },
      { headers: { Authorization: `Bearer ${l1.data.token}` } }
    )
    const l2 = await api.post("/auth/partner/emailpass", { email, password })
    const id = res.data.partner.id as string
    await (container.resolve(PARTNER_MODULE) as any).updatePartners({ id, status: "active" })
    return { id, name: res.data.partner.name, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
  }

  const location = async (name: string, core: boolean, partnerId?: string) => {
    const id = (await adminPost("/admin/stock-locations", { name: `${name} ${tag}`, address: { address_1: `1 ${name} Road`, city: "Jaipur", country_code: "in" } }))
      .stock_location.id as string
    await adminPost("/admin/location-ownership", { stock_location_id: id, is_core: core })
    if (partnerId) await link.create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: id } }])
    return id
  }

  const producer = async (label: string) => {
    const p = await person(label)
    const plans: any = container.resolve(PARTNER_PLAN_MODULE)
    for (const s of await plans.listPartnerSubscriptions({ partner_id: p.id, status: "active" })) {
      await plans.updatePartnerSubscriptions({ id: s.id, status: "canceled" })
    }
    const plan = await plans.createPartnerPlans({
      name: `Producer ${label} ${tag}`,
      slug: `producer-${label.toLowerCase()}-${tag}`,
      price: 2000,
      currency_code: "inr",
      features: { producer: true },
    })
    await plans.createPartnerSubscriptions({ partner_id: p.id, plan_id: plan.id, status: "active", current_period_start: new Date() })
    return { ...p, home: await location(`${label} store`, false, p.id) }
  }

  const maker = async (label: string) => {
    const p = await person(label)
    await createCapabilityRateWorkflow(container).run({
      input: { partner_id: p.id, technique: "stitching", unit: "piece", price_low: 800, price_high: 1200, setup_fee: 0, lead_days: 10, source: "partner_quoted", status: "confirmed" } as any,
    })
    return { ...p, home: await location(`${label} room`, false, p.id) }
  }

  const rina = await producer("Rina")
  const loom = await person("Loomhouse")
  const loomHome = await location("Loomhouse", false, loom.id)
  const neem = await maker("Neemstitch")
  const jytHome = await location("JYT main", true)

  const material = async (title: string, at: string, qty: number, unitCost?: number) => {
    const id = (await adminPost("/admin/inventory-items", { title, sku: `${title}-${tag}`.replace(/\s+/g, "-") })).inventory_item.id as string
    await adminPost(`/admin/inventory-items/${id}/rawmaterials`, {
      rawMaterialData: { name: title, composition: "test", unit_of_measure: "Meter", ...(unitCost ? { unit_cost: unitCost, cost_currency: "inr" } : {}) },
    })
    await inventory.createInventoryLevels([{ inventory_item_id: id, location_id: at, stocked_quantity: qty }])
    return id
  }
  const silk = await material("Loom silk", loomHome, 100)
  const mulmul = await material("JYT mulmul", jytHome, 100, 400)

  const design = async (who: Person, name: string) =>
    (await api.post("/partners/designs", { name: `${name} ${tag}`, description: "top", design_type: "Original", priority: "High" }, who.headers)).data.design
      .id as string

  /** A maker's firm price on the design: `pieces` at `price` each. */
  const estimate = async (who: Person, designId: string, by: Person, pieces = 8, price = 1000, after?: string) => {
    const req = (
      await api.post(
        `/partners/designs/${designId}/estimate-requests`,
        { maker_ids: [by.id], facets: { technique: "stitching", quantity: pieces }, ...(after ? { after_request_id: after } : {}) },
        who.headers
      )
    ).data.estimate_request
    await api.post(`/partners/inquiries/${req.id}/submit`, { verdict: "can_make", unit_price: price }, by.headers)
    return { requestId: req.id as string, responseId: req.estimates[0].response_id as string }
  }

  /** JYT's mulmul for a design. 12.5 m at ₹400: 5,000 + 500 fee + 275 GST = ₹5,775. */
  const jytFabric = async (who: Person, designId: string, quantity = 12.5, extra: any = {}) =>
    (await api.post(`/partners/designs/${designId}/jyt-materials`, { inventory_item_id: mulmul, quantity, ...extra }, who.headers)).data.material

  /** The weaver's silk, ₹1,000 a metre. */
  const buySilk = async (who: Person, quantity = 4.8, extra: any = {}) =>
    (
      await api.post(
        "/partners/purchases",
        { supplier_partner_id: loom.id, order_lines: [{ inventory_item_id: silk, quantity, price: 1000 }], ...extra },
        who.headers
      )
    ).data.purchase

  const accept = (who: Person, designId: string, e: { requestId: string; responseId: string }, body: any = {}) =>
    answer(api.post(`/partners/designs/${designId}/estimate-requests/${e.requestId}/accept`, { response_id: e.responseId, ...body }, who.headers))

  const finishedPrice = async (who: Person, designId: string) => (await api.get(`/partners/designs/${designId}/finished-price`, who.headers)).data.finished_price

  const bill = async (id: string) => bills.retrievePurchaseBill(id, { relations: ["payments", "adjustments", "jobs", "materials", "orders"] })
  const pendingPayment = async (billId: string) => {
    const rows = await bills.listPurchaseBillPayments({ bill_id: billId, status: "pending" })
    expect(rows).toHaveLength(1)
    return rows[0]
  }
  /** PayU says this payment row is paid. */
  const payRow = (paymentId: string, txnid = `T-${paymentId}`) =>
    processPayuLinkWebhook(container, { status: "success", udf1: `pbill:${paymentId}`, txnid }, { verifyTransaction: payuPaid })
  const payBill = async (billId: string) => {
    const row = await pendingPayment(billId)
    const out = await payRow(row.id)
    expect(out.completed).toBe(true)
    return Number(row.amount)
  }

  const level = async (item: string, loc: string) => {
    const [l] = await inventory.listInventoryLevels({ inventory_item_id: item, location_id: loc })
    return { stocked: Number(l?.stocked_quantity ?? 0), reserved: Number(l?.reserved_quantity ?? 0) }
  }

  const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean, tries = 40): Promise<T> => {
    let v = await read()
    for (let i = 0; i < tries && !ok(v); i++) {
      await new Promise((r) => setTimeout(r, 250))
      v = await read()
    }
    return v
  }

  return {
    api, container, admin, bills, tag, rina, loom, loomHome, neem, jytHome, silk, mulmul,
    person, producer, maker, location, design, estimate, jytFabric, buySilk, accept, finishedPrice,
    bill, pendingPayment, payRow, payBill, level, until,
  }
}

export type ClubbedWorld = Awaited<ReturnType<typeof clubbedWorld>>
