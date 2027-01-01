import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { isLocalHandover, pickupPlace, resolvePickupPoint } from "../pickup-point"
import { confirmationDelivery } from "../../workflows/order-confirmation-email-lib"

const containerWith = (options: any[] | Error) => ({
  resolve: (k: string) =>
    k === ContainerRegistrationKeys.QUERY
      ? {
          graph: async () => {
            if (options instanceof Error) throw options
            return { data: options }
          },
        }
      : undefined,
})

describe("pickup point for customer emails", () => {
  it("formats the place from a location address", () => {
    expect(pickupPlace({ city: "Melbourne", province: "VIC" })).toBe("Melbourne, VIC")
    expect(pickupPlace({ city: "Melbourne" })).toBe("Melbourne")
    expect(pickupPlace({ province: "VIC" })).toBeNull()
    expect(pickupPlace(null)).toBeNull()
  })

  it("finds the pickup location behind a pickup option", async () => {
    const c = containerWith([
      {
        id: "so_1",
        service_zone: {
          fulfillment_set: {
            type: "pickup",
            location: { name: "Australia — In Person (Melbourne)", address: { city: "Melbourne", province: "VIC" } },
          },
        },
      },
    ])
    expect(await resolvePickupPoint(c, ["so_1", null])).toEqual({
      name: "Australia — In Person (Melbourne)",
      place: "Melbourne, VIC",
      country_code: null,
    })
  })

  it("carries the pickup location's country", async () => {
    const c = containerWith([
      {
        id: "so_dsl",
        service_zone: {
          fulfillment_set: {
            type: "pickup",
            location: { name: "Dharamshala", address: { city: "Dharamshala", province: "Himachal Pradesh", country_code: "IN" } },
          },
        },
      },
    ])
    expect((await resolvePickupPoint(c, ["so_dsl"]))?.country_code).toBe("in")
  })

  describe("isLocalHandover", () => {
    const dharamshala = { name: "Dharamshala", place: "Dharamshala, Himachal Pradesh", country_code: "in" }

    it("is NOT a handover when a pickup-option order was shipped abroad (order #5013: Dharamshala pickup, sent to Sweden)", () => {
      expect(isLocalHandover(dharamshala, { country_code: "se" })).toBe(false)
    })

    it("is a handover in the pickup point's own country, any case", () => {
      expect(isLocalHandover(dharamshala, { country_code: "IN" })).toBe(true)
    })

    it("keeps the pickup reading when either country is unknown", () => {
      expect(isLocalHandover({ ...dharamshala, country_code: null }, { country_code: "se" })).toBe(true)
      expect(isLocalHandover(dharamshala, null)).toBe(true)
      expect(isLocalHandover(dharamshala, { country_code: "" })).toBe(true)
    })

    it("is never a handover without a pickup point", () => {
      expect(isLocalHandover(null, { country_code: "in" })).toBe(false)
    })
  })

  it("is null for a shipping option, no option, or a failed lookup", async () => {
    const shipping = containerWith([{ id: "so_2", service_zone: { fulfillment_set: { type: "shipping" } } }])
    expect(await resolvePickupPoint(shipping, ["so_2"])).toBeNull()
    expect(await resolvePickupPoint(shipping, [])).toBeNull()
    expect(await resolvePickupPoint(containerWith(new Error("db down")), ["so_3"])).toBeNull()
  })

  it("drops the shipping address from the confirmation for a pickup", () => {
    const order = {
      shipping_methods: [{ name: "In Person Pickup (Melbourne)" }],
      shipping_address: { first_name: "Levi", address_1: "1 Some St", city: "Melbourne", country_code: "au" },
      items: [{ metadata: {} }],
    }
    const pickup = { name: "Australia — In Person (Melbourne)", place: "Melbourne, VIC" }
    expect(confirmationDelivery(order, pickup)).toEqual({
      method: "In Person Pickup (Melbourne)",
      address_lines: [],
      made_to_order: false,
      pickup,
    })
    const shipped = confirmationDelivery(order)
    expect(shipped.pickup).toBeNull()
    expect(shipped.address_lines.length).toBeGreaterThan(1)
  })
})
