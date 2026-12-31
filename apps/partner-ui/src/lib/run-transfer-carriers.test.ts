import { describe, expect, it } from "vitest"

import {
  runTransferCarriers,
  runTransferNeedsWeight,
  runTransferParcelReady,
} from "./run-transfer-carriers"

describe("run transfer carriers", () => {
  it("offers DTDC first, then Delhivery and Shiprocket, under plain names", () => {
    expect(runTransferCarriers(false)).toEqual([
      { value: "dtdc", label: "DTDC" },
      { value: "delhivery", label: "Delhivery" },
      { value: "shiprocket", label: "Shiprocket" },
    ])
  })

  it("adds India Post only where JYT can book it", () => {
    expect(runTransferCarriers(true).at(-1)).toEqual({ value: "india_post", label: "India Post" })
    expect(runTransferCarriers(false).map((c) => c.value)).not.toContain("india_post")
  })

  it("needs a weight for DTDC only", () => {
    expect(runTransferNeedsWeight("dtdc")).toBe(true)
    expect(runTransferParcelReady("dtdc", undefined)).toBe(false)
    expect(runTransferParcelReady("dtdc", 0)).toBe(false)
    expect(runTransferParcelReady("dtdc", 750)).toBe(true)
    expect(runTransferParcelReady("delhivery", undefined)).toBe(true)
    expect(runTransferParcelReady("shiprocket", undefined)).toBe(true)
    expect(runTransferParcelReady(undefined, undefined)).toBe(true)
  })
})
