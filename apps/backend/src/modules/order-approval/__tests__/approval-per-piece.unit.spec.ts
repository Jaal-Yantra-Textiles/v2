import { decideApproval } from "../lib/decide"
import { approvalUnusableReason } from "../lib/decide"
import {
  linesApprovedByFulfilment,
  linesNeedingApproval,
  unfinishedLines,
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

describe("linesApprovedByFulfilment — only a line shipped in full", () => {
  it("1 of 3 shirts shipped does not approve the line", () => {
    expect(
      linesApprovedByFulfilment(
        [{ id: "ordli_shirts", design_linked: true, quantity: 3, shipped_quantity: 1 }],
        []
      )
    ).toEqual([])
  })
  it("the last parcel of a split shipment approves it", () => {
    expect(
      linesApprovedByFulfilment(
        [{ id: "ordli_shirts", design_linked: true, quantity: 3, shipped_quantity: 3 }],
        []
      )
    ).toEqual(["ordli_shirts"])
  })
  it("a removed line (quantity 0) is never approved by shipping", () => {
    expect(
      linesApprovedByFulfilment(
        [{ id: "ordli_gone", design_linked: true, quantity: 0, shipped_quantity: 0 }],
        []
      )
    ).toEqual([])
  })
})

describe("linesNeedingApproval — only made-to-order lines still on the order", () => {
  const lines = [
    { id: "ordli_trouser", quantity: 1, metadata: { design_id: "d1" } },
    { id: "ordli_scarf", quantity: 1, metadata: null },
    { id: "ordli_removed", quantity: 0, metadata: { design_id: "d2" } },
    { id: "ordli_run_only", quantity: 1, metadata: null },
    { id: "ordli_asked", quantity: 2, metadata: null },
  ]
  it("keeps design, run and asked lines; drops ready-made and removed", () => {
    expect(
      linesNeedingApproval(
        lines,
        [{ order_line_item_id: "ordli_run_only", status: "completed" }],
        [{ order_line_item_id: "ordli_asked" }]
      ).sort()
    ).toEqual(["ordli_asked", "ordli_run_only", "ordli_trouser"])
  })
})

describe("unfinishedLines — a line is finished when a run completed and none is open", () => {
  it("1 of 3 shirt runs done: unfinished", () => {
    expect(
      unfinishedLines(
        ["ordli_shirts"],
        [
          { order_line_item_id: "ordli_shirts", status: "completed" },
          { order_line_item_id: "ordli_shirts", status: "in_progress" },
          { order_line_item_id: "ordli_shirts", status: "sent_to_partner" },
        ]
      )
    ).toEqual([{ id: "ordli_shirts", open: 2, completed: 1 }])
  })
  it("no run at all: unfinished", () => {
    expect(unfinishedLines(["ordli_blazer"], [])).toEqual([{ id: "ordli_blazer", open: 0, completed: 0 }])
  })
  it("cancelled runs are ignored", () => {
    expect(
      unfinishedLines(
        ["ordli_trouser"],
        [
          { order_line_item_id: "ordli_trouser", status: "completed" },
          { order_line_item_id: "ordli_trouser", status: "cancelled" },
        ]
      )
    ).toEqual([])
  })
})

describe("a link closed by a shipment says so", () => {
  it("superseded by fulfilment: 'already been sent'", () => {
    const r = approvalUnusableReason(
      { status: "superseded", metadata: { superseded_by: "fulfillment" } },
      new Date()
    )
    expect(r?.message).toContain("already been sent")
  })
  it("superseded by a newer request: the old wording", () => {
    const r = approvalUnusableReason({ status: "superseded", metadata: null }, new Date())
    expect(r?.message).toContain("newer approval request")
  })
})
