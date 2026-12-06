import { ATTEMPT_GRACE_MS, decideOpenLink, parsePayuTime, type PayuLinkState } from "../payu-link-state"

const now = new Date("2026-12-03T06:00:00Z")
const ago = (min: number) => new Date(now.getTime() - min * 60 * 1000)
const txn = (status: string, createdMinAgo: number, extra: any = {}) => ({
  status,
  created_at: ago(createdMinAgo),
  amount: 20,
  txnid: null,
  ...extra,
})
const state = (txns: any[], active = true): PayuLinkState => ({ active, txns })

describe("decideOpenLink (#2732 — a dead PayU link is never handed back)", () => {
  it("keeps today's behaviour when PayU cannot be asked", () => {
    expect(decideOpenLink(null, now, 20)).toEqual({ action: "reuse" })
  })

  it("reuses an active link nobody has tried yet", () => {
    expect(decideOpenLink(state([]), now, 20)).toEqual({ action: "reuse" })
  })

  it("records a payment PayU has but the webhook never brought", () => {
    expect(decideOpenLink(state([txn("success", 3, { txnid: "T1" })]), now, 20)).toEqual({ action: "settle", txnid: "T1" })
  })

  it("does not record a success smaller than what is due", () => {
    const d = decideOpenLink(state([txn("success", 30, { amount: 5 })]), now, 20)
    expect(d.action).not.toBe("settle")
  })

  it("replaces the link once an attempt has been stuck past the grace period (the local e2e case)", () => {
    expect(decideOpenLink(state([txn("initiated", 20)]), now, 20)).toEqual({ action: "replace", why: "attempt_abandoned" })
  })

  it("waits while an attempt is recent — a UPI payment may still land", () => {
    const d = decideOpenLink(state([txn("initiated", 5)]), now, 20)
    expect(d).toEqual({ action: "wait", until: new Date(ago(5).getTime() + ATTEMPT_GRACE_MS) })
  })

  it("replaces straight away after a payment that failed", () => {
    expect(decideOpenLink(state([txn("failure", 1)]), now, 20)).toEqual({ action: "replace", why: "attempt_failed" })
  })

  it("replaces a link PayU has switched off or expired", () => {
    expect(decideOpenLink(state([], false), now, 20)).toEqual({ action: "replace", why: "link_inactive" })
  })
})

describe("parsePayuTime", () => {
  it("reads PayU's zone-less India time", () => {
    expect(parsePayuTime("2026-12-03 10:52:26.0")?.toISOString()).toBe("2026-12-03T05:22:26.000Z")
  })
  it("returns null for nothing", () => {
    expect(parsePayuTime(null)).toBeNull()
  })
})
