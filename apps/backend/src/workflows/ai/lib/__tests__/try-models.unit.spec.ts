import { tryModels } from "../try-models"

describe("tryModels", () => {
  it("returns the first model that answers, skipping throws and nulls", async () => {
    const seen: string[] = []
    const out = await tryModels(
      ["a", "b", "c"],
      async (id) => {
        seen.push(id)
        if (id === "a") throw new Error("429 rate-limited")
        if (id === "b") return null
        return `answer from ${id}`
      },
      "t"
    )
    expect(out.value).toBe("answer from c")
    expect(out.modelId).toBe("c")
    expect(seen).toEqual(["a", "b", "c"])
    expect(out.failures).toEqual(["a: 429 rate-limited", "b: no usable answer"])
  })

  it("stops at the first success", async () => {
    const seen: string[] = []
    await tryModels(["a", "b"], async (id) => (seen.push(id), "ok"), "t")
    expect(seen).toEqual(["a"])
  })

  it("throws naming every failure when none answers", async () => {
    await expect(
      tryModels(["a", "b"], async () => { throw new Error("down") }, "seo")
    ).rejects.toThrow(/seo: no model gave a usable answer \(2 tried\) — a: down \| b: down/)
  })
})
