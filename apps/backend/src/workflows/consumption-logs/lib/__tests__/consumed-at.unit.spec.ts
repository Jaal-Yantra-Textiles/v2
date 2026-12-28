import { pickCostSetters, resolveConsumedAt } from "../consumed-at"

const NOW = new Date("2026-12-29T10:00:00Z")

describe("resolveConsumedAt (#1620)", () => {
  it("absent means now — live capture is unchanged", () => {
    for (const v of [undefined, null, ""]) {
      const r = resolveConsumedAt(v as any, NOW)
      expect(r.ok && r.consumed_at.getTime()).toBe(NOW.getTime())
    }
  })

  it("carries a real past date", () => {
    const r = resolveConsumedAt("2026-07-14T00:00:00Z", NOW)
    expect(r.ok && r.consumed_at.toISOString()).toBe("2026-07-14T00:00:00.000Z")
  })

  it("refuses a future date, allows a few minutes of clock skew", () => {
    expect(resolveConsumedAt("2027-01-01T00:00:00Z", NOW).ok).toBe(false)
    expect(resolveConsumedAt(new Date(NOW.getTime() + 6 * 60 * 1000), NOW).ok).toBe(false)
    expect(resolveConsumedAt(new Date(NOW.getTime() + 2 * 60 * 1000), NOW).ok).toBe(true)
  })

  it("refuses something that is not a date", () => {
    expect(resolveConsumedAt("last tuesday", NOW).ok).toBe(false)
  })
})

describe("pickCostSetters (#1620)", () => {
  const log = (o: Record<string, any>) => ({ inventory_item_id: "iitem_1", unit_cost: 300, ...o })

  it("a July purchase logged today does not overwrite a later, already-committed price", () => {
    const batch = [log({ id: "july", unit_cost: 300, consumed_at: "2026-07-14T00:00:00Z" })]
    const committed = [log({ id: "nov", unit_cost: 500, consumed_at: "2026-11-02T00:00:00Z" })]
    expect(pickCostSetters(batch, committed).size).toBe(0)
  })

  it("a log used later than anything committed does set the cost", () => {
    const batch = [log({ id: "dec", unit_cost: 520, consumed_at: "2026-12-20T00:00:00Z" })]
    const committed = [log({ id: "nov", unit_cost: 500, consumed_at: "2026-11-02T00:00:00Z" })]
    expect(pickCostSetters(batch, committed).get("iitem_1")?.id).toBe("dec")
  })

  it("within one batch the latest-used wins, not the last listed", () => {
    const batch = [
      log({ id: "new", unit_cost: 500, consumed_at: "2026-11-02T00:00:00Z" }),
      log({ id: "old", unit_cost: 300, consumed_at: "2026-07-14T00:00:00Z" }),
    ]
    expect(pickCostSetters(batch, []).get("iitem_1")?.id).toBe("new")
  })

  it("a committed log with no price does not block; a batch log with no price sets nothing", () => {
    const committed = [log({ id: "free", unit_cost: null, consumed_at: "2026-12-25T00:00:00Z" })]
    expect(pickCostSetters([log({ id: "a", consumed_at: "2026-07-14T00:00:00Z" })], committed).get("iitem_1")?.id).toBe("a")
    expect(pickCostSetters([log({ id: "b", unit_cost: 0, consumed_at: "2026-12-28T00:00:00Z" })], []).size).toBe(0)
  })

  it("materials are judged separately", () => {
    const batch = [
      log({ id: "a", inventory_item_id: "iitem_1", consumed_at: "2026-07-14T00:00:00Z" }),
      log({ id: "b", inventory_item_id: "iitem_2", consumed_at: "2026-07-14T00:00:00Z" }),
    ]
    const committed = [log({ id: "c", inventory_item_id: "iitem_1", consumed_at: "2026-11-02T00:00:00Z" })]
    expect([...pickCostSetters(batch, committed).keys()]).toEqual(["iitem_2"])
  })
})
