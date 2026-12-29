/**
 * A partner on a dedicated server adds and changes the address JYT's makers
 * send their pieces to: over the real routes, read back from the location, the
 * status page and the names couriers know the place by.
 */
import { Modules } from "@medusajs/framework/utils"

import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { dedicatedWorld, resetDedicatedEnv, startNet, type Net } from "../helpers/dedicated-server-world"
import { partnerOwnLocationIds } from "../../src/lib/producer-run-access"
import { delhiveryWarehouseNameForLocation } from "../../src/modules/shipping-providers/delhivery/warehouse-name"
import { pickupNicknameForLocation } from "../../src/modules/shipping-providers/pickup-locations"

jest.setTimeout(240 * 1000)

const URL = "/partners/me/delivery-address"
const GOOD = { address_1: "1 Test Lane", city: "Testpur", province: "Karnataka", postal_code: "560 001", phone: "+91 98765-43210" }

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
  const location = (id: string) =>
    (getContainer().resolve(Modules.STOCK_LOCATION) as any).retrieveStockLocation(id, { relations: ["address"] })

  describe("a dedicated partner's delivery address", () => {
    it("adds the first, and it is the place finished pieces go", async () => {
      expect((await api.get(URL, w.seller.headers)).data).toEqual({ delivery_addresses: [] })
      expect(await w.check("address")).toMatchObject({
        state: "needs_you", action: { label: "Add address", to: "/settings/dedicated/delivery-address" },
      })

      const res = await api.post(URL, GOOD, w.seller.headers)
      expect(res.status).toBe(201)
      const [saved] = res.data.delivery_addresses
      expect(saved).toMatchObject({
        complete: true, locked: null,
        address: { address_1: "1 Test Lane", city: "Testpur", province: "Karnataka", postal_code: "560001", phone: "9876543210" },
      })
      expect(await partnerOwnLocationIds(getContainer(), w.seller.id)).toEqual([saved.id])
      expect((await location(saved.id)).address).toMatchObject({ country_code: "in", postal_code: "560001" })
      expect(await w.check("address")).toMatchObject({ state: "ready", action: { label: "Change address" } })
      // The other dedicated partner sees none of it.
      expect((await api.get(URL, w.other.headers)).data.delivery_addresses).toEqual([])
    })

    it("completes one JYT left half filled", async () => {
      const id = await w.warehouse(w.seller.id, { address_1: "Old Road", city: "Testpur", country_code: "in" })
      expect(await w.check("address")).toMatchObject({ state: "needs_you", action: { label: "Complete address" } })
      await api.post(`${URL}/${id}`, GOOD, w.seller.headers)
      expect((await w.check("address")).state).toBe("ready")
    })

    it("a real change gives couriers a new name for the place; saving the same does not", async () => {
      const id = await w.warehouse(w.seller.id, { ...GOOD, postal_code: "560001", phone: "9876543210", country_code: "in" })
      const names = { shiprocket_pickup_location: "warehouse-old", delhivery_warehouse_name: "warehouse-old", kept: "yes" }
      await (getContainer().resolve(Modules.STOCK_LOCATION) as any).updateStockLocations(id, { metadata: names })

      await api.post(`${URL}/${id}`, GOOD, w.seller.headers)
      expect((await location(id)).metadata).toEqual(names)

      const res = await api.post(`${URL}/${id}`, { ...GOOD, address_1: "2 New Lane" }, w.seller.headers)
      expect(res.data.delivery_addresses[0].address.address_1).toBe("2 New Lane")
      const moved = await location(id)
      expect(moved.address.address_1).toBe("2 New Lane")
      expect(moved.metadata.kept).toBe("yes")
      expect(moved.metadata.shiprocket_pickup_location || moved.metadata.delhivery_warehouse_name).toBeFalsy()
      const first = `warehouse-${id.slice(-8)}`
      expect(pickupNicknameForLocation(id)).toBe(first)
      expect(pickupNicknameForLocation(id, moved.metadata)).toBe(`${first}-2`)
      expect(delhiveryWarehouseNameForLocation(id, moved.metadata)).toBe(`${first}-2`)

      await api.post(`${URL}/${id}`, { ...GOOD, address_1: "3 Newer Lane" }, w.seller.headers)
      expect(pickupNicknameForLocation(id, (await location(id)).metadata)).toBe(`${first}-3`)
    })
  })
})
