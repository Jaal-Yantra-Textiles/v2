import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { pickupPlace, resolvePickupPoint } from "../pickup-point"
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
