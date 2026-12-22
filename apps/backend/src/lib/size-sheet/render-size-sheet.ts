import { PDFDocument, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib"

import { A4, BAND, INK, MARGIN, MUTED, RULE, sanitize as sanitizeAscii } from "../invoices/render-inventory-order-invoice"
import type { SizeSheetModel } from "./size-sheet-model"

/**
 * Draw a size sheet as an A4 PDF (pdf-lib, server-side, like the invoices).
 * Decides only where things sit: every word and number comes from the model.
 */

export type SizeSheetPhoto = { bytes: Uint8Array; type: "jpg" | "png" }

const WIDTH = A4[0] - MARGIN * 2

/** The middle dot we join facts with is outside WinAnsi's safe set here: keep the break as a bar. */
const sanitize = (text: string): string => sanitizeAscii(String(text ?? "").replace(/\s*[·•]\s*/g, " | "))

/** PURE — greedy word wrap to a width, measured in the font. */
export const wrapText = (text: string, font: PDFFont, size: number, maxWidth: number): string[] => {
  const words = sanitize(text).split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ""
  for (const word of words) {
    const next = line ? `${line} ${word}` : word
    if (line && font.widthOfTextAtSize(next, size) > maxWidth) {
      lines.push(line)
      line = word
    } else {
      line = next
    }
  }
  if (line) lines.push(line)
  return lines
}

export async function renderSizeSheetPdf(model: SizeSheetModel, photos: SizeSheetPhoto[] = []): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.setTitle(sanitize(`Size sheet - ${model.title}`))
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)

  let page: PDFPage = pdf.addPage(A4)
  let y = A4[1] - MARGIN
  const need = (height: number) => {
    if (y - height < MARGIN) {
      page = pdf.addPage(A4)
      y = A4[1] - MARGIN
    }
  }
  const text = (s: string, x: number, size: number, font = regular, color = INK) =>
    page.drawText(sanitize(s), { x, y, size, font, color })
  const heading = (s: string) => {
    need(34)
    y -= 22
    text(s, MARGIN, 11, bold)
    y -= 5
    page.drawLine({ start: { x: MARGIN, y }, end: { x: MARGIN + WIDTH, y }, thickness: 0.6, color: RULE })
    y -= 4
  }
  const paragraph = (s: string, bullet = false) => {
    const indent = bullet ? 10 : 0
    for (const [i, line] of wrapText(s, regular, 10, WIDTH - indent).entries()) {
      need(14)
      y -= 13
      if (bullet && i === 0) text("-", MARGIN, 10)
      text(line, MARGIN + indent, 10)
    }
  }

  // Title
  y -= 18
  for (const line of wrapText(model.title, bold, 18, WIDTH)) {
    text(line, MARGIN, 18, bold)
    y -= 21
  }
  y += 8
  if (model.subtitle) {
    for (const line of wrapText(model.subtitle, regular, 9.5, WIDTH)) {
      text(line, MARGIN, 9.5, regular, MUTED)
      y -= 12
    }
  }

  // Measurements
  heading(`Measurements - ${model.unit_label}`)
  if (!model.rows.length) {
    paragraph("No sizes are recorded on this design.")
  } else {
    const showQty = model.rows.some((r) => r.quantity !== null)
    // A wide design (many measurements) is split into bands of columns so no
    // cell is squeezed below a readable width.
    const fixed = showQty ? 2 : 1
    const perBand = Math.max(1, 9 - fixed)
    const bands: number[][] = []
    for (let i = 0; i < Math.max(1, model.columns.length); i += perBand) {
      bands.push(model.columns.slice(i, i + perBand).map((_, j) => i + j))
    }
    for (const band of bands) {
      const cols = fixed + band.length
      const colW = WIDTH / Math.max(cols, 4)
      const rowH = 22
      const drawRow = (cells: string[], header: boolean) => {
        need(rowH + 2)
        y -= rowH
        if (header) page.drawRectangle({ x: MARGIN, y, width: colW * cols, height: rowH, color: BAND })
        cells.forEach((cell, i) => {
          page.drawRectangle({ x: MARGIN + colW * i, y, width: colW, height: rowH, borderColor: RULE, borderWidth: 0.6 })
          const font = header || i === 0 ? bold : regular
          let size = header ? 8.5 : 11
          let clean = sanitize(cell)
          while (size > 6 && font.widthOfTextAtSize(clean, size) > colW - 6) size -= 0.5
          page.drawText(clean, {
            x: MARGIN + colW * i + (colW - font.widthOfTextAtSize(clean, size)) / 2,
            y: y + (rowH - size) / 2 + 1,
            size,
            font,
            color: INK,
          })
        })
      }
      y -= 6
      drawRow(["Size", ...(showQty ? ["Pieces"] : []), ...band.map((i) => model.columns[i])], true)
      for (const row of model.rows) {
        drawRow(
          [row.size, ...(showQty ? [row.quantity === null ? "" : String(row.quantity)] : []), ...band.map((i) => row.values[i] || "")],
          false
        )
      }
    }
  }

  if (model.colours.length) {
    heading("Colour")
    for (const c of model.colours) paragraph(c, true)
  }
  if (model.materials.length) {
    heading("Cloth and materials")
    for (const m of model.materials) paragraph(m, true)
  }
  if (model.notes.length) {
    heading("Making notes")
    for (const n of model.notes) paragraph(n, true)
  }

  // Photos: one row, equal height, kept in proportion.
  const images: PDFImage[] = []
  for (const p of photos) {
    try {
      images.push(p.type === "png" ? await pdf.embedPng(p.bytes) : await pdf.embedJpg(p.bytes))
    } catch {
      // A photo that cannot be read is left out; the sheet is still the sheet.
    }
  }
  if (images.length) {
    heading("Reference photos")
    const gap = 8
    const ratios = images.map((img) => img.width / img.height)
    const height = Math.min(230, (WIDTH - gap * (images.length - 1)) / ratios.reduce((a, b) => a + b, 0))
    need(height + 10)
    y -= height + 6
    let x = MARGIN
    images.forEach((img, i) => {
      const w = height * ratios[i]
      page.drawImage(img, { x, y, width: w, height })
      x += w + gap
    })
  }

  if (model.reference) {
    need(20)
    y -= 18
    text(model.reference, MARGIN, 7.5, regular, MUTED)
  }
  return pdf.save()
}
