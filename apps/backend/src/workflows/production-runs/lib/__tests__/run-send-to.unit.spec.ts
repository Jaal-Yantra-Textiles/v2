import {
  buildSendToView,
  planSendToWrite,
  resolveTransferDestination,
  runSendToTarget,
} from "../run-send-to"

describe("planSendToWrite", () => {
  it("clears all three columns on kind null", () => {
    expect(planSendToWrite({ kind: null, location_id: "sloc_1" }, {})).toEqual({
      send_to_kind: null,
      send_to_location_id: null,
      send_to_order_id: null,
    })
  })

  it("stores a location and drops any order", () => {
    expect(
      planSendToWrite({ kind: "location", location_id: " sloc_1 ", order_id: "order_9" }, {})
    ).toEqual({
      send_to_kind: "location",
      send_to_location_id: "sloc_1",
      send_to_order_id: null,
    })
  })

  it("refuses a location with no location_id", () => {
    expect(() => planSendToWrite({ kind: "location" }, {})).toThrow(/location_id is required/)
  })

  it("a customer falls back to the run's own order", () => {
    expect(planSendToWrite({ kind: "customer" }, { order_id: "order_1" })).toEqual({
      send_to_kind: "customer",
      send_to_location_id: null,
      send_to_order_id: "order_1",
    })
  })

  it("an explicit order wins over the run's", () => {
    expect(
      planSendToWrite({ kind: "customer", order_id: "order_2" }, { order_id: "order_1" })
        .send_to_order_id
    ).toBe("order_2")
  })

  it("refuses a customer when no order is known", () => {
    expect(() => planSendToWrite({ kind: "customer" }, { order_id: null })).toThrow(
      /not linked to a customer order/
    )
  })
})

describe("runSendToTarget", () => {
  it("is null when the kind has no id beside it", () => {
    expect(runSendToTarget({ send_to_kind: "location", send_to_location_id: null })).toBeNull()
    expect(runSendToTarget({ send_to_kind: "customer", send_to_order_id: "" })).toBeNull()
    expect(runSendToTarget({})).toBeNull()
  })
})

describe("resolveTransferDestination", () => {
  const toLocation = { send_to_kind: "location" as const, send_to_location_id: "sloc_jyt" }
  const toCustomer = { send_to_kind: "customer" as const, send_to_order_id: "order_1" }

  it("uses the run's location when none is sent", () => {
    expect(resolveTransferDestination({ run: toLocation, audience: "partner" })).toEqual({
      kind: "location",
      locationId: "sloc_jyt",
      source: "run",
    })
  })

  it("uses the run's customer order when none is sent", () => {
    expect(resolveTransferDestination({ run: toCustomer, audience: "partner" })).toEqual({
      kind: "customer",
      orderId: "order_1",
      source: "run",
    })
  })

  it("refuses when nothing is sent and nothing is set", () => {
    expect(() => resolveTransferDestination({ run: {}, audience: "partner" })).toThrow(
      /Ask JYT where to send it/
    )
    expect(() => resolveTransferDestination({ run: {}, audience: "admin" })).toThrow(
      /no 'send to' destination/
    )
  })

  it("keeps the old behaviour: a sent location is used when the run has none", () => {
    expect(
      resolveTransferDestination({ run: {}, requestedLocationId: "sloc_x", audience: "partner" })
    ).toEqual({ kind: "location", locationId: "sloc_x", source: "request" })
  })

  it("lets a partner send the same location staff set", () => {
    expect(
      resolveTransferDestination({
        run: toLocation,
        requestedLocationId: "sloc_jyt",
        audience: "partner",
      })
    ).toMatchObject({ kind: "location", locationId: "sloc_jyt" })
  })

  it("refuses a partner naming a different location than staff set", () => {
    expect(() =>
      resolveTransferDestination({
        run: toLocation,
        requestedLocationId: "sloc_other",
        audience: "partner",
      })
    ).toThrow(/JYT has set where this work goes/)
  })

  it("refuses a partner naming a location when staff set the customer", () => {
    expect(() =>
      resolveTransferDestination({
        run: toCustomer,
        requestedLocationId: "sloc_other",
        audience: "partner",
      })
    ).toThrow(/JYT has set where this work goes/)
  })

  it("lets staff override the run's destination", () => {
    expect(
      resolveTransferDestination({
        run: toLocation,
        requestedLocationId: "sloc_other",
        audience: "admin",
      })
    ).toEqual({ kind: "location", locationId: "sloc_other", source: "request" })
  })
})

describe("buildSendToView", () => {
  it("is null when nothing is set", () => {
    expect(buildSendToView({}, {})).toBeNull()
  })

  it("shows a location by name with a city/pincode line", () => {
    const view = buildSendToView(
      { send_to_kind: "location", send_to_location_id: "sloc_jyt" },
      {
        location: {
          id: "sloc_jyt",
          name: "Dharamshala Warehouse",
          address: {
            address_1: "Khanyara Road",
            city: "Dharamshala",
            postal_code: "176215",
            country_code: "in",
            phone: "9800000000",
          },
        },
      }
    )
    expect(view).toMatchObject({
      kind: "location",
      name: "Dharamshala Warehouse",
      summary: "Dharamshala 176215",
      location_id: "sloc_jyt",
      phone: "9800000000",
      missing: [],
    })
  })

  it("shows a customer as a shipping label only", () => {
    const view = buildSendToView(
      { send_to_kind: "customer", send_to_order_id: "order_1" },
      {
        order: {
          id: "order_1",
          email: "buyer@example.com",
          customer_id: "cus_1",
          shipping_address: {
            first_name: "Asha",
            last_name: "Rao",
            address_1: "12 Lake Road",
            city: "Pune",
            postal_code: "411001",
            phone: "9811111111",
            metadata: { note: "private" },
          },
        } as any,
      }
    )
    expect(view).toMatchObject({
      kind: "customer",
      name: "Asha Rao",
      summary: "Pune 411001",
      location_id: null,
      address_1: "12 Lake Road",
      phone: "9811111111",
    })
    expect(Object.keys(view!).sort()).toEqual(
      [
        "address_1",
        "address_2",
        "city",
        "country_code",
        "kind",
        "location_id",
        "missing",
        "name",
        "phone",
        "postal_code",
        "province",
        "summary",
      ].sort()
    )
    expect(JSON.stringify(view)).not.toContain("buyer@example.com")
    expect(JSON.stringify(view)).not.toContain("cus_1")
  })

  it("still says 'set' when the location cannot be read, and lists what is missing", () => {
    const view = buildSendToView(
      { send_to_kind: "location", send_to_location_id: "sloc_gone" },
      { location: null }
    )
    expect(view).toMatchObject({ kind: "location", location_id: "sloc_gone", name: null })
    expect(view!.missing).toEqual(["street address", "city", "pincode", "phone"])
  })
})
