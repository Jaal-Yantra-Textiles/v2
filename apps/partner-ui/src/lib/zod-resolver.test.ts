import { zodResolver as aliasedZodResolver } from "@hookform/resolvers/zod"
import { z } from "@medusajs/framework/zod"
import { describe, expect, it } from "vitest"

// The real 3.x adapter, by file — the bare id is aliased to ours.
// @ts-expect-error untyped deep path
import { zodResolver as upstreamZodResolver } from "../../node_modules/@hookform/resolvers/zod/dist/zod.mjs"
import { zodResolver } from "./zod-resolver"

const options = { fields: {}, shouldUseNativeValidation: false } as any

const schema = z
  .object({
    email: z.string().min(1, "Enter the buyer's email."),
    qty: z.number().positive(),
  })
  .superRefine((value, ctx) => {
    if (value.qty > 10) {
      ctx.addIssue({ code: "custom", message: "Too many.", path: ["qty"] })
    }
  })

describe("zodResolver (zod 4 compat)", () => {
  it("the bare @hookform/resolvers/zod id resolves to ours (vite alias)", () => {
    expect(aliasedZodResolver).toBe(zodResolver)
  })

  it("reports every issue type when criteriaMode is all", async () => {
    const result = await zodResolver(schema as any)(
      { email: "", qty: 11 },
      undefined,
      { ...options, criteriaMode: "all" }
    )
    expect((result.errors as any).qty.types.custom).toBe("Too many.")
  })

  it("the upstream 3.x adapter throws on a zod 4 failure — the dead-button bug", async () => {
    await expect(
      upstreamZodResolver(schema as any)({ email: "", qty: 1 }, undefined, options)
    ).rejects.toBeTruthy()
  })

  it("returns field errors instead of throwing", async () => {
    const result = await zodResolver(schema as any)(
      { email: "", qty: 1 },
      undefined,
      options
    )
    expect(result.values).toEqual({})
    expect((result.errors as any).email.message).toBe("Enter the buyer's email.")
  })

  it("keeps a superRefine issue on its path", async () => {
    const result = await zodResolver(schema as any)(
      { email: "a@b.co", qty: 11 },
      undefined,
      options
    )
    expect((result.errors as any).qty.message).toBe("Too many.")
  })

  it("passes valid values through", async () => {
    const result = await zodResolver(schema as any)(
      { email: "a@b.co", qty: 2 },
      undefined,
      options
    )
    expect(result.errors).toEqual({})
    expect(result.values).toEqual({ email: "a@b.co", qty: 2 })
  })
})
