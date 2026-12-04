/**
 * India Post article barcodes are UPU S10 identifiers:
 *
 *   ET 21433001 6 IN
 *   ^^ ^^^^^^^^ ^ ^^
 *   |  serial   | country
 *   |           check digit
 *   service indicator (two letters)
 *
 * India Post assigns each customer a range written like
 * `ET21433001XIN … ET21434000XIN`, where the `X` stands for the check digit
 * the customer must compute. Their CEPT doc refers to an attached
 * "DoP_Barcode Logic.docx" that never travelled with the doc. The algorithm
 * below is the S10 standard, and it reproduces India Post's own sample label
 * barcode `EY000027272IN` (serial 00002727 → check digit 2).
 */

const WEIGHTS = [8, 6, 4, 2, 3, 5, 9, 7]

/** S10 check digit for an 8-digit serial. */
export function s10CheckDigit(serial: string | number): number {
  const digits = String(serial).padStart(8, "0")
  if (!/^\d{8}$/.test(digits)) {
    throw new Error(`S10 serial must be 8 digits, got "${serial}"`)
  }
  const sum = WEIGHTS.reduce((acc, w, i) => acc + w * Number(digits[i]), 0)
  const check = 11 - (sum % 11)
  if (check === 10) return 0
  if (check === 11) return 5
  return check
}

export function buildS10Barcode(
  prefix: string,
  serial: string | number,
  country = "IN"
): string {
  if (!/^[A-Z]{2}$/.test(prefix)) {
    throw new Error(`S10 prefix must be two capital letters, got "${prefix}"`)
  }
  const digits = String(serial).padStart(8, "0")
  return `${prefix}${digits}${s10CheckDigit(digits)}${country}`
}

const S10_RE = /^([A-Z]{2})(\d{8})(\d)([A-Z]{2})$/

export function isValidS10Barcode(barcode: string): boolean {
  const m = S10_RE.exec(barcode)
  if (!m) return false
  return s10CheckDigit(m[2]) === Number(m[3])
}

export type BarcodeRange = {
  prefix: string
  first: number
  last: number
  country: string
}

/**
 * Parse India Post's range notation, e.g.
 * `ET21433001XIN` + `ET21434000XIN` → { prefix: "ET", first: 21433001, last: 21434000 }.
 */
export function parseBarcodeRange(from: string, to: string): BarcodeRange {
  const re = /^([A-Z]{2})(\d{8})X([A-Z]{2})$/
  const a = re.exec(from.trim())
  const b = re.exec(to.trim())
  if (!a || !b) {
    throw new Error(
      `Barcode range must look like ET21433001XIN, got "${from}" / "${to}"`
    )
  }
  if (a[1] !== b[1] || a[3] !== b[3]) {
    throw new Error("Barcode range ends must share prefix and country")
  }
  const first = Number(a[2])
  const last = Number(b[2])
  if (last < first) throw new Error("Barcode range is reversed")
  return { prefix: a[1], first, last, country: a[3] }
}

/** The nth barcode (0-based) of a range. Throws when the range is used up. */
export function barcodeAt(range: BarcodeRange, offset: number): string {
  const serial = range.first + offset
  if (offset < 0 || serial > range.last) {
    throw new Error(
      `Barcode range ${range.prefix}${range.first}–${range.last} is exhausted (offset ${offset})`
    )
  }
  return buildS10Barcode(range.prefix, serial, range.country)
}

/** UAT range India Post published for every tester (doc, "For testing use the AWB series"). */
export const INDIA_POST_UAT_RANGE = parseBarcodeRange(
  "ET21433001XIN",
  "ET21434000XIN"
)
