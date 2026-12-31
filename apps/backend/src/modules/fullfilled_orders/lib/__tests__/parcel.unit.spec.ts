import { overallState, parcelState, readParcel, safeTrackingLink, sampleReceipt } from "../parcel"

const opts = { to: "you" as const, may_count_in: true, carrierName: (c: string) => c.toUpperCase() }
const t = (over: any = {}) => ({ id: "gt_1", status: "in_transit", quantity: 3, shipment_id: "s_1", ...over })
const s = (over: any = {}) => ({ id: "s_1", status: "in_transit", carrier: "delhivery", awb: "AWB1", ...over })

describe("where a parcel is", () => {
  it.each([
    ["booking_pending", "not_sent"],
    ["created", "sent"],
    ["pickup_scheduled", "sent"],
    ["picked_up", "on_the_way"],
    ["in_transit", "on_the_way"],
    ["rto", "on_the_way"],
    ["out_for_delivery", "out_for_delivery"],
    ["delivered", "delivered_not_counted"],
    ["cancelled", "not_sent"],
  ])("courier %s reads %s", (status, state) => {
    expect(parcelState(t(), s({ status }))).toBe(state)
  })

  it("only a person's count makes it received, and none in the box is lost", () => {
    expect(parcelState(t({ status: "delivered", received_quantity: 2 }), s({ status: "in_transit" }))).toBe("received")
    expect(parcelState(t({ status: "delivered", received_quantity: 0 }), s({ status: "delivered" }))).toBe("lost")
  })

  it("pieces with no courier were handed over; fabric with none is still being prepared", () => {
    const bare = t({ status: "draft", shipment_id: null })
    expect(readParcel(bare, null, opts)).toMatchObject({ state: "sent", by_hand: true, can_count_in: true })
    expect(readParcel(bare, null, { ...opts, goods: "fabric" })).toMatchObject({ state: "not_sent", can_count_in: false })
    // Brought by hand it can still be counted in, but nobody is told it was sent.
    expect(readParcel({ ...bare, status: "in_transit", shipped_at: "2030-01-01" }, null, { ...opts, goods: "fabric" })).toMatchObject({
      state: "not_sent", sent_at: null, can_count_in: true,
    })
  })

  it("a sender's own courier is never followed", () => {
    const own = readParcel(t(), s({ own_courier: true, awb: null, tracking_number: "X-1", carrier: "City Van", status: "delivered" }), opts)
    expect(own).toMatchObject({ state: "sent", own_courier: true, carrier_name: "City Van", tracking_number: "X-1" })
  })

  it("India Post tells us nothing yet: said so, until the first scan arrives", () => {
    const post = (status: string) => readParcel(t(), s({ carrier: "india_post", awb: "ZZ1", status }), opts)
    expect(post("created")).toMatchObject({ tracking_available: false, state: "sent", tracking_number: "ZZ1", can_count_in: true })
    expect(post("in_transit")).toMatchObject({ tracking_available: true, state: "on_the_way" })
    expect(readParcel(t(), s({ carrier: "delhivery", status: "created" }), opts).tracking_available).toBe(true)
    expect(readParcel(t(), s({ own_courier: true }), opts).tracking_available).toBe(false)
    expect(readParcel(t(), null, opts).tracking_available).toBe(false)
  })

  it("counting in: not while JYT has yet to book it, not twice, not for someone else's box", () => {
    expect(readParcel(t({ status: "draft" }), s({ status: "booking_pending" }), opts)).toMatchObject({ can_count_in: false, problem: "waiting_for_courier" })
    expect(readParcel(t({ status: "delivered", received_quantity: 3 }), s(), opts).can_count_in).toBe(false)
    expect(readParcel(t(), s(), { ...opts, may_count_in: false }).can_count_in).toBe(false)
  })

  it("gives nothing of the maker's away, and an expected date only when the courier gave one", () => {
    const p = readParcel(t({ from_location_id: "loc_maker" }), s({ label_url: "https://x/label", pickup_location_name: "Lane 4" }), opts)
    expect(JSON.stringify(p)).not.toMatch(/loc_maker|label|Lane 4/)
    expect(p.expected_at).toBeNull()
    expect(readParcel(t(), s({ expected_delivery_at: "2030-01-02" }), opts).expected_at).toBe("2030-01-02T00:00:00.000Z")
  })

  it("links: https only", () => {
    expect(safeTrackingLink("https://track.example/1")).toBe("https://track.example/1")
    for (const bad of ["http://track.example/1", "javascript:alert(1)", "https://u:p@track.example", "data:text/html,x", " ", null]) {
      expect(safeTrackingLink(bad)).toBeNull()
    }
  })

  it("two boxes are as far as the one furthest behind", () => {
    expect(overallState([{ state: "received" }, { state: "on_the_way" }])).toBe("on_the_way")
    expect(overallState([{ state: "received" }, { state: "lost" }])).toBe("received")
    expect(overallState([{ state: "lost" }])).toBe("lost")
    expect(overallState([])).toBe("not_sent")
  })
})

describe("has the producer got the sample", () => {
  const box = (state: any, received_quantity: number | null = null, to: any = "you") => ({ state, to, received_quantity })
  it.each([
    ["nothing sent", [], [], "not_received"],
    ["on its way", [box("on_the_way")], [], "not_received"],
    ["courier says delivered", [box("delivered_not_counted")], [], "not_received"],
    ["counted in", [box("received", 1)], [], "received"],
    ["counted at the next maker only", [box("received", 1, "next_stage")], [], "not_received"],
    ["one of two boxes", [box("received", 1), box("sent")], [], "on_the_way"],
    ["one came, one lost", [box("received", 1), box("lost", 0)], [{}], "received"],
    ["lost, nothing chosen", [box("lost", 0)], [{}], "lost_choose"],
    ["lost, credit", [box("lost", 0)], [{ producer_choice: "credit" }], "lost_credited"],
    ["lost, replacement", [box("lost", 0)], [{ producer_choice: "replacement" }], "replacement_coming"],
  ])("%s", (_n, parcels, lost, code) => {
    const r = sampleReceipt({ parcels: parcels as any, lost: lost as any })
    expect(r.code).toBe(code)
    expect(!!r.why).toBe(code !== "received")
  })
})
