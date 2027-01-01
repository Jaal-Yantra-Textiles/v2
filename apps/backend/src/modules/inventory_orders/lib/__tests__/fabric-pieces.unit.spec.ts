import { failedFabrics, failedFabricsProblem, failureWords, fabricPiecesCredit, fabricsOnJob, someFabricPassed } from "../fabric-pieces"
import { makerOwedOnJob } from "../purchase-bill-job"

// Invented: linen 500 a metre × 2 pieces, cotton 300 × 1, 1.5 m a piece, stitching 400, pattern 1,000.
const linen = { inventory_item_id: "iitem_linen", name: "Test linen", pieces: 2, fabric_extra: 150 }
const cotton = { inventory_item_id: "iitem_cotton", name: "Test cotton", pieces: 1, fabric_extra: 90 }
const job: any = {
  amount: 2686,
  maker_amount: 2560,
  pattern_amount: 1000,
  jyt_fee_amount: 120,
  jyt_fee_gst_amount: 6,
  commission_bps: 0,
  status: "sent",
  fabric_pieces: [linen, cotton],
}
const at = (n: number) => new Date(2026, 0, n)
const failed = (n: number, failed_fabrics: string[] | null, more: any = {}) => ({ result: "failed", outcome: "asked_maker", failed_fabrics, created_at: at(n), ...more })

describe("a sample made in several fabrics", () => {
  it("knows which failed as it stands now, whatever order the checks come in", () => {
    const one = failed(1, ["iitem_cotton"])
    expect(failedFabrics([])).toEqual([])
    expect(failedFabrics([failed(2, ["iitem_linen"]), one])).toEqual(["iitem_linen"])
    expect(failedFabrics([one, { result: "passed", created_at: at(2) }])).toEqual([])
    // JYT inspected the piece made again: a report, not the producer's word.
    expect(failedFabrics([one, { result: "passed", outcome: "inspection", created_at: at(2) }])).toEqual(["iitem_cotton"])
    // JYT found it was not the maker's mistake, or the work was kept for some money back.
    expect(failedFabrics([{ ...one, fault_decision: "not_maker" }])).toEqual([])
    expect(failedFabrics([one, failed(2, null, { outcome: "partial_credit" })])).toEqual([])
    expect(failedFabrics([one, failed(2, ["iitem_cotton"], { outcome: "partial_credit" })])).toEqual(["iitem_cotton"])
  })

  it("can go on when some passed, never before a check or when all failed", () => {
    expect(someFabricPassed(job, [])).toBe(false)
    expect(someFabricPassed(job, [failed(1, ["iitem_cotton"])])).toBe(true)
    expect(someFabricPassed(job, [failed(1, ["iitem_cotton", "iitem_linen"])])).toBe(false)
    expect(someFabricPassed({ fabric_pieces: null }, [failed(1, null)])).toBe(false)
    expect(fabricsOnJob(job, [])!.map((f) => f.state)).toEqual(["not_checked", "not_checked"])
    expect(fabricsOnJob(job, [failed(1, ["iitem_cotton"])])!.map((f) => f.state)).toEqual(["passed", "failed"])
    expect(fabricsOnJob({ fabric_pieces: null }, [])).toBeNull()
  })

  it("asks which fabrics, and only ones of this sample", () => {
    expect(failedFabricsProblem(job, [], null)).toMatch(/Test linen, Test cotton/)
    expect(failedFabricsProblem(job, ["iitem_other"], null)).toMatch(/not part of this sample/)
    expect(failedFabricsProblem(job, ["iitem_linen", "iitem_cotton"], "credit")).toMatch(/Every fabric failed/)
    expect(failedFabricsProblem(job, ["iitem_linen", "iitem_cotton"], "redo")).toBeNull()
    expect(failedFabricsProblem({ fabric_pieces: null }, ["iitem_linen"], null)).toMatch(/not made in several/)
    expect(failedFabricsProblem({ fabric_pieces: null }, null, null)).toBeNull()
  })

  it("gives back one fabric's pieces and never the pattern; the maker does not lose JYT's part", () => {
    // Stitching with the maker's 10%: 1,320, a third is 440; their 10% on the cotton, 90; JYT's 126, a third is 42.
    const credit = fabricPiecesCredit(job, ["iitem_cotton"])
    expect(credit).toEqual({ total: 572, jyt: 42 })
    const checks: any[] = [failed(1, ["iitem_cotton"], { outcome: "partial_credit", credit_amount: credit.total, credit_jyt_amount: credit.jyt })]
    expect(makerOwedOnJob(job, checks)).toMatchObject({ total: 2560 - 530, fixed: 1000 })
    // Both fabrics come to everything but the pattern.
    expect(fabricPiecesCredit(job, ["iitem_cotton", "iitem_linen"]).total).toBe(2686 - 1000)
  })

  it("says which pieces it is about, and what happens to them", () => {
    expect(failureWords(job, { notes: "Crooked hem", failed_fabrics: ["iitem_cotton"], failed_remedy: "redo" })).toBe("Only the pieces in Test cotton: Crooked hem")
    expect(failureWords(job, { notes: "Crooked hem", failed_fabrics: ["iitem_cotton"], failed_remedy: "credit" })).toMatch(/you are not paid for them/)
    expect(failureWords(job, { notes: "Crooked hem" })).toBe("Crooked hem")
  })
})
