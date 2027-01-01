import { makerPayoutHold } from "../../modules/inventory_orders/lib/purchase-bill-job"
import { chooseFirstCarrier } from "../courier-booking/first-carrier"
import { jobCourier, whyNotBilled } from "../courier-charge"
import { courierTerms, estimateFrom, fabricFreightTerms, inspectionTrip } from "../courier-terms"

describe("what the producer reads follows the switch", () => {
  it("off: nobody is billed, and no amount is shown", () => {
    expect(courierTerms(false, { amount: 90, days: 3 })).toMatchObject({ who_pays: "not_charged", amount: null, days: null, own_courier_text: null })
    expect(fabricFreightTerms(false)).toMatchObject({ producer_share: 0.5, text: expect.stringContaining("half") })
  })
  it("on: the estimate, or that it is not known", () => {
    expect(courierTerms(true, { amount: 90, days: null })).toMatchObject({ who_pays: "producer", amount: 90, text: expect.stringContaining("₹90") })
    expect(courierTerms(true, null)).toMatchObject({ amount: null, text: "The courier cost is added at actual cost. It is not known yet." })
    expect(fabricFreightTerms(true).producer_share).toBe(1)
  })
  it("by way of JYT's inspection: says so, and says nothing of it otherwise", () => {
    const words = (request: any) => courierTerms(true, { amount: 90, days: null }, inspectionTrip(request)).text
    expect(words({ jyt_inspection: true, purpose: "production" })).toContain("₹90, to JYT for the inspection and then to you.")
    expect(words({ jyt_inspection: true, purpose: "sample" })).toContain("₹90, to JYT for the inspection.")
    expect(words({ jyt_inspection: false, purpose: "sample" })).toContain("₹90. ")
  })
})

describe("the estimate never waits and never guesses", () => {
  const priced: any = { state: "priced", pricePaise: 17_801 }
  it("a price is rounded up to the rupee", async () => expect(await estimateFrom(Promise.resolve(priced))).toEqual({ amount: 179, days: null }))
  it.each([
    ["silent", () => new Promise<any>(() => {})],
    ["broken", () => Promise.reject(new Error("down"))],
    ["refused", async () => ({ state: "not_offered", reason: "too big" })],
    ["unknown", async () => ({ state: "unknown", reason: "off" })],
  ])("%s: not known", async (_n, quote: any) => {
    const at = Date.now()
    expect(await estimateFrom(quote(), 30)).toBeNull()
    expect(Date.now() - at).toBeLessThan(1000)
  })
})

describe("whose courier it is", () => {
  const job = { courier_payer: "producer", status: "sent" }
  const ok = { job, to_jyt: false, reworked: false, transfer: { status: "in_transit" }, shipment: { status: "created" } }
  it("a booking on a job agreed with these terms is billed", () => {
    expect(whyNotBilled(ok)).toBeNull()
    expect(jobCourier(ok).billed).toBe(true)
  })
  it.each([
    ["no job", { job: null }],
    ["agreed before", { job: { courier_payer: null, status: "sent" } }],
    ["going to JYT", { to_jyt: true }],
    ["replaces a lost parcel", { job: { ...job, replaces_transit_loss_id: "loss" } }],
    ["job cancelled", { job: { ...job, status: "cancelled" } }],
    ["after a failed check", { reworked: true }],
    ["carried by hand", { shipment: null }],
    ["the maker's own courier", { shipment: { status: "created", own_courier: true } }],
    ["not booked yet", { shipment: { status: "booking_pending" } }],
    ["booking cancelled", { shipment: { status: "cancelled" } }],
    ["parcel cancelled", { transfer: { status: "cancelled" } }],
  ])("not billed: %s", (_n, over) => expect(whyNotBilled({ ...ok, ...over } as any)).toBeTruthy())
  it("JYT pays for its own and for a replacement; what the job does not say is staff's to say", () => {
    expect(jobCourier({ ...ok, to_jyt: true }).billed).toBe(false)
    expect(jobCourier({ ...ok, job: { replaces_transit_loss_id: "l" } }).billed).toBe(false)
    expect(jobCourier({ ...ok, job: { courier_payer: null } }).billed).toBeNull()
    expect(jobCourier({ ...ok, reworked: true }).billed).toBeNull()
  })
})

describe("the maker's pay never waits for courier cost", () => {
  const job = { status: "sent", quality_checked_at: new Date() }
  const bill = (paid: number, over: any = {}) => ({
    status: "deposit_paid", total: 1120, payment_mode: "full" as const, courier_rupees: 120, adjustments: [],
    payments: paid ? [{ kind: "full", amount: paid, status: "paid" }] : [], ...over,
  })
  it("only the courier is owed: paid out", () => expect(makerPayoutHold(job, bill(1000))).toBeNull())
  it("a rupee of the work is owed too: held", () => expect(makerPayoutHold(job, bill(999))).toBe("bill_not_paid"))
  it("nothing paid, no courier on it, cancelled, or payments not read: held", () => {
    expect(makerPayoutHold(job, bill(0, { total: 100 }))).toBe("bill_not_paid")
    expect(makerPayoutHold(job, bill(1000, { courier_rupees: null }))).toBe("bill_not_paid")
    expect(makerPayoutHold(job, bill(1000, { status: "cancelled" }))).toBe("bill_not_paid")
    expect(makerPayoutHold(job, bill(1000, { payments: undefined }))).toBe("bill_not_paid")
  })
  it("the check still comes first", () => expect(makerPayoutHold({ status: "sent" }, bill(1000))).toBe("awaiting_quality_check"))
})

describe("the carrier the form starts with", () => {
  const at = (pincode: string, country = "IN"): any => ({ pincode, country })
  const ok = { switched_on: true, to_customer: false, place_set: true, ends: { from: at("302001"), to: at("110001") } }
  it("India Post, both ends in India", () => expect(chooseFirstCarrier(ok)).toEqual({ carrier: "india_post", reason: null }))
  it.each([
    ["switched off", { switched_on: false }],
    ["to a customer", { to_customer: true }],
    ["nowhere set", { place_set: false }],
    ["unreadable", { ends: null }],
    ["no pincode", { ends: { from: at(""), to: at("110001") } }],
    ["abroad", { ends: { from: at("302001"), to: at("200001", "AU") } }],
  ])("as before, and why: %s", (_n, over) => {
    const c = chooseFirstCarrier({ ...ok, ...over } as any)
    expect(c.carrier).toBeNull()
    expect(c.reason).toBeTruthy()
  })
})
