import { DECLINE_REASONS, declineLine, declineReasonForProducer, readDecline } from "../decline-run"
import { isDeclineReasonButton, PENDING_DECLINE_KEY, pendingDecline } from "../../workflows/whatsapp/decline-reason-ask"
import { resolveRunActionFromButton } from "../../workflows/whatsapp/whatsapp-message-handler"
import { sendToSetBy } from "../../workflows/production-runs/lib/run-send-to"
import { isDecidedPayout, isOpenProducerReport } from "../../workflows/payment_submissions/lib/failure-report-hold"

const refusal = (body: any) => {
  try {
    readDecline(body)
    return null
  } catch (e: any) {
    return e.message as string
  }
}

describe("why a maker turns a job down", () => {
  it.each(DECLINE_REASONS)("%s reads the same after it is written on the run", (reason) => {
    const line = declineLine(readDecline({ reason, notes: "Two looms (of 3) are down" }))
    expect(declineReasonForProducer(line)).toContain("Two looms (of 3) are down")
    expect(declineReasonForProducer(line)).not.toMatch(/Declined by partner|No reason/)
  })

  it("an older app sends no reason: accepted, and recorded as that", () => {
    for (const body of [undefined, null, {}, { reason: null }, { reason: undefined, notes: "" }]) {
      expect(declineLine(readDecline(body as any))).toBe("Declined by partner (no reason given (older app))")
    }
    expect(declineReasonForProducer("Declined by partner (no reason given (older app))")).toBe("No reason given")
    expect(declineReasonForProducer(declineLine(readDecline({ notes: "Too busy" })))).toBe("No reason given. Too busy")
  })

  it("anything that sends a reason must send a real one", () => {
    expect(refusal({ reason: "" })).toContain("Invalid reason")
    expect(refusal({ reason: "busy" })).toContain("Invalid reason")
    expect(refusal({ reason: ["capacity"] })).toContain("Invalid reason")
    expect(refusal({ reason: "toString" })).toContain("Invalid reason")
    for (const notes of [undefined, "", "   ", 7])
      expect(refusal({ reason: "other", notes })).toContain("Say in a few words")
    expect(refusal({ reason: "other", notes: "..." })).toBeTruthy()
  })

  it("the producer never reads a phone number, a link or a UPI id", () => {
    for (const notes of ["Call me 98765 43210", "see www.shop.in", "pay asha@okbank"]) {
      expect(refusal({ reason: "capacity", notes })).toContain("not allowed")
      // From an older app it is kept for staff and left out for the producer.
      const line = declineLine(readDecline({ notes }))
      expect(line).toContain(notes)
      expect(declineReasonForProducer(line)).toBe("No reason given")
    }
  })

  it("a run that ended for another reason says nothing", () => {
    for (const line of [null, "", "The maker declined the job", "Auto-reassigned: no response after 2 reminders"]) {
      expect(declineReasonForProducer(line)).toBeNull()
    }
  })
})

describe("the reason typed on WhatsApp", () => {
  const now = Date.parse("2026-06-01T10:00:00Z")
  const meta = (at: string) => ({ [PENDING_DECLINE_KEY]: { run_id: "prod_run_1", asked_at: at } })
  it("is waited for 30 minutes, not a second more", () => {
    expect(pendingDecline(meta("2026-06-01T09:30:00Z"), now)?.run_id).toBe("prod_run_1")
    expect(pendingDecline(meta("2026-06-01T09:29:59Z"), now)).toBeNull()
    expect(pendingDecline(meta("not a date"), now)).toBeNull()
    expect(pendingDecline({}, now)).toBeNull()
  })
  it("its buttons name the job; any other button drops the ask", () => {
    expect(resolveRunActionFromButton("decline_note_prod_run_1", "Turn it down", {})).toEqual({
      action: "decline_note",
      runId: "prod_run_1",
    })
    expect(resolveRunActionFromButton("decline_keep_prod_run_1", "Keep the job", {})).toEqual({
      action: "decline_keep",
      runId: "prod_run_1",
    })
    expect(
      ["decline_other_prod_run_1", "decline_note_prod_run_1", "decline_keep_prod_run_1"].every(isDeclineReasonButton)
    ).toBe(true)
    expect(
      ["accept_prod_run_1", "decline_prod_run_1", "decline_capacity_prod_run_1", undefined].some(isDeclineReasonButton)
    ).toBe(false)
  })
})

describe("who set where the pieces go", () => {
  const at = (id: string, by?: any) => ({
    send_to_kind: "location" as const,
    send_to_location_id: id,
    send_to_set_by: by,
  })
  it("JYT's word stands even on the producer's own warehouse", () => {
    expect(sendToSetBy(at("mine", "jyt"), ["mine"])).toBe("jyt")
    expect(sendToSetBy(at("mine", "producer"), [])).toBe("producer")
  })
  it("set before it was recorded: read from the place", () => {
    expect(sendToSetBy(at("mine", null), ["mine"])).toBe("producer")
    expect(sendToSetBy(at("jyt-store"), ["mine"])).toBe("jyt")
    expect(sendToSetBy({ send_to_kind: "customer", send_to_order_id: "order_1" }, ["mine"])).toBe("jyt")
    expect(sendToSetBy({}, ["mine"])).toBeNull()
  })
})

describe("what holds a maker's pay", () => {
  const report = (o: any = {}) => ({ status: "rework", fault: "maker", metadata: { reported_by: "producer" }, ...o })
  it("only a producer's report that is not settled", () => {
    expect(isOpenProducerReport(report())).toBe(true)
    expect(isOpenProducerReport(report({ status: "open" }))).toBe(true)
    for (const status of ["reworked", "deducted", "waived"])
      expect(isOpenProducerReport(report({ status }))).toBe(false)
    expect(isOpenProducerReport(report({ metadata: null }))).toBe(false)
    expect(isOpenProducerReport(report({ fault: "not_maker" }))).toBe(false)
  })
  it("never a payout already decided", () => {
    expect(["Approved", "Paid"].every(isDecidedPayout)).toBe(true)
    expect(["Draft", "Pending", "Under_Review", null].some(isDecidedPayout)).toBe(false)
  })
})
