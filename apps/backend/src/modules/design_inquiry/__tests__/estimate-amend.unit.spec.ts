import { amendBlockReason, amendedFacets, patchIsEmpty } from "../lib/estimate-amend"

const facets = { technique: "hand_embroidery", quantity: 6, material: null, size: null, style_text: null } as any

describe("amending an estimate request", () => {
  it("fills in what was left out and leaves the rest alone", () => {
    const next = amendedFacets(facets, { material: "Matka HH silk", style_text: "Neckline, flowers" })
    expect(next).toMatchObject({ material: "Matka HH silk", style_text: "Neckline, flowers", size: null })
  })

  it("never changes the technique or the number of pieces", () => {
    const next = amendedFacets(facets, { technique: "stitching", quantity: 60, size: "M, L" } as any)
    expect(next.technique).toBe("hand_embroidery")
    expect(next.quantity).toBe(6)
    expect(next.size).toBe("M, L")
  })

  it("null clears a field; a missing key does not", () => {
    const filled = { ...facets, material: "silk", size: "M" }
    const next = amendedFacets(filled, { material: null })
    expect(next.material).toBeNull()
    expect(next.size).toBe("M")
  })

  it("knows an empty patch", () => {
    expect(patchIsEmpty({})).toBe(true)
    expect(patchIsEmpty({ note: null })).toBe(false)
    expect(patchIsEmpty({ reference_media_ids: [] })).toBe(false)
  })

  it("is refused once a maker has sent a price, or one was accepted, or it is closed", () => {
    const open = { status: "open", kind: "estimate" }
    expect(amendBlockReason(open, [{}, {}])).toBeNull()
    expect(amendBlockReason(open, [{ submitted_at: new Date() }])).toMatch(/already sent a price/)
    expect(amendBlockReason(open, [{ accepted_at: new Date(), submitted_at: new Date() }])).toMatch(/accepted/)
    expect(amendBlockReason({ status: "closed", kind: "estimate" }, [])).toMatch(/closed/)
    expect(amendBlockReason({ status: "open", kind: "questions" }, [])).toMatch(/not an estimate/)
    // A removed maker's old price does not lock the request.
    expect(amendBlockReason(open, [{ submitted_at: new Date(), deleted_at: new Date() }])).toBeNull()
  })
})
