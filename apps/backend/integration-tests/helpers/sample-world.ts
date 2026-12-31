import { Modules } from "@medusajs/framework/utils"

import { DESIGN_INQUIRY_MODULE } from "../../src/modules/design_inquiry"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PRODUCTION_RUNS_MODULE } from "../../src/modules/production_runs"
import { createAdminUser, getAuthHeaders } from "./create-admin-user"
import { ensureHouseStoreRegion } from "./ensure-house-store-region"
import { producerMakerWorld } from "./producer-maker-world"

/** A producer, their makers and JYT's cloth, for the samples' edge cases. Invented names and figures. */
export const sampleWorld = (api: any, getContainer: () => any) => {
  const world = producerMakerWorld(api, getContainer)
  type Who = Awaited<ReturnType<typeof world.login>>
  const caught = (p: Promise<any>) => p.catch((e) => e.response)
  const bills = () => getContainer().resolve(ORDER_INVENTORY_MODULE) as any
  const runs = () => getContainer().resolve(PRODUCTION_RUNS_MODULE) as any
  const inquiries = () => getContainer().resolve(DESIGN_INQUIRY_MODULE) as any
  const jobRow = (id: string) => bills().retrievePurchaseBillJob(id, { relations: ["checks", "bill", "bill.adjustments", "bill.payments"] })
  const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean): Promise<T> => {
    for (let i = 0; i < 100; i++) {
      const v = await read()
      if (ok(v)) return v
      await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error("never happened")
  }
  const checkable = (jobId: string) =>
    until(() => jobRow(jobId), (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming" && !j.rework_task_id)

  /** `cost` a metre, `stock` metres at JYT, `held` metres for the producer at the first maker. */
  const setup = async ({ cost = 600, stock = 40, held = 0, makers = 1, metres = 2 } = {}) => {
    await createAdminUser(getContainer())
    await ensureHouseStoreRegion(getContainer())
    const admin = await getAuthHeaders(api)
    const producer = await world.login("Edge Studio")
    await world.makeProducer(producer.id)
    await world.warehouse(producer.id, "Edge store")
    const tailors: (Who & { workshop: string })[] = []
    for (let i = 0; i < makers; i++) {
      const who = await world.login(`Edge Tailor ${i + 1}`)
      await world.rate(who.id, "hand_embroidery")
      tailors.push({ ...who, workshop: await world.warehouse(who.id, `Edge workshop ${i + 1}`) })
    }
    const u = `${Date.now()}${Math.floor(Math.random() * 1000)}`
    const inventory: any = getContainer().resolve(Modules.INVENTORY)
    const store = (await api.post("/admin/stock-locations", { name: `Edge JYT store ${u}` }, admin)).data.stock_location.id as string
    await api.post("/admin/location-ownership", { stock_location_id: store, is_core: true }, admin)

    const newDesign = async (name: string, items: string[], who: Who = producer) => {
      const id = (
        await api.post("/partners/designs", { name, description: "A shirt", design_type: "Original", priority: "High" }, who.headers)
      ).data.design.id as string
      if (items.length) await api.post(`/admin/designs/${id}/inventory`, { inventoryIds: items }, admin)
      return id
    }
    const cloth = async (name: string, o: { cost: number; stock: number; held?: number }) => {
      const id = (await api.post("/admin/inventory-items", { title: name, sku: `${name.replace(/ /g, "-")}-${u}` }, admin)).data.inventory_item.id as string
      await api.post(
        `/admin/inventory-items/${id}/rawmaterials`,
        { rawMaterialData: { name, composition: "100% test fibre", unit_of_measure: "Meter", unit_cost: o.cost, cost_currency: "inr" } },
        admin
      )
      await inventory.createInventoryLevels([{ inventory_item_id: id, location_id: store, stocked_quantity: o.stock }])
      let earmark: string | null = null
      if (o.held) {
        await inventory.createInventoryLevels([{ inventory_item_id: id, location_id: tailors[0].workshop, stocked_quantity: o.held }])
        earmark = (
          await bills().createMaterialEarmarks({
            inventory_item_id: id,
            location_id: tailors[0].workshop,
            holder_partner_id: tailors[0].id,
            held_for_partner_id: producer.id,
            quantity: o.held,
            status: "active",
          })
        ).id as string
      }
      return { id, earmark }
    }
    const plain = await cloth("Edge cloth", { cost, stock, held })
    const designId = await newDesign("Edge shirt", [plain.id])
    const base = (id = designId) => `/partners/designs/${id}/estimate-requests`
    const material = (id = plain.id, name = "Edge cloth") => ({ inventory_item_id: id, name, metres_per_piece: metres, source: "jyt" })
    const askBody = (over: any = {}, quantity = 1) => ({
      maker_ids: tailors.map((m) => m.id),
      purpose: "sample",
      full_quantity: 60,
      ...over,
      facets: { technique: "stitching", quantity, materials: [material()], ...(over.facets ?? {}) },
    })
    /** The answer as it came, refused or not. */
    const send = (over: any = {}, quantity = 1, on = designId) => caught(api.post(base(on), askBody(over, quantity), producer.headers))
    const ask = async (over: any = {}, quantity = 1, on = designId) => {
      const r = await send(over, quantity, on)
      expect(r.status).toBe(201)
      return r.data.estimate_request
    }
    const price = (requestId: string, body: any = {}, who: Who = tailors[0]) =>
      caught(api.post(`/partners/inquiries/${requestId}/submit`, { verdict: "can_make", unit_price: 400, full_order: { unit_price: 350 }, ...body }, who.headers))
    const list = async (on = designId) => (await api.get(base(on), producer.headers)).data.estimate_requests as any[]
    const read = async (requestId: string, on = designId) => (await list(on)).find((r) => r.id === requestId)
    const act = (requestId: string, what: string, body: any = {}, on = designId, who: Who = producer) =>
      caught(api.post(`${base(on)}/${requestId}/${what}`, body, who.headers))
    const accept = (request: any, body: any = {}, on = designId, i = 0) =>
      act(request.id, "accept", { response_id: request.estimates[i].response_id, payment_mode: "full", ...body }, on)
    const attach = (body: any = {}, on = designId) =>
      caught(api.post(`/partners/designs/${on}/jyt-materials`, { inventory_item_id: plain.id, quantity: 3, ...body }, producer.headers))
    /** Asked, priced, accepted. */
    const accepted = async (body: any = {}, on = designId) => {
      const request = await ask({}, 1, on)
      expect((await price(request.id, body)).status).toBe(200)
      const took = await accept(request, {}, on)
      expect(took.status).toBe(201)
      return { request, billId: took.data.bill.id as string, jobId: took.data.job_id as string }
    }
    const paid = async (body: any = {}, on = designId) => {
      const t = await accepted(body, on)
      await world.payBill(t.billId)
      return { ...t, runId: (await jobRow(t.jobId)).production_run_id as string }
    }
    /** Handed over: a sample is checked only once the producer has it. */
    const countIn = (runId: string) => caught(api.post(`/partners/production-runs/${runId}/count-in`, {}, producer.headers))
    /** ... made, and with the producer to check. */
    const made = async (body: any = {}) => {
      const t = await paid(body)
      await world.finishJob(tailors[0], t.runId, 1)
      expect((await countIn(t.runId)).status).toBe(200)
      await checkable(t.jobId)
      return t
    }
    const check = (jobId: string, body: any) => caught(api.post(`/partners/estimate-jobs/${jobId}/quality-check`, body, producer.headers))
    const reply = (jobId: string, body: any) => caught(api.post(`/partners/estimate-jobs/${jobId}/fault-reply`, body, tailors[0].headers))
    const rule = (jobId: string, body: any) => caught(api.post(`/admin/estimate-jobs/${jobId}/fault-decision`, body, admin))
    const staffJob = async (jobId: string) => {
      const d = (await api.get(`/admin/estimate-jobs/${jobId}`, admin)).data
      return d.estimate_job ?? d.job
    }
    return {
      admin, producer, maker: tailors[0], tailors, store, inventory, plain, designId, newDesign, cloth, material, askBody,
      send, ask, price, list, read, act, accept, attach, accepted, paid, countIn, made, check, reply, rule, staffJob, base,
    }
  }
  return { ...world, setup, caught, bills, runs, inquiries, jobRow, until, checkable }
}

