/**
 * "Ask JYT": a producer asks for fabric JYT cannot give right now, JYT answers,
 * either side closes it. It must hold no stock and bill nothing, never show a
 * producer another producer's question, and tell the other side each time.
 */
import { Modules } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { MAX_OPEN_ASKS } from "../../src/lib/material-asks"
import { answer, clubbedWorld } from "../helpers/clubbed-design"
import { getAuthHeaders } from "../helpers/create-admin-user"
import { pendingWorkItems } from "../../src/lib/graph/queues/pending-work"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180000)

const LIST = "/partners/purchases/jyt-materials"
const ASKS = "/partners/purchases/jyt-asks"
const STAFF = "/admin/purchase-bill-materials/asks"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Ask JYT for fabric", () => {
    let w: any
    let admin: any
    let designId: string
    let empty: string
    let unpriced: string
    const inventory = (): any => getContainer().resolve(Modules.INVENTORY)
    const notices = async (filters: any): Promise<any[]> => (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications(filters, { take: 200 })
    const ask = (body: any, who = w.rina) => answer(api.post(ASKS, { design_id: designId, quantity: 20, ...body }, who.headers))
    const reply = (id: string, body: any) => answer(api.post(`${STAFF}/${id}`, body, admin))

    const material = async (title: string, qty: number, unit_cost?: number) => {
      const id = (await api.post("/admin/inventory-items", { title, sku: `${title}-${w.rina.id}`.replace(/\s+/g, "-") }, admin)).data.inventory_item.id
      await api.post(
        `/admin/inventory-items/${id}/rawmaterials`,
        { rawMaterialData: { name: title, composition: "test", unit_of_measure: "Meter", ...(unit_cost ? { unit_cost, cost_currency: "inr" } : {}) } },
        admin
      )
      const [level] = await inventory().listInventoryLevels({ inventory_item_id: w.mulmul })
      await inventory().createInventoryLevels([{ inventory_item_id: id, location_id: level.location_id, stocked_quantity: qty }])
      return id
    }

    beforeEach(async () => {
      w = await clubbedWorld({ api, container: getContainer() })
      admin = await getAuthHeaders(api)
      designId = await w.design(w.rina, "Shirt")
      empty = await material("Red slub", 0, 750)
      unpriced = await material("Blue slub", 40)
    })

    it("lists what cannot be taken, without a price, an amount or a place", async () => {
      const { data } = await api.get(LIST, w.rina.headers)
      expect(data.materials.map((m: any) => m.id)).toEqual([w.mulmul])
      const mine = data.ask.filter((a: any) => [empty, unpriced, w.mulmul, w.silk].includes(a.id))
      expect(mine.map((a: any) => [a.id, a.why]).sort()).toEqual([[empty, "no_stock"], [unpriced, "no_price"]].sort())
      for (const a of mine) expect(Object.keys(a).sort()).toEqual(["color", "composition", "id", "photos", "thumbnail", "title", "unit", "why", "width"])
    })

    it("🔴 a question holds no stock and bills nothing; both sides are told", async () => {
      const bills: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      const before = [await bills.listPurchaseBills({}), await inventory().listReservationItems({})].map((l: any) => l.length)
      const sent = await ask({ inventory_item_id: unpriced, needed_by: "2027-02-01", note: "Light, please" })
      expect([sent.status, sent.data.ask]).toEqual([
        201,
        expect.objectContaining({ fabric: "Blue slub", quantity: 20, unit: "Meter", needed_by: "2027-02-01", status: "open", design_id: designId }),
      ])
      const id = sent.data.ask.id
      expect([await bills.listPurchaseBills({}), await inventory().listReservationItems({})].map((l: any) => l.length)).toEqual(before)

      const toStaff = (await notices({})).filter((n) => n.data?.metadata?.material_ask_id === id || n.idempotency_key === `material-ask:${id}`)
      expect(toStaff.map((n) => n.channel).sort()).toEqual(["email", "feed"])

      const board = (await api.get(`${STAFF}?status=open`, admin)).data
      expect(board.asks).toEqual([expect.objectContaining({ id, partner_id: w.rina.id, partner_name: w.rina.name, design_name: expect.stringContaining("Shirt") })])

      expect((await reply(id, { answer: "We can get it in ten days." })).data.ask).toMatchObject({ status: "answered", answer: "We can get it in ten days." })
      // The same words again are not told twice.
      await reply(id, { answer: "We can get it in ten days." })
      const bell = (await notices({ receiver_id: w.rina.id, channel: "feed" })).filter((n) => n.trigger_type === "material_ask.answered")
      const mail = (await notices({ resource_id: id, channel: "email" })).filter((n) => n.trigger_type === "material_ask_answered")
      expect([bell.length, bell[0].data.url, mail.length]).toEqual([1, `/designs/${designId}/add-inventory`, 1])
      const { asks } = (await api.get(`${ASKS}?design_id=${designId}`, w.rina.headers)).data
      expect(asks).toEqual([expect.objectContaining({ id, status: "answered", answer: "We can get it in ten days." })])
      expect(asks[0]).not.toHaveProperty("answered_by")
    })

    it("🔴 another producer sees and closes nothing of it, and cannot ask on someone's design", async () => {
      const other = await w.producer("Other")
      const id = (await ask({ fabric: "Indigo twill" })).data.ask.id
      expect((await api.get(ASKS, other.headers)).data.asks).toEqual([])
      expect((await answer(api.post(`${ASKS}/${id}/close`, {}, other.headers))).status).toBe(404)
      expect((await ask({ fabric: "Indigo twill" }, other)).status).toBeGreaterThanOrEqual(400)
      expect((await answer(api.get(STAFF, other.headers))).status).toBe(401)
      expect((await api.get(`${STAFF}?status=open`, admin)).data.asks.map((a: any) => a.id)).toEqual([id])
    })

    it("🔴 a double press asks once and emails JYT once, and the limit holds for presses at once", async () => {
      const presses = await Promise.all([1, 2, 3].map(() => ask({ fabric: "Indigo twill" })))
      expect(presses.map((r) => r.status).sort()).toEqual([201, 400, 400])
      const bills: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      const mine = () => bills.listMaterialAsks({ partner_id: w.rina.id }, { take: null })
      const [only, ...more] = await mine()
      expect(more).toEqual([])
      expect((await notices({ channel: "email" })).filter((n) => n.data?._template_subject?.includes("Indigo twill"))).toHaveLength(1)

      await bills.createMaterialAsks(
        Array.from({ length: MAX_OPEN_ASKS - 2 }, (_, i) => ({ partner_id: w.rina.id, design_id: only.design_id, fabric: `Cloth ${i}`, quantity: 1, unit: "Meter" }))
      )
      const last = await Promise.all(["Twill a", "Twill b", "Twill c"].map((fabric) => ask({ fabric })))
      expect(last.map((r) => r.status).sort()).toEqual([201, 400, 400])
      expect(await mine()).toHaveLength(MAX_OPEN_ASKS)
    })

    it("refuses what makes no sense", async () => {
      const bad = async (body: any, words: string) => {
        const res = await ask(body)
        expect([res.status >= 400 && res.status < 500, res.data.message]).toEqual([true, expect.stringContaining(words)])
      }
      await bad({}, "Choose a fabric")
      await bad({ fabric: "Twill", inventory_item_id: empty }, "Choose a fabric")
      await bad({ fabric: "Twill", quantity: 0 }, "quantity")
      await bad({ fabric: "Twill", needed_by: "soon" }, "needed_by")
      await bad({ inventory_item_id: w.mulmul }, "You can take it now")
      // Another weaver's cloth is not JYT's to be asked for.
      await bad({ inventory_item_id: w.silk }, "not on JYT's list")
      expect((await ask({ inventory_item_id: empty })).status).toBe(201)
      await bad({ fabric: " red   SLUB " }, "already asked")
      expect((await reply((await api.get(ASKS, w.rina.headers)).data.asks[0].id, {})).status).toBe(400)
      // Not on the producer plan: no list, no question.
      expect((await ask({ fabric: "Twill", design_id: undefined }, w.neem)).data.message).toContain("producer plan")
    })

    it("🔴 a closed question is not answered; JYT closing one is silent", async () => {
      const id = (await ask({ fabric: "Indigo twill" })).data.ask.id
      expect((await answer(api.post(`${ASKS}/${id}/close`, {}, w.rina.headers))).data.ask).toMatchObject({ status: "closed", closed_by: "partner" })
      expect((await reply(id, { answer: "Yes" })).data.message).toContain("closed")
      expect((await reply(id, { close: true })).data.ask.closed_by).toBe("partner")
      // Closed is out of the way: the same fabric can be asked for again.
      const again = (await ask({ fabric: "Indigo twill" })).data.ask.id
      expect((await reply(again, { close: true })).data.ask).toMatchObject({ status: "closed", closed_by: "staff", answer: null })
      expect((await notices({ receiver_id: w.rina.id, channel: "feed" })).filter((n) => n.trigger_type === "material_ask.answered")).toEqual([])
      expect((await api.get(`${STAFF}?status=open`, admin)).data).toEqual({ asks: [], count: 0 })
    })

    it("waits on the Pending work board until it is answered", async () => {
      const id = (await ask({ fabric: "Indigo twill" })).data.ask.id
      const items = () => pendingWorkItems({ scope: getContainer() } as any, "material-asks")
      expect(await items()).toEqual([expect.objectContaining({ id, label: "20 m of Indigo twill", href: "/jyt-materials?tab=asks" })])
      await reply(id, { answer: "No, sorry." })
      expect(await items()).toEqual([])
    })
  })
})
