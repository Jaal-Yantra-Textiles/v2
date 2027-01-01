import { buildProductionNoticeDetails, formatNoticeDate } from "../production-notice-details"

describe("production notice details (customer production emails)", () => {
  it("completed: order ref, item, size, produced quantity, both dates and next steps", () => {
    const d = buildProductionNoticeDetails("production_completed", {
      run: { quantity: 2, produced_quantity: 2, started_at: "2026-12-08T10:04:00Z", completed_at: "2026-12-19T09:00:00Z" },
      order: { display_id: 5024 },
      item: { product_title: "Trouser, beige twill cotton", variant_title: "Waist 32" },
      stages: [{ role: "embroidery", status: "completed" }, { role: "stitching", status: "completed" }],
    })
    expect(d.order_ref).toBe("#5024")
    expect(d.item_title).toBe("Trouser, beige twill cotton")
    expect(d.item_variant).toBe("Waist 32")
    expect(d.quantity_label).toBe("2 pieces")
    expect(d.stage_names).toEqual(["Embroidery", "Stitching"])
    expect(d.started_on).toBe("8 December 2026")
    expect(d.completed_on).toBe("19 December 2026")
    expect(d.next_steps?.[1]).toMatch(/photos and a link to approve/)
  })

  it("started: no finish date, one piece, single stage hides the stage list", () => {
    const d = buildProductionNoticeDetails("production_started", {
      run: { quantity: 1, started_at: "2026-12-08T10:04:00Z", completed_at: "2026-12-19T09:00:00Z" },
      stages: [{ role: "stitching", status: "in_progress" }],
    })
    expect(d.quantity_label).toBe("1 piece")
    expect(d.completed_on).toBeUndefined()
    expect(d.stage_names).toBeUndefined()
    expect(d.next_steps?.[0]).toMatch(/making your piece/)
  })

  it("leaves out what it does not know: no order, default variant, null quantity, cancelled stage", () => {
    const d = buildProductionNoticeDetails("production_completed", {
      run: { quantity: null, produced_quantity: null },
      order: null,
      item: { title: "Shirt", variant_title: "Default variant" },
      stages: [{ role: "dyeing", status: "cancelled" }, { role: "stitching", status: "completed" }],
    })
    expect(d.order_ref).toBeUndefined()
    expect(d.item_variant).toBeUndefined()
    expect(d.quantity_label).toBeUndefined()
    expect(d.stage_names).toBeUndefined()
    expect(d.completed_on).toBeUndefined()
  })

  it("an order numbered 0 still shows (0 is not null)", () => {
    expect(buildProductionNoticeDetails("production_started", { run: {}, order: { display_id: 0 } }).order_ref).toBe("#0")
  })

  it("Vikram's case: admin closed it in one step, so start = when the maker accepted, not started_at", () => {
    const d = buildProductionNoticeDetails("production_completed", {
      run: {
        accepted_at: "2026-12-14T04:30:09Z",
        started_at: "2026-12-19T06:51:15Z",
        completed_at: "2026-12-19T06:51:15Z",
      },
      parent: { accepted_at: null, started_at: null },
    })
    expect(d.started_on).toBe("14 December 2026")
    expect(d.completed_on).toBe("19 December 2026")
  })

  it("a start on the same day as the finish is left out", () => {
    const d = buildProductionNoticeDetails("production_completed", {
      run: { started_at: "2026-12-19T06:51:15Z", completed_at: "2026-12-19T06:51:15Z" },
    })
    expect(d.started_on).toBeUndefined()
  })

  it("dates are read in India time and junk is dropped", () => {
    expect(formatNoticeDate("2026-12-18T20:00:00Z")).toBe("19 December 2026")
    expect(formatNoticeDate("not a date")).toBeUndefined()
    expect(formatNoticeDate(null)).toBeUndefined()
  })
})
