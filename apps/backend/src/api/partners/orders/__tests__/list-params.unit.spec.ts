import {
  buildPartnerOrderListParams,
  parseDateFilter,
  parseOrderParam,
} from "../list-params"

describe("parseOrderParam (#486 partner orders sort)", () => {
  it("defaults to newest-first when unset/blank", () => {
    expect(parseOrderParam(undefined)).toEqual({ created_at: "DESC" })
    expect(parseOrderParam("")).toEqual({ created_at: "DESC" })
    expect(parseOrderParam("   ")).toEqual({ created_at: "DESC" })
  })

  it("maps a leading '-' to DESC and a bare field to ASC", () => {
    expect(parseOrderParam("-created_at")).toEqual({ created_at: "DESC" })
    expect(parseOrderParam("display_id")).toEqual({ display_id: "ASC" })
    expect(parseOrderParam("-updated_at")).toEqual({ updated_at: "DESC" })
  })

  it("ignores non-string input and falls back to the default", () => {
    expect(parseOrderParam(42 as any)).toEqual({ created_at: "DESC" })
    expect(parseOrderParam({} as any)).toEqual({ created_at: "DESC" })
  })
})

describe("buildPartnerOrderListParams (#486 partner orders filters)", () => {
  it("forwards universal filters for every kind (the dropped-filter bug)", () => {
    const created = { $gte: "2026-01-01", $lte: "2026-02-01" }
    const { baseFilters } = buildPartnerOrderListParams(
      { status: "completed", q: "acme", created_at: created, updated_at: created },
      "retail"
    )
    expect(baseFilters).toEqual({
      status: "completed",
      q: "acme",
      created_at: created,
      updated_at: created,
    })
  })

  it("forwards region/sales_channel ONLY for retail", () => {
    const q = { region_id: ["reg_1"], sales_channel_id: ["sc_1"], q: "x" }
    expect(buildPartnerOrderListParams(q, "retail").baseFilters).toEqual({
      q: "x",
      region_id: ["reg_1"],
      sales_channel_id: ["sc_1"],
    })
    // Work-order kinds live in the internal channel + carry no region, so these
    // must be dropped or they'd filter every work-order out (empty table).
    // (They also hide cancelled work by default — see the block below.)
    const hidden = { $ne: "canceled" }
    expect(buildPartnerOrderListParams(q, "design").baseFilters).toEqual({ q: "x", status: hidden })
    expect(buildPartnerOrderListParams(q, "inventory").baseFilters).toEqual({ q: "x", status: hidden })
    expect(buildPartnerOrderListParams(q, "all").baseFilters).toEqual({ q: "x" })
  })

  describe("cancelled work orders are hidden unless asked for (2026-10-18)", () => {
    it.each(["design", "inventory"] as const)("%s: excludes canceled by default", (kind) => {
      expect(buildPartnerOrderListParams({}, kind).baseFilters.status).toEqual({ $ne: "canceled" })
    })

    it("an explicit status filter wins, so asking for canceled shows canceled", () => {
      expect(buildPartnerOrderListParams({ status: "canceled" }, "design").baseFilters.status).toBe(
        "canceled"
      )
    })

    it("include_cancelled=true brings them back", () => {
      expect(
        buildPartnerOrderListParams({ include_cancelled: "true" }, "design").baseFilters
      ).not.toHaveProperty("status")
    })

    it("leaves retail and all untouched: a customer's cancelled order is the store's record", () => {
      expect(buildPartnerOrderListParams({}, "retail").baseFilters).not.toHaveProperty("status")
      expect(buildPartnerOrderListParams({}, "all").baseFilters).not.toHaveProperty("status")
    })
  })

  it("omits absent / blank filters rather than sending empty values", () => {
    const { baseFilters } = buildPartnerOrderListParams(
      { status: "", q: "   ", created_at: undefined },
      "retail"
    )
    expect(baseFilters).toEqual({})
  })

  it("derives skip/take from offset/limit with sane defaults", () => {
    expect(buildPartnerOrderListParams({}, "retail")).toMatchObject({
      skip: 0,
      take: 20,
    })
    expect(
      buildPartnerOrderListParams({ offset: "40", limit: "50" }, "retail")
    ).toMatchObject({ skip: 40, take: 50 })
  })

  it("always returns a sort (default newest-first), honoring the UI's order param", () => {
    expect(buildPartnerOrderListParams({}, "design").order).toEqual({
      created_at: "DESC",
    })
    expect(
      buildPartnerOrderListParams({ order: "display_id" }, "retail").order
    ).toEqual({ display_id: "ASC" })
  })
})

describe("a date filter sent as text, the way an assistant sends it", () => {
  const day = (v: unknown) => buildPartnerOrderListParams({ created_at: v }, "retail").baseFilters.created_at

  it("reads JSON operators", () => {
    expect(day('{"$gte":"2026-12-28","$lt":"2027-01-04"}')).toEqual({ $gte: "2026-12-28", $lt: "2027-01-04" })
  })
  it("reads one day as that whole day, not as one instant", () => {
    expect(day("2026-12-31")).toEqual({ $gte: "2026-12-31T00:00:00.000Z", $lt: "2027-01-01T00:00:00.000Z" })
  })
  it("leaves the portal's own operators alone", () => {
    expect(day({ $gte: "2026-12-28T00:00:00.000Z" })).toEqual({ $gte: "2026-12-28T00:00:00.000Z" })
  })
  it.each(["this week", "$gte:2026-12-28", '{"$gte":"soon"}', '{"$ne":"2026-12-28"}', "{}", "[]", "null", "2026-13-45"])(
    "refuses %s with an example, instead of failing in the database",
    (v) => expect(() => day(v)).toThrow(/as JSON/)
  )
  it("applies to updated_at too", () => {
    expect(() => parseDateFilter("updated_at", "soon")).toThrow(/^updated_at must be/)
  })
})
