/**
 * Where things physically are, at every step of a producer's two-stage job,
 * through the real routes — read back as stock levels and transfer rows:
 *
 *   JYT silk (10 m) from a JYT shelf → maker A's warehouse; A counts 9 (1 m
 *   damaged): the bill gets the short credit, the 9 m sit at A held for the
 *   producer, and only then does A's paid job go out.
 *   A stitches 6 → hands them to maker B by hand → B counts them in once.
 *   B embroiders 6 → sends them to the producer's warehouse.
 *
 * Stand-ins: PayU (verification injected). No carrier credentials exist in
 * tests, so handovers are by hand.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-transfers-locations-scenario.spec.ts
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { producerScenario } from "../helpers/producer-scenario"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"

jest.setTimeout(600 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const s = producerScenario(api, getContainer)

  describe("producer job across locations: JYT silk → stitcher → embroiderer → producer", () => {
    let wa: ReturnType<typeof s.stubWhatsApp>
    beforeEach(() => {
      wa = s.stubWhatsApp()
    })
    afterEach(() => wa?.restore())

    const responseOf = (req: any, makerId: string) =>
      req.estimates.find((e: any) => e.maker.id === makerId).response_id as string

    it("silk counted short at A, A's job waits for the count; pieces A → B counted once; B's output addressed to the producer", async () => {
      const container = getContainer()
      await ensureHouseStoreRegion(container)
      await createAdminUser(container)
      const admin = await getAuthHeaders(api)
      const unique = Date.now()

      // ── Places.
      const jytWh = (await api.post("/admin/stock-locations", { name: `JYT WH ${unique}` }, admin)).data.stock_location.id as string
      await api.post("/admin/location-ownership", { stock_location_id: jytWh, is_core: true }, admin)
      const producer = await s.partner("producer")
      await s.makeProducer(producer.id)
      const makerA = await s.partner("stitcher")
      const makerB = await s.partner("embroiderer")
      await s.rate(makerA.id, "stitching")
      await s.rate(makerB.id, "hand_embroidery")
      const pHome = await s.warehouse(admin, producer.id, "Producer")
      const aHome = await s.warehouse(admin, makerA.id, "Stitcher")
      const bHome = await s.warehouse(admin, makerB.id, "Embroiderer")

      // ── JYT silk at ₹400/m, 20 m on a JYT shelf.
      const silk = (await api.post("/admin/inventory-items", { title: "Matka silk", sku: `matka-${unique}` }, admin)).data
        .inventory_item.id as string
      await api.post(
        `/admin/inventory-items/${silk}/rawmaterials`,
        { rawMaterialData: { name: "Matka silk", composition: "100% silk", unit_of_measure: "Meter", unit_cost: 400, cost_currency: "inr" } },
        admin
      )
      const inventory: any = container.resolve(Modules.INVENTORY)
      await inventory.createInventoryLevels([{ inventory_item_id: silk, location_id: jytWh, stocked_quantity: 20 }])
      await api.put(`/admin/partners/${producer.id}`, { materials_on_account: true, materials_on_account_limit: 50000 }, admin)

      const designId = await s.design(producer, "Oshen silk top")
      const base = `/partners/designs/${designId}/estimate-requests`

      // ── Stage 1 with A, accepted and its deposit paid — before the silk is in.
      const r1 = (await api.post(base, { maker_ids: [makerA.id], facets: { technique: "stitching", quantity: 6 } }, producer.headers)).data
        .estimate_request
      await api.post(`/partners/inquiries/${r1.id}/submit`, { verdict: "can_make", unit_price: 800 }, makerA.headers)

      // The producer buys 10 m of JYT silk for A (on account).
      const attached = await s.fail(api.post(`/partners/designs/${designId}/jyt-materials`, { inventory_item_id: silk, quantity: 10, maker_partner_id: makerA.id }, producer.headers))
      expect(attached.status).toBe(201)
      const line = attached.data.material
      // 10 m: 4000 + 400 fee + 220 GST.
      expect(line).toMatchObject({ status: "active", where: "on_the_way", amount: 4620 })

      const tookA = await s.fail(api.post(`${base}/${r1.id}/accept`, { response_id: responseOf(r1, makerA.id) }, producer.headers))
      expect(tookA.status).toBe(201)
      await s.payBill(tookA.data.bill.id)
      // Paid, but the silk is not at A yet: A's job waits — no run, nothing sent.
      let jobA = await s.jobOf(tookA.data.bill.id)
      expect(jobA.production_run_id).toBeFalsy()
      expect(await (container.resolve("production_runs") as any).listProductionRuns({ partner_id: makerA.id })).toHaveLength(0)

      // ── A counts the silk in: 9 m good, 1 m damaged.
      const incoming = (await api.get("/partners/incoming-materials", makerA.headers)).data.incoming_materials
      expect(incoming.map((m: any) => m.id)).toEqual([line.id])
      const counted = await s.fail(
        api.post(`/partners/incoming-materials/${line.id}/receive`, { counted: 9, photos: ["https://example.com/silk.jpg"], notes: "1 m water-stained" }, makerA.headers)
      )
      expect(counted.status).toBe(200)
      expect(counted.data).toMatchObject({ accepted_quantity: 9, shortfall_quantity: 1 })
      // Counting twice is refused (it would move the silk twice).
      expect((await s.fail(api.post(`/partners/incoming-materials/${line.id}/receive`, { counted: 9, photos: ["https://example.com/x.jpg"] }, makerA.headers))).status).toBe(400)

      // Where the silk is: 9 m at A, held for this producer; none held at JYT.
      const levelOf = async (loc: string) => {
        const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "inventory_level",
          fields: ["stocked_quantity", "reserved_quantity"],
          filters: { inventory_item_id: silk, location_id: loc },
        })
        return { stocked: Number(data?.[0]?.stocked_quantity ?? 0), reserved: Number(data?.[0]?.reserved_quantity ?? 0) }
      }
      expect((await levelOf(aHome)).stocked).toBeCloseTo(9)
      expect((await levelOf(jytWh)).reserved).toBe(0)
      expect((await levelOf(bHome)).stocked).toBe(0)
      expect((await levelOf(pHome)).stocked).toBe(0)
      // The 1 m short is credited on the bill (4000+400+220 for 10 → 462 off for 1).
      const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
      const credits: any[] = await svc.listPurchaseBillAdjustments({ bill_id: line.bill_id, status: "active" })
      expect(credits).toEqual([expect.objectContaining({ kind: "credit", reason: "material_short" })])
      expect(Number(credits[0].amount)).toBe(462)

      // Counted in → A's job goes out now.
      jobA = await s.until(() => s.jobOf(tookA.data.bill.id), (j: any) => !!j.production_run_id)
      const runA = await s.run(jobA.production_run_id)
      expect(runA).toMatchObject({ partner_id: makerA.id, status: "sent_to_partner", quantity: 6 })

      // ── Stage 2 with B (₹1,500 × 6), paid; it waits for A's pieces.
      const r2 = (
        await api.post(base, { maker_ids: [makerB.id], facets: { technique: "hand_embroidery", quantity: 6 }, after_request_id: r1.id }, producer.headers)
      ).data.estimate_request
      await api.post(`/partners/inquiries/${r2.id}/submit`, { verdict: "can_make", unit_price: 1500 }, makerB.headers)
      const tookB = await s.fail(api.post(`${base}/${r2.id}/accept`, { response_id: responseOf(r2, makerB.id) }, producer.headers))
      expect(tookB.status).toBe(201)
      await s.payBill(tookB.data.bill.id)
      const jobB = await s.until(() => s.jobOf(tookB.data.bill.id), (j: any) => !!j.production_run_id)
      expect((await s.run(jobB.production_run_id)).status).toBe("approved")

      // ── A stitches 6.
      await s.makeIt(makerA, runA.id, 6)

      // A hands them on (by hand: no carrier credentials exist in tests).
      const sent = await s.fail(api.post(`/partners/production-runs/${runA.id}/stage/handover`, { notes: "by hand" }, makerA.headers))
      expect(sent.status).toBe(201)
      expect(sent.data.handover).toMatchObject({ from_location_id: aHome, to_location_id: bHome, quantity: 6 })

      // B counts them in once; a second count is refused.
      const stageB = (await api.get(`/partners/production-runs/${jobB.production_run_id}/stage`, makerB.headers)).data.stage
      expect(stageB.incoming).toHaveLength(1)
      const recv = () =>
        s.fail(api.post(`/partners/production-runs/${jobB.production_run_id}/stage/receive`, { transfer_id: stageB.incoming[0].id }, makerB.headers))
      const got = await recv()
      expect(got.status).toBe(200)
      expect(got.data.received).toMatchObject({ status: "delivered", received_quantity: 6 })
      expect((await recv()).status).toBe(400)

      // The silk did not move with the pieces: still 9 m at A, none at B.
      expect((await levelOf(aHome)).stocked).toBeCloseTo(9)
      expect((await levelOf(bHome)).stocked).toBe(0)

      // ── B embroiders 6. There is no later stage to hand on to.
      await s.makeIt(makerB, jobB.production_run_id, 6)
      const noStage = await s.fail(api.post(`/partners/production-runs/${jobB.production_run_id}/stage/handover`, {}, makerB.headers))
      expect(noStage.status).toBe(400)
      expect(noStage.data.message).toMatch(/No later stage/)

      // B addresses the finished tops to the producer's warehouse.
      const toProducer = await s.fail(
        api.post(`/partners/production-runs/${jobB.production_run_id}/transfers`, { to_location_id: pHome, reason: "stock", notes: "6 tops" }, makerB.headers)
      )
      expect(toProducer.status).toBe(200)
      expect(toProducer.data.goods_transfer).toMatchObject({ from_location_id: bHome, to_location_id: pHome, quantity: 6 })
    })

    it.todo(
      "a handover whose carrier booking FAILS can be retried: today the failed booking leaves its `draft` goods transfer (create-production-run-transfer.ts:419-433 writes the row before the carrier call and never removes it), and stage/handover/route.ts:71 counts a draft as live — so every later handover is refused 'already on their way… Cancel that one first', and a partner has no cancel route (only api/admin/production-runs/[id]/transfers/[transferId]/cancel). Reproduced: carrier 'delhivery' with no credentials → 400, then a plain handover → 400"
    )

    it.todo(
      "a maker can only send a run's output to a place it should go, and only as many pieces as were made: today POST /partners/production-runs/:id/transfers accepts ANY to_location_id when JYT set no send_to (run-send-to.ts:150 returns the requested location as-is), and nothing caps the pieces across transfers (goods-transfer-shipment.ts:121 transferQuantity defaults each hop to everything produced). Reproduced: B sent its 6 tops to the producer, then the same 6 to a stranger's warehouse — both 200"
    )

    it.todo(
      "the producer counts in the finished pieces from the last stage: there is no partner receive route for a goods transfer addressed to the producer's own warehouse (receiving is admin-only: api/admin/production-runs/[id]/transfers/[transferId]/receive); stage/receive only takes handovers addressed to a later stage"
    )
  })
})
