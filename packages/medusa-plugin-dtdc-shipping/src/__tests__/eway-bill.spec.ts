import { DtdcProviderAdapter } from "../providers/dtdc/adapter"
import type { CreateShipmentInput } from "../lib/provider-interface"

/** Above ₹50,000 declared, DTDC needs the GST e-way bill number on the booking. */
const input = (over: Partial<CreateShipmentInput> = {}): CreateShipmentInput =>
  ({
    reference_id: "inv_1",
    payment_mode: "prepaid",
    pickup_location_name: "WH-1",
    to: { name: "B", phone: "9999999999", address_1: "1 Road", city: "Delhi", state: "Delhi", pincode: "110042" },
    items: [],
    weight_grams: 500,
    sub_total: 70000,
    ...over,
  }) as CreateShipmentInput

async function booked(i: CreateShipmentInput): Promise<any> {
  const adapter = new DtdcProviderAdapter({ customer_code: "CC", api_key: "k" } as any)
  let seen: any
  ;(adapter as any).client = {
    createShipment: async (p: any) => {
      seen = p
      return { awb_number: "A1", reference_number: "inv_1" }
    },
  }
  await (adapter as any).createShipment(i).catch(() => undefined)
  return seen
}

describe("DTDC e-way bill", () => {
  it("sends the e-way bill number with the booking", async () => {
    const p = await booked(input({ eway_bill: "123456789012" }))
    expect(p.eway_bill).toBe("123456789012")
    expect(p.declared_value).toBe(70000)
  })

  it("leaves it out when there is none", async () => {
    const p = await booked(input())
    expect(p.eway_bill).toBeUndefined()
  })
})
