import bwipjs from "bwip-js"
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from "pdf-lib"

/**
 * Our own shipping label (Jaal Yantra Textiles style), printed ALONGSIDE the
 * courier's label, never instead of it.
 *
 * The parcel is still tracked by the COURIER: the big barcode is the courier's
 * AWB, in the symbology the courier's hand scanner reads. Only the look and the
 * name on the label are ours.
 *
 * Per-courier barcode map (CARRIER_BARCODES):
 * - India's domestic couriers (DTDC, Delhivery, Blue Dart, India Post, and the
 *   couriers Shiprocket books) scan a Code 128 of the AWB. Blue Dart also wants
 *   its destination area code big on the label, so we print it when the
 *   booking returned one.
 * - International express (DHL, FedEx, UPS, AusPost…) is NOT supported: their
 *   labels carry customs data, routing codes and 2D codes (MaxiCode / PDF417 /
 *   DataMatrix) a hub needs. Those keep the courier's label only.
 */

export type BarcodeSpec = {
  /** Name printed on the label. */
  display: string
  /** bwip-js symbology id for the AWB barcode. */
  bcid: "code128"
}

export const CARRIER_BARCODES: Record<string, BarcodeSpec> = {
  dtdc: { display: "DTDC", bcid: "code128" },
  delhivery: { display: "Delhivery", bcid: "code128" },
  bluedart: { display: "Blue Dart", bcid: "code128" },
  "india-post": { display: "India Post", bcid: "code128" },
  indiapost: { display: "India Post", bcid: "code128" },
  india_post: { display: "India Post", bcid: "code128" },
  "india post": { display: "India Post", bcid: "code128" },
  // Aggregator: the AWB belongs to whichever courier Shiprocket picked, named
  // in provider_refs.courier_name. All of its domestic couriers scan Code 128.
  shiprocket: { display: "Shiprocket", bcid: "code128" },
}

export const BRAND_NAME = "Jaal Yantra Textiles"

/** The barcode spec for a carrier, or null when we must not print our own. */
export function barcodeSpecFor(carrier: string | null | undefined): BarcodeSpec | null {
  const key = String(carrier || "").trim().toLowerCase()
  return CARRIER_BARCODES[key] ?? null
}

export type LabelAddress = {
  name?: string | null
  phone?: string | null
  address_1?: string | null
  address_2?: string | null
  city?: string | null
  state?: string | null
  pincode?: string | null
  country?: string | null
}

export type BrandedLabelInput = {
  carrier: string
  awb: string
  /** Real courier behind an aggregator booking (Shiprocket → "Xpressbees"). */
  courier_name?: string | null
  /** Hub/area code to print large (Blue Dart destination area). */
  routing_code?: string | null
  /** Shown as "Order #5024". */
  order_ref: string
  to: LabelAddress
  from?: LabelAddress | null
  weight_grams?: number | null
  dimensions_cm?: { length: number; width: number; height: number } | null
  payment_mode?: "prepaid" | "cod"
  cod_amount?: number | null
  currency?: string | null
  items?: Array<{ name: string; quantity: number }>
  tracking_url?: string | null
  shipped_on?: Date
  brand_name?: string
}

/**
 * pdf-lib's standard fonts only encode WinAnsi: a ₹ or a Devanagari name THROWS
 * and would fail the label. Swap the rupee, drop what the font cannot draw.
 */
export function labelSafe(text: unknown): string {
  return String(text ?? "")
    .replace(/₹/g, "Rs.")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

/** Phone on a parcel is public: show the last 4 digits only. The courier has the full number. */
export function maskPhone(phone: unknown): string {
  const digits = String(phone ?? "").replace(/\D/g, "")
  if (digits.length < 4) return ""
  return `XXXXXX${digits.slice(-4)}`
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.split(" ")
  const lines: string[] = []
  let line = ""
  for (const w of words) {
    const next = line ? `${line} ${w}` : w
    if (font.widthOfTextAtSize(next, size) <= maxWidth) {
      line = next
    } else {
      if (line) lines.push(line)
      line = w
    }
  }
  if (line) lines.push(line)
  return lines
}

async function code128Png(text: string, opts: { height: number; includetext: boolean }) {
  return bwipjs.toBuffer({
    bcid: "code128",
    text,
    scale: 3,
    height: opts.height,
    includetext: opts.includetext,
    textxalign: "center",
    textsize: 11,
  })
}

/**
 * Render the 4×6 inch label (288×432 pt) as PDF bytes. Throws for a carrier we
 * do not map — the caller decides whether that is an error or a skip.
 */
export async function renderBrandedLabelPdf(input: BrandedLabelInput): Promise<Uint8Array> {
  const spec = barcodeSpecFor(input.carrier)
  if (!spec) {
    throw new Error(`No barcode mapping for carrier "${input.carrier}" — print the courier's own label`)
  }
  const awb = String(input.awb || "").trim()
  if (!awb) {
    throw new Error("Cannot print a label without an AWB")
  }

  const W = 288
  const H = 432
  const M = 12
  const pdf = await PDFDocument.create()
  pdf.setTitle(`${labelSafe(spec.display)} ${awb}`)
  pdf.setCreator(BRAND_NAME)
  const page: PDFPage = pdf.addPage([W, H])
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const black = rgb(0, 0, 0)
  const grey = rgb(0.35, 0.35, 0.35)

  const hr = (y: number) =>
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.8, color: black })
  const text = (t: string, x: number, y: number, size: number, f: PDFFont = regular, color = black) =>
    page.drawText(labelSafe(t), { x, y, size, font: f, color })

  // ── Header: our name left, courier right ───────────────────────────────
  page.drawRectangle({ x: 0, y: H - 34, width: W, height: 34, color: black })
  page.drawText(labelSafe(input.brand_name || BRAND_NAME).toUpperCase(), {
    x: M, y: H - 22, size: 11, font: bold, color: rgb(1, 1, 1),
  })
  const courier = labelSafe(
    input.carrier.toLowerCase() === "shiprocket" && input.courier_name ? input.courier_name : spec.display
  )
  const cw = bold.widthOfTextAtSize(courier, 12)
  page.drawText(courier, { x: W - M - cw, y: H - 23, size: 12, font: bold, color: rgb(1, 1, 1) })

  // ── Service line ──────────────────────────────────────────────────────
  let y = H - 50
  const cod = input.payment_mode === "cod"
  text(
    cod
      ? `COD  ${labelSafe(input.currency || "INR").toUpperCase()} ${Number(input.cod_amount || 0).toFixed(2)}`
      : "PREPAID",
    M, y, 12, bold
  )
  const meta = [
    input.weight_grams ? `${(Number(input.weight_grams) / 1000).toFixed(2)} kg` : null,
    input.dimensions_cm
      ? `${input.dimensions_cm.length}x${input.dimensions_cm.width}x${input.dimensions_cm.height} cm`
      : null,
    (input.shipped_on || new Date()).toISOString().slice(0, 10),
  ].filter(Boolean).join("  |  ")
  const mw = regular.widthOfTextAtSize(meta, 8)
  text(meta, W - M - mw, y + 2, 8, regular, grey)
  y -= 8
  hr(y)

  // ── AWB barcode (the courier's scanner reads this) ─────────────────────
  const awbImg = await pdf.embedPng(await code128Png(awb, { height: 16, includetext: true }))
  const routing = labelSafe(input.routing_code || "")
  const barMaxW = routing ? W - 2 * M - 70 : W - 2 * M
  const awbDim = awbImg.scaleToFit(barMaxW, 78)
  y -= 6 + awbDim.height
  page.drawImage(awbImg, { x: M + (barMaxW - awbDim.width) / 2, y, width: awbDim.width, height: awbDim.height })
  if (routing) {
    const rs = 22
    const rw = bold.widthOfTextAtSize(routing, rs)
    text(routing, W - M - Math.min(rw, 66), y + awbDim.height / 2 - rs / 3, rs, bold)
  }
  y -= 6
  hr(y)

  // ── Ship to ───────────────────────────────────────────────────────────
  y -= 13
  text("SHIP TO", M, y, 8, bold, grey)
  y -= 14
  // A name in a script the font can't draw comes out empty: say so rather
  // than print a nameless parcel (the courier's own label carries it).
  text(labelSafe(input.to.name) || "(name on the courier's label)", M, y, 12, bold)
  const toLines = [
    [input.to.address_1, input.to.address_2].filter(Boolean).join(", "),
    [input.to.city, input.to.state, input.to.country].filter(Boolean).join(", "),
  ]
  for (const raw of toLines) {
    for (const l of wrap(labelSafe(raw), regular, 10, W - 2 * M).slice(0, 3)) {
      y -= 12
      text(l, M, y, 10)
    }
  }
  y -= 20
  text(`PIN ${input.to.pincode || ""}`, M, y, 18, bold)
  const phone = maskPhone(input.to.phone)
  if (phone) {
    const pw = regular.widthOfTextAtSize(`Ph ${phone}`, 9)
    text(`Ph ${phone}`, W - M - pw, y + 4, 9)
  }
  y -= 8
  hr(y)

  // ── Order ref + contents ──────────────────────────────────────────────
  y -= 13
  text(`Order ${input.order_ref}`, M, y, 10, bold)
  const items = (input.items || []).filter((i) => i?.name)
  const shown = items.slice(0, 3)
  for (const it of shown) {
    y -= 11
    const line = `${it.quantity} x ${labelSafe(it.name)}`
    text(wrap(line, regular, 8, W - 2 * M)[0] || "", M, y, 8)
  }
  if (items.length > shown.length) {
    y -= 11
    text(`+ ${items.length - shown.length} more`, M, y, 8, regular, grey)
  }
  y -= 8
  hr(y)

  // ── From / return address ─────────────────────────────────────────────
  if (input.from) {
    y -= 12
    text("FROM / RETURN TO", M, y, 7, bold, grey)
    const fromLine = [
      input.from.name,
      input.from.address_1,
      input.from.city,
      input.from.state,
      input.from.pincode,
    ].filter(Boolean).join(", ")
    for (const l of wrap(labelSafe(fromLine), regular, 8, W - 2 * M).slice(0, 3)) {
      y -= 10
      text(l, M, y, 8)
    }
  }

  // ── Footer ────────────────────────────────────────────────────────────
  if (input.tracking_url) {
    const t = wrap(`Track: ${labelSafe(input.tracking_url)}`, regular, 7, W - 2 * M)[0] || ""
    text(t, M, M + 10, 7, regular, grey)
  }
  text(`${labelSafe(spec.display)} tracks this parcel by its AWB ${awb}.`, M, M, 7, regular, grey)

  return pdf.save()
}

/**
 * Build our label's input from what was actually sent to the courier (the
 * shipment input) and what came back (AWB, refs). Same parcel, same address.
 */
export function brandedLabelInputFromShipment(args: {
  carrier: string
  orderRef: string
  shipment: {
    to: LabelAddress
    from?: LabelAddress | null
    weight_grams?: number
    dimensions_cm?: { length: number; width: number; height: number }
    payment_mode?: "prepaid" | "cod"
    cod_amount?: number
    currency?: string
    items?: Array<{ name: string; quantity: number }>
  }
  result: { awb: string; tracking_url?: string | null; provider_refs?: Record<string, any> | null }
}): BrandedLabelInput {
  const refs = args.result.provider_refs || {}
  return {
    carrier: args.carrier,
    awb: String(args.result.awb),
    courier_name: refs.courier_name ?? null,
    routing_code: refs.destination_area ?? refs.routing_code ?? refs.sort_code ?? null,
    order_ref: args.orderRef,
    to: args.shipment.to,
    from: args.shipment.from ?? null,
    weight_grams: args.shipment.weight_grams ?? null,
    dimensions_cm: args.shipment.dimensions_cm ?? null,
    payment_mode: args.shipment.payment_mode ?? "prepaid",
    cod_amount: args.shipment.cod_amount ?? null,
    currency: args.shipment.currency ?? null,
    items: (args.shipment.items || []).map((i) => ({ name: i.name, quantity: i.quantity })),
    tracking_url: args.result.tracking_url ?? null,
  }
}
