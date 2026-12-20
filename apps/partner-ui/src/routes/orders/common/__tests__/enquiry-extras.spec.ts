import { describe, expect, it } from "vitest"

import type { EnquiryQuote, EnquiryQuoteExtra } from "../../../../hooks/api/partner-enquiries"
import {
  buildAcceptExtras,
  extraLineTotal,
  quotePieces,
  ticksTotal,
} from "../enquiry-helpers"

const EXTRAS: EnquiryQuoteExtra[] = [
  { id: "qx_1", label: "Her own colour", amount: 500, per: "each", each_label: "colour", note: null },
  { id: "qx_2", label: "Fibre certificate", amount: 500, per: "order", each_label: null, note: null },
  { id: "qx_3", label: "GI tag", amount: 500, per: "piece", each_label: null, note: null },
]

const quote = { lines: [{ quantity: 6 }, { quantity: 4 }] } as unknown as Pick<EnquiryQuote, "lines">

describe("accept extras", () => {
  it("counts pieces across lines", () => {
    expect(quotePieces(quote)).toBe(10)
  })

  it("order once, piece × pieces, each × count", () => {
    expect(extraLineTotal(EXTRAS[1], undefined, 10)).toBe(500)
    expect(extraLineTotal(EXTRAS[2], undefined, 10)).toBe(5000)
    expect(extraLineTotal(EXTRAS[0], 3, 10)).toBe(1500)
    expect(extraLineTotal(EXTRAS[0], 0, 10)).toBe(500)
  })

  it("adds up only ticked extras", () => {
    expect(ticksTotal(EXTRAS, {}, 10)).toBe(0)
    expect(ticksTotal(EXTRAS, { qx_1: 2, qx_2: 1 }, 10)).toBe(1500)
  })

  it("builds the accept body: count only for each, unknown ids dropped", () => {
    expect(buildAcceptExtras(EXTRAS, { qx_1: 2, qx_3: 1, qx_9: 1 })).toEqual([
      { id: "qx_1", count: 2 },
      { id: "qx_3" },
    ])
    expect(buildAcceptExtras(EXTRAS, {})).toEqual([])
    expect(buildAcceptExtras(undefined, { qx_1: 1 })).toEqual([])
  })
})
