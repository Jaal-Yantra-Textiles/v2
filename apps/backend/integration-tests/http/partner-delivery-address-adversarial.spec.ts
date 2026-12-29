/** The delivery address, tried from every side it must not open. */
import { Modules } from "@medusajs/framework/utils"

import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { dedicatedWorld, resetDedicatedEnv, startNet, type Net } from "../helpers/dedicated-server-world"
import { partnerOwnLocationIds } from "../../src/lib/producer-run-access"
import { FULLFILLED_ORDERS_MODULE } from "../../src/modules/fullfilled_orders"
import { PRODUCTION_RUNS_MODULE } from "../../src/modules/production_runs"

jest.setTimeout(240 * 1000)

const URL = "/partners/me/delivery-address"
const GOOD = { address_1: "1 Test Lane", city: "Testpur", province: "Karnataka", postal_code: "560001", phone: "9876543210" }
const NEXT = { ...GOOD, address_1: "9 Moved Lane" }

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  let net: Net
  let w: Awaited<ReturnType<typeof dedicatedWorld>>
  beforeEach(async () => {
    net = await startNet()
    w = await dedicatedWorld(api, getContainer(), net)
  })
  afterEach(async () => {
    resetDedicatedEnv()
    await net.close()
  })
  const tried = (p: Promise<any>) => p.then((r) => r, (e: any) => e.response)
  const post = (path: string, body: any, who: { headers: any }) => tried(api.post(path, body, who.headers))
  const home = (partnerId: string) => w.warehouse(partnerId, { ...GOOD, country_code: "in" })
  const street = async (id: string) =>
    (await (getContainer().resolve(Modules.STOCK_LOCATION) as any).retrieveStockLocation(id, { relations: ["address"] })).address?.address_1
  /** Refused with this status, and the address is as it was. */
  const refused = async (id: string, status: number, who = w.seller) => {
    const before = await street(id)
    const res = await post(`${URL}/${id}`, NEXT, who)
    expect([res.status, await street(id)]).toEqual([status, before])
    return res.data.message as string
  }

  describe("the delivery address, from the wrong side", () => {
    it("nobody signed in, and a partner who runs on JYT", async () => {
      const id = await home(w.shared.id)
      expect((await tried(api.get(URL))).status).toBe(401)
      expect((await tried(api.post(URL, GOOD))).status).toBe(401)
      expect((await tried(api.post(`${URL}/${id}`, NEXT))).status).toBe(401)
      expect((await tried(api.get(URL, w.shared.headers))).status).toBe(404)
      expect((await post(URL, GOOD, w.shared)).status).toBe(404)
      await refused(id, 404, w.shared)
    })

    it("another partner's place, JYT's own, and a made-up id", async () => {
      await home(w.seller.id)
      const theirs = await home(w.other.id)
      await refused(theirs, 404)
      const jyt = await (getContainer().resolve(Modules.STOCK_LOCATION) as any).createStockLocations({ name: "JYT store", address: { address_1: "JYT Road", country_code: "in" } })
      await refused(jyt.id, 404)
      expect((await post(`${URL}/sloc_nope`, NEXT, w.seller)).status).toBe(404)
      const seen = (await api.get(URL, w.seller.headers)).data.delivery_addresses.map((a: any) => a.id)
      expect(seen).toHaveLength(1)
      expect(seen).not.toContain(theirs)
    })

    it("a partner id, location id or anything else slipped into the body", async () => {
      const id = await home(w.seller.id)
      for (const extra of [{ partner_id: w.other.id }, { id: "sloc_x" }, { country_code: "us" }, { metadata: { x: 1 } }, { name: "x" }]) {
        expect([extra, (await post(`${URL}/${id}`, { ...NEXT, ...extra }, w.seller)).status]).toEqual([extra, 400])
      }
      expect(await street(id)).toBe(GOOD.address_1)
    })

    it("an address no courier could use", async () => {
      for (const bad of [
        { address_1: "" }, { address_1: "  " }, { city: "" }, { province: "" }, { province: undefined },
        { postal_code: "" }, { postal_code: "056001" }, { postal_code: "56000" }, { postal_code: "SW1A 1AA" },
        { phone: "" }, { phone: "12345" }, { phone: "+1 415 555 0100" }, { phone: null },
      ]) {
        expect([bad, (await post(URL, { ...GOOD, ...bad }, w.seller)).status]).toEqual([bad, 400])
      }
      expect(await partnerOwnLocationIds(getContainer(), w.seller.id)).toEqual([])
    })

    it("a second address, and two first ones at the same moment", async () => {
      const answers = await Promise.all([post(URL, GOOD, w.seller), post(URL, NEXT, w.seller)])
      expect(answers.map((a) => a.status).filter((s) => s === 201)).toHaveLength(1)
      expect(await partnerOwnLocationIds(getContainer(), w.seller.id)).toHaveLength(1)
      const again = await post(URL, GOOD, w.seller)
      expect(again.status).toBe(400)
      expect(again.data.message).toMatch(/already have a delivery address/)
    })

    it("an address outside India is JYT's to change", async () => {
      const id = await w.warehouse(w.seller.id, { address_1: "1 Far Street", city: "Farville", country_code: "us" })
      expect(await refused(id, 400)).toMatch(/Ask JYT/)
    })

    it("a job already sent to a maker holds the address, and still does when finished, until its pieces are sent", async () => {
      const id = await home(w.seller.id)
      const runs: any = getContainer().resolve(PRODUCTION_RUNS_MODULE)
      const run = await runs.createProductionRuns({
        design_id: "design_invented", quantity: 5, status: "approved", partner_id: w.shared.id,
        send_to_kind: "location", send_to_location_id: id, snapshot: {}, captured_at: new Date(),
      })
      const locked = async () => (await api.get(URL, w.seller.headers)).data.delivery_addresses[0].locked
      expect(await locked()).toBeNull()
      for (const status of ["sent_to_partner", "in_progress"]) {
        await runs.updateProductionRuns({ id: run.id, status })
        expect(await locked()).toBe("job_with_maker")
        expect(await refused(id, 400)).toMatch(/maker already has a job/)
      }
      await runs.updateProductionRuns({ id: run.id, status: "completed", produced_quantity: 4, rejected_quantity: 1 })
      expect(await locked()).toBe("pieces_to_send")
      expect(await refused(id, 400)).toMatch(/still to be sent/)

      const transfers: any = getContainer().resolve(FULLFILLED_ORDERS_MODULE)
      const send = (quantity: number, status: string) =>
        transfers.createGoodsTransfers({ production_run_id: run.id, quantity, from_location_id: "sloc_maker", to_location_id: id, reason: "stock", status })
      await send(4, "cancelled")
      await send(3, "delivered")
      expect(await locked()).toBe("pieces_to_send")
      const last = await send(1, "in_transit")
      expect(await locked()).toBe("pieces_on_the_way")
      await transfers.updateGoodsTransfers({ id: last.id, status: "delivered" })
      expect(await locked()).toBeNull()

      // Finished jobs due somewhere else, or refused at the check, hold nothing here.
      const done = { design_id: "design_invented", quantity: 5, produced_quantity: 5, status: "completed", partner_id: w.shared.id, send_to_kind: "location", snapshot: {}, captured_at: new Date() }
      await runs.createProductionRuns({ ...done, send_to_location_id: "sloc_elsewhere" })
      await runs.createProductionRuns({ ...done, send_to_location_id: id, approval_decision: "rejected" })
      expect(await locked()).toBeNull()
      expect((await post(`${URL}/${id}`, NEXT, w.seller)).status).toBe(200)
      // The job itself still points where JYT set it.
      expect((await runs.retrieveProductionRun(run.id)).send_to_location_id).toBe(id)
    })

    it("pieces on the way hold it, either end, until they arrive", async () => {
      const id = await home(w.seller.id)
      const transfers: any = getContainer().resolve(FULLFILLED_ORDERS_MODULE)
      const make = (over: any) =>
        transfers.createGoodsTransfers({ production_run_id: "prod_run_invented", quantity: 3, from_location_id: "sloc_maker", to_location_id: id, reason: "stock", status: "in_transit", ...over })
      const row = await make({})
      expect(await refused(id, 400)).toMatch(/on the way/)
      await transfers.updateGoodsTransfers({ id: row.id, status: "draft" })
      await refused(id, 400)
      await transfers.updateGoodsTransfers({ id: row.id, status: "delivered" })
      const leaving = await make({ from_location_id: id, to_location_id: "sloc_shop", status: "draft" })
      await refused(id, 400)
      await transfers.updateGoodsTransfers({ id: leaving.id, status: "cancelled" })
      expect((await post(`${URL}/${id}`, NEXT, w.seller)).status).toBe(200)
      expect((await transfers.retrieveGoodsTransfer(row.id)).to_location_id).toBe(id)
    })

    it("on the partner's own server the route does not exist", async () => {
      process.env.JYT_INSTANCE_PROFILE = "store"
      expect((await tried(api.get(URL, w.seller.headers))).status).toBe(404)
      expect((await post(URL, GOOD, w.seller)).status).toBe(404)
    })
  })
})
