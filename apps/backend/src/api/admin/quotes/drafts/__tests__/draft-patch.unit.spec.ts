const retrievePartnerQuote = jest.fn()
const listPartnerQuotes = jest.fn().mockResolvedValue([])
const listPartnerQuoteLines = jest.fn().mockResolvedValue([])
// The one save: the quote's columns, and all its lines or null for "leave them".
const saveQuoteWithLines = jest.fn().mockResolvedValue("pq_1")
const deleteQuoteWithLines = jest.fn().mockResolvedValue(undefined)

jest.mock("../../../../../modules/partner-quote", () => ({
  PARTNER_QUOTE_MODULE: "partner_quote",
}))

import { DELETE, PATCH } from "../[id]/route"

const makeReq = (body: any, id = "pq_1") =>
  ({
    params: { id },
    validatedBody: body,
    scope: {
      // The route resolves the graph too, to fill in the product a variant
      // belongs to when the caller did not name one (#1806).
      resolve: (key: string) =>
        key === "query"
          ? { graph: jest.fn().mockResolvedValue({ data: [] }) }
          : key === "locking"
          ? { execute: (_key: string, job: () => unknown) => job() }
          : ({
              retrievePartnerQuote,
              listPartnerQuotes,
              listPartnerQuoteLines,
              saveQuoteWithLines,
              deleteQuoteWithLines,
            } as any),
    },
  }) as any

const makeRes = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() }) as any

/**
 * A section saves its OWN answers (#1446).
 *
 * The draft-order rail this mirrors saves each section independently against a
 * persisted row. The failure mode that matters is a section clobbering another
 * section's work on its way past.
 */
describe("PATCH /admin/quotes/drafts/:id", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    retrievePartnerQuote.mockResolvedValue({ id: "pq_1", status: "draft" })
    listPartnerQuotes.mockResolvedValue([])
    listPartnerQuoteLines.mockResolvedValue([])
  })

  it("writes only the keys the section actually sent", async () => {
    await PATCH(makeReq({ recipient_company: "Cici Label" }), makeRes())

    const patch = saveQuoteWithLines.mock.calls[0][0]
    expect(patch.recipient_company).toBe("Cici Label")
    // Everything the section stayed silent about must be ABSENT, not undefined:
    // spreading a partial body would blank each omitted column.
    expect("destination_city" in patch).toBe(false)
    expect("deposit_pct" in patch).toBe(false)
  })

  /**
   * 🔑 `0` is a real deposit and `null` is a real clearing. Both must survive a
   * membership test — a truthiness check would drop the first and a `||` would
   * turn it into the 30% platform default.
   */
  it("carries a zero deposit and an explicit null through", async () => {
    await PATCH(makeReq({ deposit_pct: 0, destination_city: null }), makeRes())

    const patch = saveQuoteWithLines.mock.calls[0][0]
    expect(patch.deposit_pct).toBe(0)
    expect(patch.destination_city).toBeNull()
  })

  /**
   * 🔴 The regression this exists to stop: the buyer section saving a company
   * name and silently emptying the basket.
   */
  it("does NOT touch the basket when the section sent no lines", async () => {
    listPartnerQuoteLines.mockResolvedValue([{ id: "l1" }])

    await PATCH(makeReq({ recipient_company: "Cici Label" }), makeRes())

    expect(saveQuoteWithLines).toHaveBeenCalledWith({ id: "pq_1", recipient_company: "Cici Label" }, null)
  })

  it("replaces the whole basket when the items section sends one", async () => {
    listPartnerQuoteLines.mockResolvedValue([{ id: "old" }])

    await PATCH(
      makeReq({ lines: [{ variant_id: "var_1", quantity: 500 }] }),
      makeRes()
    )

    expect(saveQuoteWithLines.mock.calls[0][1]).toEqual([
      expect.objectContaining({ variant_id: "var_1", quantity: 500, position: 0 }),
    ])
  })

  /**
   * An explicitly empty basket IS a clear — distinct from silence above.
   */
  it("empties the basket when the items section sends an empty array", async () => {
    listPartnerQuoteLines.mockResolvedValue([{ id: "old" }])

    await PATCH(makeReq({ lines: [] }), makeRes())

    expect(saveQuoteWithLines.mock.calls[0][1]).toEqual([])
  })

  /**
   * 🔴 A URL naming a MINTED quote must not rewrite a frozen price. Checked on
   * the row we just read, not assumed from the caller's choice of route.
   */
  it("refuses a quote that is not a draft", async () => {
    retrievePartnerQuote.mockResolvedValue({ id: "pq_1", status: "active" })

    await expect(
      PATCH(makeReq({ recipient_company: "HIJACKED" }), makeRes())
    ).rejects.toThrow(/not a draft/)

    expect(saveQuoteWithLines).not.toHaveBeenCalled()
  })

  // That the lines go before the quote is `deleteQuoteWithLines`, on a real database in quote-from-brief.
  it("discards the draft with its basket", async () => {
    await DELETE(makeReq({}), makeRes())
    expect(deleteQuoteWithLines).toHaveBeenCalledWith("pq_1")
  })

  it("refuses to change or discard a draft that was already sent", async () => {
    listPartnerQuotes.mockResolvedValue([{ id: "pq_2" }])
    await expect(PATCH(makeReq({ recipient_company: "x" }), makeRes())).rejects.toThrow(/already sent/)
    await expect(DELETE(makeReq({}), makeRes())).rejects.toThrow(/already sent/)
    expect(saveQuoteWithLines).not.toHaveBeenCalled()
    expect(deleteQuoteWithLines).not.toHaveBeenCalled()
  })
})
