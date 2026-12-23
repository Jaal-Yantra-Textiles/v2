/**
 * LOCAL ONLY — data for the browser check of the JYT materials screens (#2990).
 * Mirrors integration-tests/http/partner-jyt-materials-cut-settle.spec.ts.
 * Needs the dev server on :9000 and an admin in .e2e-seed.admin-only.json.
 *
 *   DATABASE_URL=postgres://postgres@localhost:5432/medusa-jyt npx medusa exec ./src/scripts/local-seed-jyt-materials-check.ts
 *
 * Makes: (a) a PAID line whose work was cancelled with an uncommitted cut log
 * (stays flagged: admin "Needs a look" → Settle cut fabric), and (b) an
 * on-account line that settled by itself (producer's design page line).
 * All names are made up.
 */
import { randomBytes } from "crypto"
import { readFileSync, writeFileSync } from "fs"
import { resolve } from "path"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { activateBillMaterials } from "../lib/jyt-materials"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { PARTNER_MODULE } from "../modules/partner"
import { PARTNER_PLAN_MODULE } from "../modules/partner-plan"

const BASE = "http://localhost:9000"
const PHOTO = "https://example.com/count.jpg"

export default async function localSeedJytMaterialsCheck({ container }: { container: any }) {
  if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL || "")) {
    throw new Error("local only: DATABASE_URL must point at localhost")
  }
  const unique = Date.now()
  const password = randomBytes(12).toString("hex")
  const admin = JSON.parse(readFileSync(resolve(process.cwd(), ".e2e-seed.admin-only.json"), "utf8"))

  const call = async (method: string, url: string, body?: any, token?: string) => {
    const res = await fetch(`${BASE}${url}`, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    const text = await res.text()
    if (!res.ok) throw new Error(`${method} ${url} failed: ${res.status} ${text.slice(0, 400)}`)
    return text ? JSON.parse(text) : {}
  }
  const post = (url: string, body: any, token?: string) => call("POST", url, body, token)

  const adminToken = (await post("/auth/user/emailpass", { email: admin.email, password: admin.password })).token as string
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)

  const makePartner = async (label: string) => {
    const email = `jytcheck-${label}-${unique}@jyt.test`
    await post("/auth/partner/emailpass/register", { email, password })
    const l1 = await post("/auth/partner/emailpass", { email, password })
    const p = await post(
      "/partners",
      { name: `JytCheck ${label} ${unique}`, handle: `jytcheck-${label}-${unique}`, admin: { email, first_name: "J", last_name: "C" } },
      l1.token
    )
    const l2 = await post("/auth/partner/emailpass", { email, password })
    await container.resolve(PARTNER_MODULE).updatePartners({ id: p.partner.id, status: "active" })
    return { id: p.partner.id as string, email, token: l2.token as string }
  }

  const makeLocation = async (name: string, core: boolean) => {
    const id = (await post("/admin/stock-locations", { name: `${name} ${unique}` }, adminToken)).stock_location.id as string
    await post("/admin/location-ownership", { stock_location_id: id, is_core: core }, adminToken)
    return id
  }

  const makeMaker = async (label: string) => {
    const maker = await makePartner(`maker-${label}`)
    const warehouse = await makeLocation(`Maker WH ${label}`, false)
    const link: any = container.resolve(ContainerRegistrationKeys.LINK)
    await link.create([{ [PARTNER_MODULE]: { partner_id: maker.id }, [Modules.STOCK_LOCATION]: { stock_location_id: warehouse } }])
    return { ...maker, warehouse }
  }

  const makeMaterial = async (title: string, unitCost: number) => {
    const id = (await post("/admin/inventory-items", { title, sku: `${title}-${unique}`.replace(/\s+/g, "-") }, adminToken)).inventory_item
      .id as string
    await post(
      `/admin/inventory-items/${id}/rawmaterials`,
      { rawMaterialData: { name: title, composition: "100% test fibre", unit_of_measure: "Meter", unit_cost: unitCost, cost_currency: "inr" } },
      adminToken
    )
    return id
  }

  const makeProducer = async (label: string) => {
    const producer = await makePartner(label)
    const plans: any = container.resolve(PARTNER_PLAN_MODULE)
    const plan = await plans.createPartnerPlans({
      name: `Producer ${unique} ${label}`,
      slug: `producer-${unique}-${label}`,
      price: 2000,
      currency_code: "inr",
      features: { producer: true },
    })
    await plans.createPartnerSubscriptions({ partner_id: producer.id, plan_id: plan.id, status: "active", current_period_start: new Date() })
    const design = (
      await post("/partners/designs", { name: `Top ${label} ${unique}`, description: "x", design_type: "Original", priority: "High" }, producer.token)
    ).design.id as string
    return { ...producer, design }
  }

  const waitForLine = async (lineId: string, until: (l: any) => boolean) => {
    let v = await svc.retrievePurchaseBillMaterial(lineId)
    for (let i = 0; i < 120 && !until(v); i++) {
      await new Promise((r) => setTimeout(r, 500))
      v = await svc.retrievePurchaseBillMaterial(lineId)
    }
    return v
  }
  const makeRun = async (designId: string, makerId: string) =>
    (await post("/admin/production-runs", { design_id: designId, partner_id: makerId, quantity: 1 }, adminToken)).production_run.id as string
  const logUse = (runId: string, itemId: string, quantity: number) =>
    post(
      `/admin/production-runs/${runId}/consumption-logs`,
      { inventoryItemId: itemId, quantity, quantityBasis: "total", unitOfMeasure: "Meter", consumptionType: "production" },
      adminToken
    )

  const inv: any = container.resolve(Modules.INVENTORY)
  const jytWh = await makeLocation("JYT WH check", true)

  // (a) paid, uncommitted log, cancelled → stays flagged
  const silkA = await makeMaterial("Check flagged silk", 200)
  await inv.createInventoryLevels([{ inventory_item_id: silkA, location_id: jytWh, stocked_quantity: 20 }])
  const makerA = await makeMaker("flag")
  const pA = await makeProducer("flag")
  const lineA = (await post(`/partners/designs/${pA.design}/jyt-materials`, { inventory_item_id: silkA, quantity: 10, maker_partner_id: makerA.id }, pA.token)).material
  const [pending] = await svc.listPurchaseBillPayments({ bill_id: lineA.bill_id, status: "pending" })
  await svc.updatePurchaseBillPayments({ id: pending.id, status: "paid", paid_at: new Date() })
  await activateBillMaterials(container, lineA.bill_id)
  await post(`/partners/incoming-materials/${lineA.id}/receive`, { counted: 10, photos: [PHOTO] }, makerA.token)
  const runA = await makeRun(pA.design, makerA.id)
  await logUse(runA, silkA, 4)
  await post(`/admin/production-runs/${runA}/cancel`, { reason: "called off" }, adminToken)
  const flagged = await waitForLine(lineA.id, (l) => !!l.metadata?.cancel_review)

  // (b) on account, committed log, cancelled → settles by itself
  const silkB = await makeMaterial("Check settled silk", 200)
  await inv.createInventoryLevels([{ inventory_item_id: silkB, location_id: jytWh, stocked_quantity: 20 }])
  const makerB = await makeMaker("auto")
  const pB = await makeProducer("auto")
  await call("PUT", `/admin/partners/${pB.id}`, { materials_on_account: true, materials_on_account_limit: 50000 }, adminToken)
  const lineB = (await post(`/partners/designs/${pB.design}/jyt-materials`, { inventory_item_id: silkB, quantity: 10, maker_partner_id: makerB.id }, pB.token)).material
  await post(`/partners/incoming-materials/${lineB.id}/receive`, { counted: 10, photos: [PHOTO] }, makerB.token)
  const runB = await makeRun(pB.design, makerB.id)
  await logUse(runB, silkB, 4)
  await post(`/admin/production-runs/${runB}/consumption-logs/commit`, { commitAll: true }, adminToken)
  await waitForLine(lineB.id, (l) => Number(l.consumed_quantity ?? 0) > 0)
  await post(`/admin/production-runs/${runB}/cancel`, { reason: "called off" }, adminToken)
  const settled = await waitForLine(lineB.id, (l) => !!l.metadata?.cut_settlement?.completed_at)

  const out = {
    password,
    flagged: { line: lineA.id, status: flagged.status, review: !!flagged.metadata?.cancel_review, producer: pA.email, design: pA.design, maker: makerA.email },
    settled: { line: lineB.id, status: settled.status, cut: settled.metadata?.cut_settlement, producer: pB.email, design: pB.design, maker: makerB.email },
  }
  writeFileSync(resolve(process.cwd(), ".e2e-seed.jyt-materials.json"), JSON.stringify(out, null, 2))
  console.log("SEEDED", JSON.stringify({ ...out, password: "<in .e2e-seed.jyt-materials.json>" }, null, 2))
}
