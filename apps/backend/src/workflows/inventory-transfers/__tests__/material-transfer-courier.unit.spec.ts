import {
  AUTO_RECEIVE_KEY,
  buildMaterialTransferShipmentInput,
  courierBookingRefusal,
  shouldAutoReceiveTransfer,
} from "../lib/material-transfer-courier"

const base = {
  id: "gtrf_1",
  status: "in_transit",
  production_run_id: null,
  inventory_item_id: "iitem_1",
  shipment_id: null,
  from_location_id: "sloc_a",
  to_location_id: "sloc_b",
}

describe("courierBookingRefusal", () => {
  it("allows an in-transit material transfer with no courier", () => {
    expect(courierBookingRefusal(base, "gtrf_1")).toBeNull()
  })

  it("refuses a second booking for the same parcel", () => {
    expect(courierBookingRefusal({ ...base, shipment_id: "invship_1" }, "gtrf_1")).toMatch(
      /already has a courier booking/
    )
  })

  it("refuses a run's output, a received and a cancelled transfer, and a missing one", () => {
    expect(courierBookingRefusal({ ...base, production_run_id: "prod_run_1" }, "gtrf_1")).toMatch(/on the run/)
    expect(courierBookingRefusal({ ...base, status: "delivered" }, "gtrf_1")).toMatch(/already received/)
    expect(courierBookingRefusal({ ...base, status: "cancelled" }, "gtrf_1")).toMatch(/cancelled/)
    expect(courierBookingRefusal(null, "gtrf_x")).toMatch(/not found/)
  })
})

describe("buildMaterialTransferShipmentInput", () => {
  const destinationAddress = {
    company: "Shramdaan India Warehouse",
    address_1: "Bina Barah Road",
    city: "Deori",
    province: "Madhya Pradesh",
    postal_code: "470226",
    country_code: "in",
    phone: "6261325019",
  }

  it("ships whole pieces prepaid, referenced by the transfer id", () => {
    const out = buildMaterialTransferShipmentInput({
      transferId: "gtrf_1",
      itemName: "Muslin / S",
      sku: "BUTTERFLY-MUSLIN-S",
      quantity: 1,
      pickupLocationName: "Dharamshala",
      destinationAddress,
      weightGrams: 300,
    })
    expect(out.reference_id).toBe("gtrf_1")
    expect(out.payment_mode).toBe("prepaid")
    expect(out.items).toEqual([
      { name: "Muslin / S", sku: "BUTTERFLY-MUSLIN-S", quantity: 1, unit_price: 0 },
    ])
    expect(out.weight_grams).toBe(300)
    expect(out.to).toMatchObject({ name: "Shramdaan India Warehouse", pincode: "470226", country: "IN" })
  })

  it("puts fractional metres on one parcel line and keeps the amount in the name", () => {
    const out = buildMaterialTransferShipmentInput({
      transferId: "gtrf_2",
      itemName: "Cotton linen",
      quantity: 3.5,
      unitValue: 200,
      pickupLocationName: "x",
      destinationAddress,
    })
    expect(out.items[0]).toMatchObject({ name: "Cotton linen (3.5)", quantity: 1, unit_price: 200 })
    expect(out.sub_total).toBe(200)
    expect(out.weight_grams).toBe(500)
  })
})

describe("shouldAutoReceiveTransfer", () => {
  const meta = { context: "goods_transfer", goods_transfer_id: "gtrf_1", [AUTO_RECEIVE_KEY]: true }

  it("counts the transfer in when the status advances to delivered and it opted in", () => {
    expect(shouldAutoReceiveTransfer(meta, true, "delivered")).toBe("gtrf_1")
  })

  it("does nothing on a repeated delivered push, any other status, or without opt-in", () => {
    expect(shouldAutoReceiveTransfer(meta, false, "delivered")).toBeNull()
    expect(shouldAutoReceiveTransfer(meta, true, "out_for_delivery")).toBeNull()
    expect(shouldAutoReceiveTransfer({ ...meta, [AUTO_RECEIVE_KEY]: false }, true, "delivered")).toBeNull()
    // Run transfers booked before this change carry no key: unchanged behaviour.
    expect(shouldAutoReceiveTransfer({ context: "goods_transfer", goods_transfer_id: "gtrf_9" }, true, "delivered")).toBeNull()
    expect(shouldAutoReceiveTransfer({ context: "inventory_order" }, true, "delivered")).toBeNull()
    expect(shouldAutoReceiveTransfer(null, true, "delivered")).toBeNull()
  })
})
