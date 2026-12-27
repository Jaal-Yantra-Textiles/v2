jest.mock("ai", () => ({ ...jest.requireActual("ai"), generateObject: jest.fn() }))
jest.mock("../whatsapp-model", () => ({
  resolveWhatsAppModel: jest.fn(async () => ({ model: {}, providerType: "openai", source: "env" })),
}))
jest.mock("../../../mastra/services/ai-platforms", () => ({
  buildGenerateArgs: (_cfg: any, system: string, prompt: string) => ({ system, prompt }),
}))

import { generateObject } from "ai"
import { extractPartnerIntent } from "../whatsapp-intent"

const gen = generateObject as jest.Mock

describe("the planner reads drop-ship messages in the same single call", () => {
  beforeEach(() => gen.mockReset())

  it("shows the model the maker's open shipments and returns its ds_ reading", async () => {
    gen.mockResolvedValue({
      object: {
        language: "hinglish",
        action: "ds_book_label",
        run_id: null,
        quantity: null,
        rejected_quantity: null,
        notes: null,
        order_ref: "1043",
        weight_grams: 1200,
      },
    })
    const out = await extractPartnerIntent({}, {
      text: "1043 pack ho gaya 1.2 kg courier bhej do",
      partnerName: "Rahim",
      openRuns: [],
      openShipments: [{ order_ref: "1043", items: "2 × Quilt", status: "accepted", has_label: false }],
      recentMessages: [],
    })
    expect(gen).toHaveBeenCalledTimes(1)
    const args = gen.mock.calls[0][0]
    expect(args.prompt).toContain(`open_shipments: [{"order_ref":"1043","items":"2 × Quilt","status":"accepted","has_label":false}]`)
    expect(args.system).toMatch(/ds_book_label/)
    // The schema accepts the new actions (a parse failure would have thrown inside generateObject).
    expect(args.schema.safeParse(out).success).toBe(true)
    expect(out).toEqual(expect.objectContaining({ action: "ds_book_label", order_ref: "1043", weight_grams: 1200 }))
  })

  it("a model failure still returns null (the handler falls back), never throws", async () => {
    gen.mockRejectedValue(new Error("down"))
    await expect(
      extractPartnerIntent({}, { text: "1043 ready", partnerName: "R", openRuns: [], recentMessages: [] })
    ).resolves.toBeNull()
  })
})
