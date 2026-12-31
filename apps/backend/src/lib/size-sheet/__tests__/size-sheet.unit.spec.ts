import { PDFDocument } from "pdf-lib"

import { materialLine, printPhotoUrl } from "../gather-size-sheet"
import { renderSizeSheetPdf } from "../render-size-sheet"
import {
  buildSizeSheetModel,
  columnTitle,
  formatMeasure,
  photoUrls,
  sizeSheetFileName,
  sortSizes,
  splitNotes,
} from "../size-sheet-model"

// The real design this was built for: Denim Trousers — Centre Stitch.
const sizeSets = [
  { size_label: "34", measurements: { knee: 27.5, aasan: 14.5, thigh: 31, waist: 35.5, bottom: 20, length: 42 } },
  { size_label: "32", measurements: { knee: 26.5, aasan: 13.5, thigh: 29, waist: 33.5, bottom: 19, length: 41 } },
  { size_label: "31", measurements: { knee: 25.5, aasan: 12.5, thigh: 27, waist: 31.5, bottom: 18, length: 40 } },
]
const design = {
  id: "01FAKE9016",
  name: "Denim Trousers — Centre Stitch",
  description: "Handloom indigo-dyed denim trousers.",
  designer_notes: "Centre stitch in WHITE thread. Hide the interlocking. All measurements in inches. Size 34: length 42.",
  media_files: [
    { url: "https://automatic.jaalyantra.com/automatica/a.jpg", isThumbnail: false },
    { url: "https://automatic.jaalyantra.com/automatica/b.JPEG", isThumbnail: true },
    { url: "https://automatic.jaalyantra.com/automatica/clip.mp4" },
  ],
}

describe("size sheet — the model", () => {
  it("prints every size, smallest first, columns in the order a tailor reads", () => {
    const m = buildSizeSheetModel({ design, size_sets: sizeSets })
    expect(m.columns).toEqual(["Length", "Waist", "Aasan", "Thigh", "Knee", "Bottom"])
    expect(m.rows.map((r) => r.size)).toEqual(["31", "32", "34"])
    expect(m.rows[1].values).toEqual(["41", "33.5", "13.5", "29", "26.5", "19"])
    expect(m.rows.every((r) => r.quantity === null)).toBe(true)
    expect(m.unit_label).toBe("All measurements in inches")
    expect(m.reference).toBe("Design 01FAKE9016")
  })

  it("a run prints only its own sizes, with the pieces of each", () => {
    const m = buildSizeSheetModel({
      design,
      size_sets: sizeSets,
      planned_output: [{ size_label: "34", quantity: 1 }, { size_label: "32", quantity: 1 }],
    })
    expect(m.rows.map((r) => [r.size, r.quantity])).toEqual([["32", 1], ["34", 1]])
  })

  it("a size the run names but the design never measured is printed blank, not dropped", () => {
    const m = buildSizeSheetModel({ design, size_sets: sizeSets, planned_output: [{ size_label: "36", quantity: 2 }] })
    expect(m.rows).toEqual([{ size: "36", values: [], quantity: 2 }])
    expect(m.columns).toEqual([])
  })

  it("a missing measurement is blank, never 0", () => {
    expect(formatMeasure(null)).toBe("")
    expect(formatMeasure(undefined)).toBe("")
    expect(formatMeasure("")).toBe("")
    expect(formatMeasure(0)).toBe("0")
    expect(formatMeasure(33.456)).toBe("33.46")
    expect(formatMeasure("free")).toBe("free")
    const m = buildSizeSheetModel({
      design,
      size_sets: [{ size_label: "S", measurements: { waist: 30, hip: null } }, { size_label: "M", measurements: { waist: 32, hip: 40 } }],
    })
    expect(m.columns).toEqual(["Waist", "Hip"])
    expect(m.rows[0].values).toEqual(["30", ""])
  })

  it("falls back to the legacy custom_sizes when there are no size sets", () => {
    const m = buildSizeSheetModel({ design, size_sets: [], custom_sizes: { "32": { waist: 33.5 } } })
    expect(m.rows).toEqual([{ size: "32", values: ["33.5"], quantity: null }])
  })

  it("says so when the unit is not recorded", () => {
    const m = buildSizeSheetModel({ design: { name: "X" }, size_sets: sizeSets })
    expect(m.unit_label).toMatch(/not recorded/)
    expect(buildSizeSheetModel({ design: { name: "X", metadata: { measurement_unit: "cm" } } }).unit_label).toBe("All measurements in centimetres")
  })

  it("keeps letter sizes in the recorded order and titles odd columns", () => {
    expect(sortSizes(["M", "S", "L"])).toEqual(["M", "S", "L"])
    expect(sortSizes(["34", "31", "32"])).toEqual(["31", "32", "34"])
    expect(columnTitle("bottom_width")).toBe("Bottom width")
  })

  it("splits notes into instructions and keeps only printable photos, thumbnail first", () => {
    expect(splitNotes(design.designer_notes)).toEqual([
      "Centre stitch in WHITE thread.",
      "Hide the interlocking.",
      "All measurements in inches.",
      "Size 34: length 42.",
    ])
    expect(photoUrls(design)).toEqual([
      "https://automatic.jaalyantra.com/automatica/b.JPEG",
      "https://automatic.jaalyantra.com/automatica/a.jpg",
    ])
  })

  it("names the file safely", () => {
    expect(sizeSheetFileName("Denim Trousers — Centre Stitch")).toBe("size-sheet-Denim-Trousers-Centre-Stitch.pdf")
    expect(sizeSheetFileName('"; rm')).toBe("size-sheet-rm.pdf")
    expect(sizeSheetFileName("")).toBe("size-sheet-design.pdf")
  })
})

describe("size sheet — gathering", () => {
  it("words a material line", () => {
    expect(materialLine("Handloom Indigo Denim", 4.3, "Meter", "for this run")).toBe("4.3 m Handloom Indigo Denim (for this run)")
    expect(materialLine("Buttons", 0, "piece")).toBe("Buttons")
    expect(materialLine(null, null, null)).toBe("Material")
  })

  it("fetches photos only from our own media host, at print size", () => {
    expect(printPhotoUrl("https://automatic.jaalyantra.com/automatica/a.jpg")).toBe(
      "https://automatic.jaalyantra.com/cdn-cgi/image/width=900,quality=75,format=jpeg/automatica/a.jpg"
    )
    // Already a resized link: used as it is, never wrapped twice.
    expect(printPhotoUrl("https://automatic.jaalyantra.com/cdn-cgi/image/width=1/x.jpg")).toBe(
      "https://automatic.jaalyantra.com/cdn-cgi/image/width=1/x.jpg"
    )
    expect(printPhotoUrl("https://evil.example.com/a.jpg")).toBeNull()
    expect(printPhotoUrl("https://jaalyantra.com.evil.example/a.jpg")).toBeNull()
    expect(printPhotoUrl("http://automatic.jaalyantra.com/a.jpg")).toBeNull()
    expect(printPhotoUrl("http://169.254.169.254/latest")).toBeNull()
    expect(printPhotoUrl("not a url")).toBeNull()
  })
})

describe("size sheet — the PDF", () => {
  it("draws a readable PDF, with characters pdf-lib cannot encode", async () => {
    const bytes = await renderSizeSheetPdf(
      buildSizeSheetModel({
        design: { ...design, designer_notes: "₹780 a piece — “careful” ✂ हिंदी" },
        size_sets: sizeSets,
        colours: [{ name: "Indigo Dyed Handloom Denim, White Thread" }],
        materials: ["4.3 m Handloom Indigo Denim (for this run)"],
        planned_output: [{ size_label: "32", quantity: 1 }, { size_label: "34", quantity: 1 }],
        subtitle: "Meridian Tailors · 2 pieces",
      })
    )
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-")
    const doc = await PDFDocument.load(bytes)
    expect(doc.getPageCount()).toBe(1)
    expect(doc.getTitle()).toBe("Size sheet - Denim Trousers - Centre Stitch")
  })

  it("a design with no sizes, and a photo that is not an image, still make a sheet", async () => {
    const bytes = await renderSizeSheetPdf(buildSizeSheetModel({ design: { name: "Empty" } }), [
      { bytes: new Uint8Array([1, 2, 3]), type: "jpg" },
    ])
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1)
  })

  it("a design with many measurements and long notes runs on to more pages rather than off the edge", async () => {
    const wide: Record<string, number> = {}
    for (let i = 0; i < 20; i++) wide[`measure_${i}`] = i + 0.5
    const bytes = await renderSizeSheetPdf(
      buildSizeSheetModel({
        design: { name: "Wide", designer_notes: Array.from({ length: 12 }, (_, i) => `Instruction ${i} ${"word ".repeat(60)}.`).join("\n") },
        size_sets: ["S", "M", "L", "XL"].map((s) => ({ size_label: s, measurements: wide })),
      })
    )
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1)
  })
})
