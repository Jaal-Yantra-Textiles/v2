import { planParcels } from "../design-parcels"
import { partnerOrderParcelStatus } from "../partner-order-link"
import { describeDesignParcel } from "../../admin/lib/design-parcels"

const step = (id: string, key: string, parcel: any, over: any = {}) => ({ id, key, state: "in_progress", started_at: null, done_at: null, parcel, ...over }) as any
const INDIA_POST = { state: "sent", carrier: "India Post", tracking_number: "ZZ000000021IN", tracking_url: "https://example.test/track/ZZ000000021IN", tracking_available: false, waiting_for_jyt: false }

describe("the parcels of a design for staff", () => {
  it("lists one row per step that has a box, in the plan's order", () => {
    const rows = planParcels({
      phases: [
        { key: "design", steps: [step("design:design", "design", null)] },
        { key: "sample", steps: [step("sample:fabric_courier", "fabric_courier", INDIA_POST, { started_at: "2027-01-05T00:00:00.000Z" }), step("sample:sample_make", "sample_make", null)] },
        { key: "full", steps: [step("full:courier", "courier", { ...INDIA_POST, state: "received", tracking_available: true }, { state: "done", done_at: "2027-01-09T00:00:00.000Z" })] },
      ],
    })
    expect(rows.map((r) => [r.step_id, r.phase, r.step, r.state])).toEqual([
      ["sample:fabric_courier", "sample", "fabric_courier", "sent"],
      ["full:courier", "full", "courier", "received"],
    ])
    expect(rows[0]).toMatchObject({ carrier: "India Post", tracking_number: "ZZ000000021IN", tracking_available: false, sent_at: "2027-01-05T00:00:00.000Z" })
    expect(planParcels(null)).toEqual([])
  })

  it("reads each row in the producer's words", () => {
    const [unscanned, received] = planParcels({
      phases: [{ key: "sample", steps: [step("a", "fabric_courier", INDIA_POST), step("b", "sample_courier", { ...INDIA_POST, state: "received", tracking_available: true })] }],
    })
    expect(describeDesignParcel(unscanned)).toEqual({
      what: "Fabric to the maker (sample)", number: "India Post ZZ000000021IN", href: "https://example.test/track/ZZ000000021IN", where: "Tracking not available yet", color: "blue",
    })
    expect(describeDesignParcel(received)).toMatchObject({ what: "Sample (sample)", where: "Received", color: "green" })
  })

  it("a parcel JYT still has to book says so, with no number and no link", () => {
    const [row] = planParcels({ phases: [{ key: "full", steps: [step("c", "stage_courier", { state: "not_sent", carrier: "India Post", tracking_number: null, tracking_url: null, tracking_available: false, waiting_for_jyt: true })] }] })
    expect(describeDesignParcel(row)).toEqual({ what: "Pieces to the next maker (full order)", number: "India Post", href: null, where: "Waiting for JYT to book", color: "orange" })
  })

  it("never links to anything but https", () => {
    const [row] = planParcels({ phases: [{ key: "full", steps: [step("d", "courier", { ...INDIA_POST, tracking_url: "javascript:alert(1)" })] }] })
    expect(describeDesignParcel(row).href).toBeNull()
  })
})

describe("the parcel on the order link page", () => {
  it.each([
    ["booking_pending", "Being booked"],
    ["created", "Booked"],
    ["picked_up", "Picked up"],
    ["in_transit", "In transit"],
    ["delivered", "Delivered"],
    ["rto", "Returning to sender"],
    [undefined, "Booked"],
  ])("%s reads %s", (status, label) => {
    expect(partnerOrderParcelStatus(status)).toBe(label)
  })
})
