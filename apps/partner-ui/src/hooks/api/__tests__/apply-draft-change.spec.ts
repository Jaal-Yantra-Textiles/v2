import { beforeEach, describe, expect, it, vi } from "vitest"

const { fetch } = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock("../../../lib/client", () => ({ sdk: { client: { fetch } } }))

import { applyDraftChange } from "../partner-draft-orders"

const EDIT = "/partners/draft-orders/d1/edit"
const calls = () => fetch.mock.calls.map(([path, init]: any) => `${init.method} ${path.replace(EDIT, "")}`)

describe("applyDraftChange", () => {
  beforeEach(() => {
    fetch.mockReset().mockResolvedValue({})
  })

  it("opens an edit, makes the change and confirms it", async () => {
    await applyDraftChange("d1", { path: "/promotions", method: "DELETE", body: { promo_codes: ["A"] } })
    expect(calls()).toEqual(["DELETE ", "POST ", "DELETE /promotions", "POST /confirm"])
    expect(fetch.mock.calls[2][1].body).toEqual({ promo_codes: ["A"] })
  })

  it("a refused change throws, confirms nothing, and leaves no edit open", async () => {
    fetch.mockImplementation(async (path: string) => {
      if (path.endsWith("/items")) throw new Error("Variant not found")
    })
    await expect(applyDraftChange("d1", { path: "/items", body: {} })).rejects.toThrow("Variant not found")
    expect(calls()).toEqual(["DELETE ", "POST ", "POST /items", "DELETE "])
  })

  it("no open edit to throw away is not an error", async () => {
    fetch.mockRejectedValueOnce(new Error("none"))
    await applyDraftChange("d1", { path: "/items", body: {} })
    expect(calls()).toHaveLength(4)
  })
})
