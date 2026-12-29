import { cleanWorkMessage, hasPhoneNumber, MAX_WORK_MESSAGE, oneLine, stripHtml } from "../work-message-text"
import { deliverySummary, whatsappText } from "../work-messages"
import { PARTNER_RUN_TEMPLATES, TEMPLATE_NAMES } from "../../scripts/whatsapp-templates/partner-run-templates"
import { isTemplateUnavailable, templateLanguageFor, templateVariable } from "../../workflows/whatsapp/send-partner-text"

describe("work message text", () => {
  it("keeps ordinary words, line breaks and Hindi joiners", () => {
    expect(cleanWorkMessage("  Namaste,\r\n\n\n\nkal tak   bhej dijiye ")).toBe("Namaste,\n\nkal tak bhej dijiye")
    expect(cleanWorkMessage("क्\u200dया काम शुरू हुआ?")).toBe("क्\u200dया काम शुरू हुआ?")
    expect(cleanWorkMessage("Length 38 < 40 inch")).toBe("Length 38 < 40 inch")
  })

  it.each([
    ["<script>alert(1)</script>Ready?", "Ready?"],
    ["<scr<script>x</script>ipt>alert(1)</script>Ready?", null],
    ["Ready? <script>alert(1)", "Ready?"],
    ["<b>Ready</b> <img src=x onerror=alert(1)>?", "Ready ?"],
    ["Ready? <img src=x onerror=alert(1)", "Ready?"],
  ])("leaves no markup in %s", (input, expected) => {
    const out = cleanWorkMessage(input)
    expect(out).not.toMatch(/[<>]|<script|onerror/i)
    if (expected) expect(out).toBe(expected)
  })

  it("refuses nothing, only markup, and too long", () => {
    for (const bad of ["", "   ", null, undefined, "<b></b>", "<script>hi</script>", "\u200b\u202e", "..."]) {
      expect(() => cleanWorkMessage(bad)).toThrow("Write the message first")
    }
    expect(cleanWorkMessage("a".repeat(MAX_WORK_MESSAGE))).toHaveLength(MAX_WORK_MESSAGE)
    expect(() => cleanWorkMessage("a".repeat(MAX_WORK_MESSAGE + 1))).toThrow("under 500")
  })

  it.each([
    "call 9000000001",
    "call 90000 00001",
    "call +91 90000-00001",
    "call 900-000-0001",
    "call ९०००००००01",
    "call ９０００００００01",
    "call 90000\u200b00001",
  ])("refuses the phone number in: %s", (text) => {
    expect(() => cleanWorkMessage(text)).toThrow("Phone numbers")
  })

  it.each([
    "Send by 12-01-2027 or 2027-01-15",
    "Between 12/01/2027 and 15/01/2027",
    "Sizes 38 40 42 44 46",
    "3 in 38, 3 in 40, rate 1450 for 12 pieces",
    "Order 260114 has 1200 pieces",
  ])("does not take this for a phone number: %s", (text) => {
    expect(hasPhoneNumber(text)).toBe(false)
    expect(cleanWorkMessage(text)).toBe(text)
  })

  it.each(["see https://pay.example.com/x", "see www.example.com", "see example.shop", "SEE EXAMPLE.SHOP", "upi://pay?pa=x", "wa.me/1"])(
    "refuses the link in: %s",
    (text) => expect(() => cleanWorkMessage(text)).toThrow("Links")
  )
  it.each(["pay maker@okbank", "pay maker @ okbank"])("refuses the payment id in: %s", (text) =>
    expect(() => cleanWorkMessage(text)).toThrow("UPI")
  )
  it("does not take a price for a payment id, or a sentence for a link", () => {
    expect(cleanWorkMessage("6 pieces @ 450 each. in blue")).toBe("6 pieces @ 450 each. in blue")
    expect(cleanWorkMessage("Done.In blue please")).toBe("Done.In blue please")
  })

  it("puts a name on one safe line", () => {
    expect(oneLine("Matka\n<b>top</b>", "Job")).toBe("Matka top")
    expect(oneLine("<script>x</script>", "Job")).toBe("Job")
    expect(oneLine("x".repeat(90), "Job")).toHaveLength(60)
    expect(stripHtml("a <b")).not.toContain("<")
  })

  it("says which channels it went out on and never claims it was read", () => {
    const open = deliverySummary({ in_app: "sent", phone: "sent", whatsapp: "sent" })
    expect(open).toBe("Put in their JYT app. Sent to their phone. Sent on WhatsApp. We cannot tell whether they have read it.")
    const shut = deliverySummary({ in_app: "sent", phone: "no_phone", whatsapp: "window_closed" })
    expect(shut).toContain("No phone has the JYT app")
    expect(shut).toContain("Not sent on WhatsApp")
    const pending = deliverySummary({ in_app: "sent", phone: "sent", whatsapp: "template_not_ready" })
    expect(pending).toContain("Not sent on WhatsApp")
    expect(pending).not.toContain("Sent on WhatsApp")
    expect(open + shut + pending).not.toMatch(/delivered/i)
  })

  it.each(["english", "hinglish", "devanagari"])("tells a WhatsApp reader (%s) where to answer", (language) => {
    const text = whatsappText({ from: "Studio A", label: "Matka top", body: "Ready?", url: "https://p.test/x", language })
    for (const part of ["Studio A", "Matka top", "Ready?", "https://p.test/x", "JYT"]) expect(text).toContain(part)
  })

  it("folds a message for a template variable, which Meta refuses with line breaks or wide gaps", () => {
    expect(templateVariable("Use blue.\n\nNot\tred     please ")).toBe("Use blue. Not red please")
  })

  it("picks the template's language from what the maker chose, else from their number", () => {
    expect(["hi", "hi-IN", "hi_deva", "en", "en-AU"].map((c) => templateLanguageFor(c, "+61400000000"))).toEqual(["hi", "hi", "hi", "en", "en"])
    expect(templateLanguageFor(null, "+91 90000 00001")).toBe("hi")
    expect(templateLanguageFor(null, "61400000000")).toBe("en")
  })

  it("knows a template Meta will not send yet from any other refusal", () => {
    const refusal = (code: number) => new Error(`WhatsApp API error: 404 - {"error":{"message":"x","code":${code}}}`)
    expect([132001, 132015, 132016].every((c) => isTemplateUnavailable(refusal(c)))).toBe(true)
    expect([131026, 132000, 13200].some((c) => isTemplateUnavailable(refusal(c)))).toBe(false)
    expect(isTemplateUnavailable(new Error("fetch failed"))).toBe(false)
  })

  it("the template is word for word what Meta was sent, in both languages", () => {
    const spec = PARTNER_RUN_TEMPLATES.find((t) => t.name === TEMPLATE_NAMES.PARTNER_WORK_MESSAGE)!
    expect(spec.name).toBe("jyt_partner_work_message_v1")
    expect(spec.languages.map((l) => [l.language, l.body])).toEqual([
      ["en", "Hello {{1}}, {{2}} has sent you a message on JYT about {{3}}: {{4}} Please open the job in the JYT app to answer them."],
      ["hi", "Namaste {{1}}, {{2}} ne JYT par {{3}} ke baare mein message bheja hai: {{4}} Jawab dene ke liye JYT app mein kaam kholiye."],
    ])
    for (const l of spec.languages)
      expect(l.buttons).toEqual([expect.objectContaining({ type: "URL", text: "Open job", url: "https://partner.jaalyantra.com/{{1}}" })])
  })
})
