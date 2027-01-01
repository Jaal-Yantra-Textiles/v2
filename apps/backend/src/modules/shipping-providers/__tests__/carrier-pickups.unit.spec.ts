import { carrierPickupMetadataKey } from "../carrier-pickups"
import { SHIPROCKET_PICKUP_METADATA_KEY } from "../pickup-locations"
import { DELHIVERY_WAREHOUSE_METADATA_KEY } from "../delhivery-warehouses"

/**
 * Which carrier's registry a pickup belongs to.
 *
 * `ensureCarrierPickup` falls through to Shiprocket for anything it does not
 * recognise, so an unlisted carrier does not fail — it registers a SHIPROCKET
 * nickname and hands it to a different carrier, which then refuses the manifest
 * with a warehouse-not-found error that points at the shipment rather than at
 * the registration. That is the defect this module was written for
 * (`create-production-run-transfer.ts`, order #5003), and `starfleet` was the
 * third surface to hit it.
 */
describe("carrierPickupMetadataKey", () => {
  it("keeps each carrier on its own registry", () => {
    expect(carrierPickupMetadataKey("shiprocket")).toBe(
      SHIPROCKET_PICKUP_METADATA_KEY
    )
    expect(carrierPickupMetadataKey("delhivery")).toBe(
      DELHIVERY_WAREHOUSE_METADATA_KEY
    )
  })

  /**
   * 🔴 StarFleet (Delhivery International) has NO warehouse-create endpoint of
   * its own. A StarFleet pickup is registered through the domestic
   * `clientwarehouse/create` and referenced by that same name as
   * `pickup_warehouse_id` — so it must resolve to Delhivery's key, not its own
   * and certainly not Shiprocket's.
   */
  it("puts starfleet on Delhivery's registry, not Shiprocket's", () => {
    expect(carrierPickupMetadataKey("starfleet")).toBe(
      DELHIVERY_WAREHOUSE_METADATA_KEY
    )
    expect(carrierPickupMetadataKey("starfleet")).not.toBe(
      SHIPROCKET_PICKUP_METADATA_KEY
    )
  })

  it("returns undefined for a carrier it does not know", () => {
    expect(carrierPickupMetadataKey("bluedart")).toBeUndefined()
    expect(carrierPickupMetadataKey("")).toBeUndefined()
  })

  /**
   * The two keys must stay distinct. If they ever collapsed, a location
   * registered with one carrier would read as registered with the other and
   * `ensureCarrierPickup` would return a name the carrier has never seen.
   */
  it("keeps the two registries from colliding", () => {
    expect(SHIPROCKET_PICKUP_METADATA_KEY).not.toBe(
      DELHIVERY_WAREHOUSE_METADATA_KEY
    )
  })
})

/**
 * #2949 — a run's "Send onwards" on DTDC fell through to the Shiprocket branch
 * and registered a SHIPROCKET pickup for a DTDC booking. DTDC (and Blue Dart)
 * take the ship-from inline; Delhivery on the B2B lane keeps its own warehouse
 * list, registered by the B2B adapter itself. None of them touch a registry here.
 */
describe("ensureCarrierPickup — carriers with no pickup registry here", () => {
  const mockShiprocket = jest.fn(async () => ({ name: "shiprocket-nickname" }))
  const mockDelhivery = jest.fn(async () => ({ name: "delhivery-warehouse" }))
  let ensureCarrierPickup: typeof import("../carrier-pickups").ensureCarrierPickup

  beforeAll(() => {
    jest.resetModules()
    jest.doMock("../pickup-locations", () => ({
      ...jest.requireActual("../pickup-locations"),
      registerShiprocketPickup: mockShiprocket,
    }))
    jest.doMock("../delhivery-warehouses", () => ({
      ...jest.requireActual("../delhivery-warehouses"),
      registerDelhiveryWarehouse: mockDelhivery,
    }))
    ensureCarrierPickup = require("../carrier-pickups").ensureCarrierPickup
  })
  beforeEach(() => {
    mockShiprocket.mockClear()
    mockDelhivery.mockClear()
  })

  it("DTDC registers nothing and answers the location's name", async () => {
    await expect(
      ensureCarrierPickup({} as any, "dtdc", "sloc_1", { name: "Test Weaver Unit" })
    ).resolves.toBe("Test Weaver Unit")
    expect(mockShiprocket).not.toHaveBeenCalled()
    expect(mockDelhivery).not.toHaveBeenCalled()
  })

  it("DTDC with no name answers the location id, still with no registry", async () => {
    await expect(ensureCarrierPickup({} as any, "DTDC", "sloc_1")).resolves.toBe("sloc_1")
    expect(mockShiprocket).not.toHaveBeenCalled()
  })

  it("Delhivery on the B2B lane leaves the retail warehouse registry alone", async () => {
    await expect(
      ensureCarrierPickup({} as any, "delhivery", "sloc_1", { name: "Test Unit", lane: "b2b" })
    ).resolves.toBe("Test Unit")
    expect(mockDelhivery).not.toHaveBeenCalled()
    expect(mockShiprocket).not.toHaveBeenCalled()
  })

  it("Delhivery retail still registers its warehouse; Shiprocket still registers its pickup", async () => {
    await expect(
      ensureCarrierPickup({} as any, "delhivery", "sloc_1", { name: "Test Unit", lane: "b2c" })
    ).resolves.toBe("delhivery-warehouse")
    await expect(ensureCarrierPickup({} as any, "shiprocket", "sloc_1")).resolves.toBe(
      "shiprocket-nickname"
    )
    expect(mockDelhivery).toHaveBeenCalledTimes(1)
    expect(mockShiprocket).toHaveBeenCalledTimes(1)
  })
})
