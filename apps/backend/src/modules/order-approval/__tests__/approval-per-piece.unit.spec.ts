import { decideApproval } from "../lib/decide"
import {
  linesApprovedByFulfilment,
  photosFromDesign,
  pieceTitle,
  piecesApproval,
} from "../../../lib/order-approval/order-approval"

/**
 * Approval per piece (2026-12-20): Sreeni's trouser was finished while his
 * blazer, shirts and rajai were not started. Approving the trouser must not ask
 * for the ₹8,898.69 balance of the whole order.
 */
const now = new Date("2026-12-20T12:00:00Z")
const LINES = ["ordli_blazer", "ordli_shirts", "ordli_rajai", "ordli_trouser", "ordli_tweed"]

describe("piecesApproval — the balance waits for every piece", () => {
  it("one piece of five approved: not all", () => {
    expect(
      piecesApproval(LINES, [{ status: "approved", order_line_item_id: "ordli_trouser" }])
    ).toEqual({ approved: 1, total: 5, all: false })
  })

  it("every line approved: all", () => {
    expect(
      piecesApproval(
        LINES,
        LINES.map((id) => ({ status: "approved", order_line_item_id: id }))
      )
    ).toEqual({ approved: 5, total: 5, all: true })
  })

  it("pending, rejected and superseded requests do not count", () => {
    const rows = [
      { status: "approved", order_line_item_id: "ordli_trouser" },
      { status: "pending", order_line_item_id: "ordli_blazer" },
      { status: "rejected", order_line_item_id: "ordli_shirts" },
      { status: "superseded", order_line_item_id: "ordli_rajai" },
    ]
    expect(piecesApproval(LINES, rows).all).toBe(false)
    expect(piecesApproval(LINES, rows).approved).toBe(1)
  })

  it("an approval for a line no longer on the order does not count", () => {
    expect(
      piecesApproval(["ordli_a"], [{ status: "approved", order_line_item_id: "ordli_gone" }])
    ).toEqual({ approved: 0, total: 1, all: false })
  })

  it("an approved whole-order request covers every line", () => {
    expect(piecesApproval(LINES, [{ status: "approved", order_line_item_id: null }]).all).toBe(true)
  })

  it("an order with no lines is never 'all approved'", () => {
    expect(piecesApproval([], []).all).toBe(false)
  })
})

describe("decideApproval — a piece can't ask to cancel the rest", () => {
  const piece = { status: "pending", expires_at: "2027-01-03T12:00:00Z", order_line_item_id: "ordli_trouser" }

  it("refuses cancel_requested on a piece", () => {
    const out = decideApproval({ approval: piece, decision: "cancel_requested", reason: "", now })
    expect(out.ok).toBe(false)
    expect(out.ok === false && out.refusal).toBe("bad_decision")
  })

  it("still approves and rejects a piece", () => {
    expect(decideApproval({ approval: piece, decision: "approved", reason: "", now }).ok).toBe(true)
    expect(
      decideApproval({ approval: piece, decision: "rejected", reason: "too long", now }).ok
    ).toBe(true)
  })

  it("a whole-order request may still ask to cancel the rest", () => {
    const order = { status: "pending", expires_at: "2027-01-03T12:00:00Z" }
    expect(decideApproval({ approval: order, decision: "cancel_requested", reason: "", now }).ok).toBe(true)
  })
})

describe("photosFromDesign", () => {
  it("takes the design's images, de-duplicated, skipping non-images", () => {
    expect(
      photosFromDesign({
        media_files: [
          { url: "https://x/WhatsApp%20Image%202026-12-18.jpeg", isThumbnail: false },
          { url: "https://x/WhatsApp%20Image%202026-12-18.jpeg" },
          { url: "https://x/spec.pdf" },
          { url: "https://x/raw", mime_type: "image/png" },
          { nope: true },
        ],
      })
    ).toEqual([
      { url: "https://x/WhatsApp%20Image%202026-12-18.jpeg", filename: null },
      { url: "https://x/raw", filename: null },
    ])
  })

  it("no design or no media: none", () => {
    expect(photosFromDesign(null)).toEqual([])
    expect(photosFromDesign({ media_files: null })).toEqual([])
  })
})

describe("pieceTitle", () => {
  it("drops the customer's name before an en dash", () => {
    expect(pieceTitle("Sreeni Vasan – Trouser, beige twill cotton")).toBe("Trouser, beige twill cotton")
  })
  it("keeps a hyphenated name whole", () => {
    expect(pieceTitle("Jacket & Trouser - Design No 4")).toBe("Jacket & Trouser - Design No 4")
  })
  it("empty in, empty out", () => {
    expect(pieceTitle(null)).toBe("")
    expect(pieceTitle("  ")).toBe("")
  })
})

describe("linesApprovedByFulfilment — shipping a piece closes its approval", () => {
  const lines = [
    { id: "ordli_trouser", design_linked: true },
    { id: "ordli_blazer", design_linked: true },
  ]

  it("marks every shipped made-to-order line not yet approved", () => {
    expect(linesApprovedByFulfilment(lines, [])).toEqual(["ordli_trouser", "ordli_blazer"])
  })

  it("leaves a line the customer already approved", () => {
    expect(
      linesApprovedByFulfilment(lines, [{ status: "approved", order_line_item_id: "ordli_trouser" }])
    ).toEqual(["ordli_blazer"])
  })

  it("a pending or rejected answer does not count as approved", () => {
    expect(
      linesApprovedByFulfilment(lines, [
        { status: "pending", order_line_item_id: "ordli_trouser" },
        { status: "rejected", order_line_item_id: "ordli_blazer" },
      ])
    ).toEqual(["ordli_trouser", "ordli_blazer"])
  })

  it("a plain retail line on an order with no approval chain is skipped", () => {
    expect(linesApprovedByFulfilment([{ id: "ordli_scarf", design_linked: false }], [])).toEqual([])
  })

  it("a retail line on an order that HAS a chain is included", () => {
    expect(
      linesApprovedByFulfilment(
        [{ id: "ordli_scarf", design_linked: false }],
        [{ status: "pending", order_line_item_id: "ordli_other" }]
      )
    ).toEqual(["ordli_scarf"])
  })

  it("nothing when the whole order is already approved", () => {
    expect(linesApprovedByFulfilment(lines, [{ status: "approved", order_line_item_id: null }])).toEqual([])
  })
})
