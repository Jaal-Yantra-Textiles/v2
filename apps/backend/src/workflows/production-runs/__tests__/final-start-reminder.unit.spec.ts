import { PARTNER_RUN_TEMPLATES, TEMPLATE_NAMES } from "../../../scripts/whatsapp-templates/partner-run-templates"
import { composeFinalStartReminder, designList, isWaitingToStart } from "../lib/final-start-reminder"

describe("final start reminder (#1232)", () => {
  it("the exact words, per language", () => {
    const facts = { greet_name: "Rajesh", designs: ["Kurta"], reference: "order #5017" }
    expect(composeFinalStartReminder({ ...facts, language: "hinglish" })).toBe(
      "Namaste Rajesh ji, aapne Kurta (order #5017) ka kaam accept kiya tha. Kripya isko shuru kar lijiye, taaki accept kiye kaam ka record sahi rahe."
    )
    expect(composeFinalStartReminder({ ...facts, language: "devanagari" })).toBe(
      "नमस्ते Rajesh जी, आपने Kurta (order #5017) का काम स्वीकार किया था। कृपया इसे शुरू कर लीजिए, ताकि स्वीकार किए गए काम का रिकॉर्ड सही रहे।"
    )
    expect(composeFinalStartReminder({ ...facts, language: "english" })).toBe(
      "Hello Rajesh, you accepted the work on Kurta (order #5017). Please start it, so our record of accepted work stays correct."
    )
  })

  it("the template says the same as the free text", () => {
    const find = (name: string) => PARTNER_RUN_TEMPLATES.find((t) => t.name === name)!
    const spec = find(TEMPLATE_NAMES.RUN_FINAL_START_REMINDER)
    const photo = find(TEMPLATE_NAMES.RUN_FINAL_START_REMINDER_PHOTO)
    expect(photo.languages.map((l) => [l.body, l.header?.format])).toEqual(spec.languages.map((l) => [l.body, "IMAGE"]))
    for (const [code, language] of [["en", "english"], ["hi", "hinglish"]] as const) {
      const body = spec.languages.find((l) => l.language === code)!.body
      expect(body.replace("{{1}}", "Asha").replace("{{2}}", "Kurta (order #5017)")).toBe(
        composeFinalStartReminder({ greet_name: "Asha", designs: ["Kurta"], reference: "order #5017", language })
      )
    }
  })

  it("names a bundle's designs, up to five", () => {
    expect(designList(["A", "B"], "hinglish")).toBe("A aur B")
    expect(designList(["A", "B", "C"], "english")).toBe("A, B and C")
    expect(designList(["A", "B", "C", "D", "E", "F", "G"], "hinglish")).toBe("A, B, C, D, E aur 2 aur design")
    expect(designList([], "english")).toBe("Design")
    expect(designList(["A\nB"], "english")).toBe("A B")
  })

  it("only a run this partner accepted and has not started", () => {
    const run = { partner_id: "p", status: "in_progress", accepted_at: "2026-12-01", started_at: null }
    expect(isWaitingToStart(run, "p")).toBe(true)
    expect(isWaitingToStart({ ...run, started_at: "2026-12-02" }, "p")).toBe(false)
    expect(isWaitingToStart({ ...run, status: "cancelled" }, "p")).toBe(false)
    expect(isWaitingToStart(run, "other")).toBe(false)
    expect(isWaitingToStart(null, "p")).toBe(false)
  })
})
