import { z } from "zod"

import { parseStepInput } from "../parse-step-input"

describe("parseStepInput (Mastra step-input validation, ported for #2781)", () => {
  const schema = z.object({
    title: z.string().max(5),
    hints: z.array(z.string()).optional().default([]),
  })

  it("returns the PARSED value — defaults applied, unknown keys stripped", () => {
    const out = parseStepInput(schema, { title: "kurta", extra: 1 }, "s")
    expect(out).toEqual({ title: "kurta", hints: [] })
  })

  it("throws with one line per issue when the input does not match", () => {
    expect(() => parseStepInput(schema, { title: "too long a title" }, "seo.validate")).toThrow(
      /Step input validation failed \(seo\.validate\)[\s\S]*- title: /
    )
  })

  it("falls back to the raw value when the parsed object is empty (Mastra did too)", () => {
    const anyObject = z.object({})
    const raw = { kept: true }
    expect(parseStepInput(anyObject, raw, "s")).toBe(raw)
  })
})
