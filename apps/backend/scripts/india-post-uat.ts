/**
 * India Post CEPT UAT run → timestamped evidence to send back to India Post.
 *
 * CEPT answers whitelisted IPs only (ours: the Oracle box). This opens ONE ssh
 * tunnel through the box and sends every call over it with the real TLS name,
 * so India Post sees the box's IP.
 *
 * Usage (from apps/backend):
 *   INDIA_POST_UAT_USERNAME=… INDIA_POST_UAT_PASSWORD=… \
 *     npx tsx scripts/india-post-uat.ts [--out <dir>] [--ssh ubuntu@130.61.141.163]
 *
 * Writes <out>/uat-evidence.json, <out>/uat-report.html and label PDFs.
 * Bookings are REAL UAT writes and use barcodes from India Post's shared UAT
 * range; used barcodes are recorded in <out>/../used-barcodes.json so a
 * re-run never repeats one.
 */
import { spawn } from "node:child_process"
import fs from "node:fs"
import https from "node:https"
import net from "node:net"
import os from "node:os"
import path from "node:path"

import {
  INDIA_POST_UAT_RANGE,
  barcodeAt,
} from "../src/modules/shipping-providers/india-post/barcode"
import {
  ArticleInput,
  FetchLike,
  INDIA_POST_UAT_BASE_URL,
  IndiaPostCallRecord,
  IndiaPostClient,
  bookableOffices,
  istLabelDateTime,
  normalizeTracking,
  volumetricWeightGrams,
} from "../src/modules/shipping-providers/india-post/client"
import { isValidS10Barcode } from "../src/modules/shipping-providers/india-post/barcode"
import {
  DutyQuoteInput,
  InternationalBookingInput,
  validateInternationalBooking,
} from "../src/modules/shipping-providers/india-post/international"

const arg = (name: string, dflt: string) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > -1 ? process.argv[i + 1] : dflt
}

const CEPT_HOST = "test.cept.gov.in"
const SSH_TARGET = arg("ssh", "ubuntu@130.61.141.163")
const BOX_IP = SSH_TARGET.split("@").pop()!
const LOCAL_PORT = 18443
const RUN_AT = new Date()
const STAMP = RUN_AT.toISOString().replace(/[:.]/g, "-").slice(0, 19)
const ROOT = arg("out", path.join(os.homedir(), "Documents", "IndiaPost-UAT"))
const OUT = path.join(ROOT, STAMP)

// India Post's published UAT booking identities (doc: "For testing of Booking API").
const CUSTOMER_ID = "3000064781"
const CONTRACT_ID = "41585456"

// ── Tunnel + fetch over it ───────────────────────────────────────────────────

async function openTunnel(): Promise<() => void> {
  const ssh = spawn(
    "ssh",
    [
      "-N",
      "-o", "BatchMode=yes",
      "-o", "ExitOnForwardFailure=yes",
      "-o", "ConnectTimeout=15",
      "-L", `${LOCAL_PORT}:${CEPT_HOST}:443`,
      SSH_TARGET,
    ],
    { stdio: ["ignore", "ignore", "pipe"] }
  )
  let stderr = ""
  ssh.stderr.on("data", (d) => (stderr += d))
  const deadline = Date.now() + 20_000
  while (Date.now() < deadline) {
    if (ssh.exitCode !== null) throw new Error(`ssh tunnel exited: ${stderr}`)
    const up = await new Promise<boolean>((resolve) => {
      const s = net.connect(LOCAL_PORT, "127.0.0.1")
      s.once("connect", () => (s.destroy(), resolve(true)))
      s.once("error", () => resolve(false))
    })
    if (up) return () => ssh.kill()
    await new Promise((r) => setTimeout(r, 300))
  }
  ssh.kill()
  throw new Error("ssh tunnel did not come up in 20 s")
}

/** fetch() that goes to 127.0.0.1:LOCAL_PORT but speaks TLS as test.cept.gov.in. */
const tunnelFetch: FetchLike = async (url, init = {}) => {
  const u = new URL(url)
  let body: Buffer | undefined
  const headers: Record<string, string> = { ...(init.headers ?? {}), Host: CEPT_HOST }
  if (init.body instanceof FormData) {
    const encoded = new Response(init.body)
    headers["Content-Type"] = encoded.headers.get("content-type")!
    body = Buffer.from(await encoded.arrayBuffer())
  } else if (typeof init.body === "string") {
    body = Buffer.from(init.body)
  }
  if (body) headers["Content-Length"] = String(body.length)

  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: "127.0.0.1",
        port: LOCAL_PORT,
        servername: CEPT_HOST,
        method: init.method ?? "GET",
        path: u.pathname + u.search,
        headers,
        timeout: 60_000,
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on("data", (c) => chunks.push(c))
        res.on("end", () => {
          const buf = Buffer.concat(chunks)
          resolve({
            ok: (res.statusCode ?? 0) >= 200 && (res.statusCode ?? 0) < 300,
            status: res.statusCode ?? 0,
            headers: {
              get: (n: string) => {
                const v = res.headers[n.toLowerCase()]
                return Array.isArray(v) ? v.join(", ") : v ?? null
              },
            },
            text: async () => buf.toString("utf8"),
            arrayBuffer: async () =>
              buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) as ArrayBuffer,
          })
        })
      }
    )
    req.on("timeout", () => req.destroy(new Error("timed out after 60 s")))
    req.on("error", reject)
    if (body) req.write(body)
    req.end()
  })
}

// ── Barcodes from the shared UAT range ───────────────────────────────────────

const USED_FILE = path.join(ROOT, "used-barcodes.json")
function nextBarcode(): string {
  const used: string[] = fs.existsSync(USED_FILE)
    ? JSON.parse(fs.readFileSync(USED_FILE, "utf8"))
    : []
  const size = INDIA_POST_UAT_RANGE.last - INDIA_POST_UAT_RANGE.first + 1
  // Other testers share this range: start at a random point, skip ours.
  for (let tries = 0; tries < size; tries++) {
    const code = barcodeAt(INDIA_POST_UAT_RANGE, Math.floor(Math.random() * size))
    if (!used.includes(code)) {
      used.push(code)
      fs.writeFileSync(USED_FILE, JSON.stringify(used, null, 2))
      return code
    }
  }
  throw new Error("UAT barcode range used up")
}

// ── Test cases ───────────────────────────────────────────────────────────────

type CaseResult = {
  id: string
  title: string
  checklist: string
  expected: string
  status: "PASS" | "FAIL" | "INFO"
  observed: string
  calls: IndiaPostCallRecord[]
  artifacts?: string[]
}

const results: CaseResult[] = []
let currentCalls: IndiaPostCallRecord[] = []

async function testCase(
  id: string,
  title: string,
  checklist: string,
  expected: string,
  fn: () => Promise<{ pass: boolean | "info"; observed: string; artifacts?: string[] }>
) {
  currentCalls = []
  process.stdout.write(`${id} ${title} … `)
  let r: CaseResult
  try {
    const out = await fn()
    r = {
      id,
      title,
      checklist,
      expected,
      status: out.pass === "info" ? "INFO" : out.pass ? "PASS" : "FAIL",
      observed: out.observed,
      calls: currentCalls,
      artifacts: out.artifacts,
    }
  } catch (e: any) {
    r = {
      id,
      title,
      checklist,
      expected,
      status: "FAIL",
      observed: `${e?.name ?? "Error"}: ${e?.message ?? e}`,
      calls: currentCalls,
    }
  }
  results.push(r)
  console.log(r.status, "-", r.observed)
}

const JYT_SENDER = {
  name: "Jaal Yantra Textiles",
  company: "Jaal Yantra Textiles Pvt Ltd",
  line1: "Dharamshala Main Road",
  city: "DHARAMSHALA",
  state: "HIMACHAL PRADESH",
  pincode: "176215",
  mobile: "9234567890",
}
const DELHI_RECEIVER = {
  name: "UAT Receiver Delhi",
  line1: "NEW DELHI GPO",
  line2: "NEW DELHI GPO",
  city: "CENTRAL DELHI",
  state: "DELHI",
  pincode: "110001",
  mobile: "9234567890",
}

function article(over: Partial<ArticleInput> & Pick<ArticleInput, "article_type" | "office_id">): ArticleInput {
  return {
    bulk_customer_id: CUSTOMER_ID,
    contract_id: CONTRACT_ID,
    barcode: nextBarcode(),
    mode: "DROPOFF",
    weight_grams: 750,
    length_cm: 30,
    breadth_cm: 20,
    height_cm: 10,
    sender: JYT_SENDER,
    receiver: DELHI_RECEIVER,
    reference: `JYT-UAT-${STAMP}`,
    ...over,
  }
}

async function main() {
  const username = process.env.INDIA_POST_UAT_USERNAME
  const password = process.env.INDIA_POST_UAT_PASSWORD
  if (!username || !password) {
    throw new Error("Set INDIA_POST_UAT_USERNAME and INDIA_POST_UAT_PASSWORD")
  }
  fs.mkdirSync(OUT, { recursive: true })
  const closeTunnel = await openTunnel()

  const client = new IndiaPostClient({
    username,
    password,
    baseUrl: INDIA_POST_UAT_BASE_URL,
    fetchImpl: tunnelFetch,
    onCall: (rec) => currentCalls.push(rec),
  })

  const booked: string[] = []
  let dharamshalaOffice = ""
  let delhiOffice = ""
  let labelSource: ArticleInput | null = null
  let labelTariff = 0

  try {
    await testCase("TC-01", "Access token generation", "Token generation working",
      "HTTP 200, success:true, access_token with expires_in 900 s",
      async () => {
        const t = await client.login()
        return { pass: t.length > 100, observed: `Bearer token issued (${t.length} chars); reused by every later call until 60 s before expiry` }
      })

    await testCase("TC-02", "Pincode search: sender pincode 176215 (Dharamshala)", "Token generation working (protected API)",
      "Offices listed; at least one with delivery_office_flag true and type ≠ BPO",
      async () => {
        const offices = await client.pincodeSearch("176215")
        const ok = bookableOffices(offices)
        dharamshalaOffice = ok[0]?.office_id ?? ""
        return { pass: ok.length > 0, observed: `${offices.length} offices; bookable: ${ok.map((o) => `${o.office_name} (${o.office_id}, ${o.office_type_code})`).join(", ") || "none"}` }
      })

    await testCase("TC-03", "Pincode search: receiver pincode 110001 (New Delhi)", "—",
      "Offices listed with a bookable delivery office",
      async () => {
        const offices = await client.pincodeSearch("110001")
        const ok = bookableOffices(offices)
        delhiOffice = ok[0]?.office_id ?? ""
        return { pass: ok.length > 0, observed: `${offices.length} offices; bookable: ${ok.slice(0, 3).map((o) => `${o.office_name} (${o.office_id})`).join(", ")}` }
      })

    await testCase("TC-04", "Pincode search: invalid pincode 12345 (negative)", "—",
      "Rejected before the call (6-digit rule)",
      async () => {
        try {
          await client.pincodeSearch("12345")
          return { pass: false, observed: "accepted a 5-digit pincode" }
        } catch (e: any) {
          return { pass: true, observed: `rejected: ${e.message}` }
        }
      })

    const tariffCases: Array<[string, string, Parameters<IndiaPostClient["tariff"]>[0], string]> = [
      ["TC-05", "Speed Post document, 200 g, 176215 → 110001",
        { product: "SP", weight_grams: 200, source_pincode: "176215", destination_pincode: "110001", length_cm: 30, width_cm: 20, height_cm: 1 }, "SP_INLAND_DOC"],
      ["TC-06", "Speed Post parcel, 750 g, 30×20×10 cm, insured ₹1000, POD",
        { product: "SP", weight_grams: 750, source_pincode: "176215", destination_pincode: "110001", length_cm: 30, width_cm: 20, height_cm: 10, insurance_value: 1000, proof_of_delivery: true }, "SP_INLAND_PARCEL"],
      ["TC-07", "Business Parcel, 2 kg, 30×20×10 cm",
        { product: "BP", weight_grams: 2000, source_pincode: "176215", destination_pincode: "110001", length_cm: 30, width_cm: 20, height_cm: 10 }, "BUSINESS_PARCEL"],
      ["TC-08", "24 Hr Speed Post document, 100 g, 110001 → 400001 (doc route)",
        { product: "24_SPEEDPOST_DOC", weight_grams: 100, source_pincode: "110001", destination_pincode: "400001", source_office_id: "15360005", destination_office_id: "24350001", insurance_value: 1000 }, "24_SPEEDPOST_DOC"],
      ["TC-09", "48 Hr Speed Post document, 350 g, 110001 → 400001 (doc route)",
        { product: "48_SPEEDPOST_DOC", weight_grams: 350, source_pincode: "110001", destination_pincode: "400001", source_office_id: "15360005", destination_office_id: "24350001", insurance_value: 1000 }, "48_SPEEDPOST_DOC"],
      ["TC-10", "24 Hr Parcel Special with COD ₹1000, 1 kg, 600001 → 560001 (doc route)",
        { product: "24_SPP_PARSPL", weight_grams: 1000, length_cm: 14, width_cm: 14, height_cm: 28, source_pincode: "600001", destination_pincode: "560001", source_office_id: "29350001", destination_office_id: "21840011", insurance_value: 1000, cod_value: 1000 }, "24_SPP_PARSPL"],
    ]
    for (const [id, title, input, product] of tariffCases) {
      await testCase(id, `Tariff: ${title}`, "Tariff calculation validated",
        `success:true, product_code ${product}, final_amount > 0`,
        async () => {
          const t = await client.tariff(input)
          return {
            pass: t.product_code === product && t.final_amount > 0,
            observed: `${t.product_code}: chargeable ${t.chargeable_weight_grams ?? "?"} g, base ₹${t.base_tariff} + tax ₹${t.total_tax} = ₹${t.final_amount}`,
          }
        })
    }

    await testCase("TC-11", "Tariff: 24 Hr document 176215 → 110001 (our route, office ids from TC-02/03)", "Tariff calculation validated",
      "Either a price, or a clear 'not available' reason (negative: 24 Hr is a metro network)",
      async () => {
        try {
          const t = await client.tariff({ product: "24_SPEEDPOST_DOC", weight_grams: 100, source_pincode: "176215", destination_pincode: "110001", source_office_id: dharamshalaOffice, destination_office_id: delhiOffice })
          return { pass: true, observed: `served: ₹${t.final_amount}` }
        } catch (e: any) {
          return { pass: /not available/i.test(e.message), observed: `refused with reason: ${e.message}` }
        }
      })

    await testCase("TC-12", "Booking (JSON): two drop-off articles, Speed Post parcel + Business Parcel", "Booking API tested with sample payload",
      "Both articles in valid_articles with a calculated_tariff",
      async () => {
        const a1 = article({ article_type: "SP_INLAND_PARCEL", office_id: dharamshalaOffice, insurance: undefined })
        const a2 = article({ article_type: "BUSINESS_PARCEL", office_id: dharamshalaOffice, weight_grams: 2000 })
        labelSource = a1
        const r = await client.bookArticles(CUSTOMER_ID, [a1, a2])
        r.outcomes.filter((o) => o.ok).forEach((o) => booked.push(o.barcode))
        // The label prints the amount India Post charged for THIS article.
        labelTariff = r.outcomes.find((o) => o.barcode === a1.barcode)?.tariff ?? 0
        return {
          pass: r.all_booked && r.outcomes.length === 2,
          observed: `batch ${r.batch_id}: ${r.outcomes.map((o) => `${o.barcode} ${o.ok ? `booked ₹${o.tariff}` : `rejected (${o.errors.join("; ")})`}`).join(" | ")}`,
        }
      })

    await testCase("TC-13", "Booking (JSON): pickup request, Speed Post document 200 g", "Booking API tested with sample payload",
      "Article accepted with pickup fields (date tomorrow, slot 10:00-13:00)",
      async () => {
        const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
        const a = article({
          article_type: "SP_INLAND_DOC",
          mode: "PICKUP",
          office_id: dharamshalaOffice,
          weight_grams: 200,
          length_cm: 30,
          breadth_cm: 20,
          height_cm: 1,
          pickup: { ...JYT_SENDER, schedule_date: tomorrow, schedule_slot: "10:00-13:00" },
        })
        const r = await client.bookArticles(CUSTOMER_ID, [a])
        r.outcomes.filter((o) => o.ok).forEach((o) => booked.push(o.barcode))
        return { pass: r.all_booked, observed: r.outcomes.map((o) => `${o.barcode} ${o.ok ? `booked ₹${o.tariff}` : `rejected (${o.errors.join("; ")})`}`).join(" | ") }
      })

    await testCase("TC-14", "Booking (JSON): 24 Hr Parcel Special with COD ₹1000 and OTP (doc route 600001 → 560001)", "Booking API tested with sample payload",
      "Article accepted; OTP forced TRUE for 24_SPP_PARSPL",
      async () => {
        const a = article({
          article_type: "24_SPP_PARSPL",
          office_id: "29350001",
          weight_grams: 1000,
          length_cm: 14,
          breadth_cm: 14,
          height_cm: 28,
          cod_value: 1000,
          sender: { ...JYT_SENDER, line1: "CHENNAI GPO", city: "CHENNAI", state: "TAMIL NADU", pincode: "600001" },
          receiver: { ...DELHI_RECEIVER, line1: "BENGALURU GPO", line2: "", city: "BENGALURU", state: "KARNATAKA", pincode: "560001" },
        })
        const r = await client.bookArticles(CUSTOMER_ID, [a])
        r.outcomes.filter((o) => o.ok).forEach((o) => booked.push(o.barcode))
        return { pass: r.all_booked, observed: r.outcomes.map((o) => `${o.barcode} ${o.ok ? `booked ₹${o.tariff}` : `rejected (${o.errors.join("; ")})`}`).join(" | ") }
      })

    await testCase("TC-15", "Booking (JSON): invalid receiver pincode 11000 (negative)", "Booking API tested with sample payload",
      "Article returned in error_articles with a pincode message; nothing booked",
      async () => {
        const a = article({ article_type: "SP_INLAND_PARCEL", office_id: dharamshalaOffice, receiver: { ...DELHI_RECEIVER, pincode: "11000" } })
        const r = await client.bookArticles(CUSTOMER_ID, [a])
        const o = r.outcomes[0]
        return {
          pass: !!o && !o.ok && o.errors.some((e) => /pincode/i.test(e)),
          observed: `top-level success=${r.raw?.success}; ${o ? `${o.barcode}: ${o.ok ? "BOOKED (unexpected)" : o.errors.join("; ")}` : "no outcome"}`,
        }
      })

    await testCase("TC-16", "Booking (file upload): one Speed Post parcel as a .json file", "Booking API tested with sample payload",
      "Article accepted via process-articles-file",
      async () => {
        const a = article({ article_type: "SP_INLAND_PARCEL", office_id: dharamshalaOffice })
        const r = await client.bookArticlesFile(CUSTOMER_ID, [a])
        r.outcomes.filter((o) => o.ok).forEach((o) => booked.push(o.barcode))
        return { pass: r.all_booked, observed: r.outcomes.map((o) => `${o.barcode} ${o.ok ? `booked ₹${o.tariff}` : `rejected (${o.errors.join("; ")})`}`).join(" | ") || JSON.stringify(r.raw).slice(0, 300) }
      })

    await testCase("TC-17", "Address label (A6 PDF) for the TC-12 Speed Post parcel", "—",
      "PDF returned and saved",
      async () => {
        const a = labelSource
        if (!a || !booked.includes(a.barcode)) {
          return { pass: false, observed: "no booked article from TC-12 to label" }
        }
        const pdf = await client.createDomesticLabel({
          customer_id: Number(CUSTOMER_ID),
          delivery_office_name: "New Delhi GPO",
          destination_pin: a.receiver.pincode,
          booking_datetime: istLabelDateTime(new Date()),
          channel_type: "E",
          user_type: "R",
          user_id: Number(CUSTOMER_ID),
          barcode_no: a.barcode,
          service_type: "SP",
          booking_type: "COMMERCIAL",
          article_length: String(a.length_cm),
          article_breadth: String(a.breadth_cm),
          article_height: String(a.height_cm),
          charged_weight: Math.max(a.weight_grams, volumetricWeightGrams(a.length_cm!, a.breadth_cm!, a.height_cm!)),
          physical_weight: a.weight_grams,
          volumetric_weight: volumetricWeightGrams(a.length_cm!, a.breadth_cm!, a.height_cm!),
          insurance_flag: false,
          insurance_value: 0,
          recipient_name: a.receiver.name,
          recipient_mobile: a.receiver.mobile,
          recipient_addressl1: a.receiver.line1,
          recipient_addressl2: a.receiver.line2 ?? "",
          recipient_addressl3: "",
          recipient_city: a.receiver.city,
          recipient_pin: a.receiver.pincode,
          recipient_state: a.receiver.state,
          sender_name: a.sender.name,
          sender_mobile: a.sender.mobile,
          sender_addressl1: a.sender.line1,
          sender_addressl2: "",
          sender_addressl3: "",
          sender_city: a.sender.city,
          sender_pin: a.sender.pincode,
          sender_state: a.sender.state,
          transmission_mode: "S",
          payment_mode: "CO",
          routing_data: `${a.receiver.pincode} - ${a.sender.pincode}`,
          booking_office_name: "IDC DHARAMSALA",
          booking_office_pin: a.sender.pincode,
          size: "A6",
          total_amount: labelTariff,
          payment_status: "PC",
          value_added_services: "ND",
          identifier: "Domestic",
          bkg_ref_id: `JYT${STAMP.replace(/\D/g, "")}`,
          priority: false,
          registered_flag: false,
        })
        const file = path.join(OUT, `label-${a.barcode}.pdf`)
        fs.writeFileSync(file, pdf)
        return { pass: pdf.subarray(0, 4).toString() === "%PDF", observed: `PDF ${pdf.length} bytes saved as ${path.basename(file)}`, artifacts: [path.basename(file)] }
      })

    // ── International (curls shared by India Post, 2026-12-04) ──

    const intlTariffs: Array<[string, string, Parameters<IndiaPostClient["internationalTariff"]>[0]]> = [
      ["TC-18", "International registered letter, 50 g, 110001 → US, registered + insured ₹1000 + AD (India Post sample)",
        { product: "FGN_LETTER", weight_grams: 50, country_code: "US", source_pincode: "110001", registration: true, insurance_value: 1000, advice_of_delivery: true }],
      ["TC-19", "International Speed Post merchandise, 1 kg, 176215 → US",
        { product: "FGN_SP_MERCHANDISE", weight_grams: 1000, country_code: "US", source_pincode: "176215" }],
      ["TC-20", "International e-packet, 800 g, 176215 → GB",
        { product: "INTL_APP_EPACKET", weight_grams: 800, country_code: "GB", source_pincode: "176215" }],
    ]
    for (const [id, title, input] of intlTariffs) {
      await testCase(id, `International tariff: ${title}`, "Tariff calculation validated",
        `success:true, productCode ${input.product}, totalAmount > 0`,
        async () => {
          const t = await client.internationalTariff(input)
          return {
            pass: t.product_code === input.product && t.total > 0,
            observed: `${t.product_name}: basic ₹${t.basic} + services ₹${t.vas} + ${t.gst_type ?? "GST"} ₹${t.gst} = ₹${t.total}`,
          }
        })
    }

    await testCase("TC-21", "International tariff: unknown productType (negative)", "Tariff calculation validated",
      "400 listing the valid product types",
      async () => {
        try {
          await client.internationalTariff({ product: "NOPE" as any, weight_grams: 500, country_code: "US", source_pincode: "176215" })
          return { pass: false, observed: "accepted an unknown product" }
        } catch (e: any) {
          return { pass: /productType must be one of/.test(e.message), observed: `refused: ${e.message}` }
        }
      })

    let intlBarcode = ""
    await testCase("TC-22", "Article number issue (POST /v1/label/create) for International Speed Post merchandise", "Booking API tested with sample payload",
      "201 with an India Post article number (UPU S10) and its barcode image",
      async () => {
        const b = await client.issueBarcode("FGN_SP_MERCHANDISE")
        intlBarcode = b.barcode
        const file = path.join(OUT, `barcode-${b.barcode}.png`)
        fs.writeFileSync(file, Buffer.from(b.png_base64, "base64"))
        return {
          pass: isValidS10Barcode(b.barcode) && b.png_base64.length > 0,
          observed: `issued ${b.barcode} (S10 check digit valid: ${isValidS10Barcode(b.barcode)}); barcode image saved as ${path.basename(file)}`,
          artifacts: [path.basename(file)],
        }
      })

    const invoicePdf = new TextEncoder().encode(
      "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"
    )
    await testCase("TC-23", "Customs document upload (POST /v1/crm/document): commercial invoice for the TC-22 article", "Booking API tested with sample payload",
      "201 with a document record id (multipart, file field `document`, date DD-MM-YYYY)",
      async () => {
        const r = await client.uploadCustomsDocument({
          article_number: intlBarcode, document_type: "INVOICE", document_number: `JYT-UAT-${STAMP.slice(0, 10)}`,
          issue_expiry_date: new Date(), issuer: "Jaal Yantra Textiles", file: { name: "uat-invoice.pdf", content: invoicePdf },
          uploaded_by: "10256468", ip_address: BOX_IP,
        })
        return { pass: r.tid !== null, observed: `document stored, tid ${r.tid}` }
      })

    const intlBooking = (destination: { code: string; name: string }, receiver: InternationalBookingInput["receiver"], htsus?: string): InternationalBookingInput => ({
      article_number: intlBarcode, product: "FGN_SP_MERCHANDISE",
      bulk_customer_id: Number(CUSTOMER_ID), child_customer_id: Number(CUSTOMER_ID), contract_id: Number(CONTRACT_ID),
      origin_pincode: 176215, booking_office_id: Number(dharamshalaOffice || "18840004"), booking_office_name: "IDC DHARAMSALA",
      destination, receiver,
      sender: { ...JYT_SENDER, state: "HP", pincode: 176215, email: "uat@example.com" },
      weight_grams: 800, length_cm: 30, breadth_cm: 25, height_cm: 5, declared_value: 12000,
      items: [{ hs_code: "62142010", htsus_code: htsus, description: "Handwoven wool shawl", quantity: 1, value_inr: 12000, weight_grams: 800, invoice_number: "JYT-UAT-INV-1", invoice_date: "04-12-2026" }],
      created_by: "10256468", ip_address: BOX_IP, reference: `JYT${STAMP.replace(/\D/g, "")}`,
    })

    await testCase("TC-24", "International booking (POST /v1/crm/international-booking): wool shawl 800 g, 176215 → United Kingdom", "Booking API tested with sample payload",
      "201, Article status BK with tariff and PBE number",
      async () => {
        const input = intlBooking({ code: "GB", name: "United Kingdom" }, { name: "UAT Receiver", line1: "10 Downing Street", city: "London", state: "England", mobile: "+442079460000", zipcode: "SW1A 2AA" })
        const errs = validateInternationalBooking(input)
        if (errs.length) return { pass: false, observed: `client validation: ${errs.join("; ")}` }
        const r = await client.bookInternational(input)
        booked.push(r.article_number)
        return { pass: r.status === "BK" && r.total > 0, observed: `${r.article_number} booked, status ${r.status}, PBE ${r.pbe_no}, base ₹${r.base_tariff} + GST ₹${r.gst} = ₹${r.total}` }
      })

    await testCase("TC-25", "International booking: same shawl to the United States, with HTSUS 6214200000 and the invoice uploaded", "Booking API tested with sample payload",
      "Booked — OR the US export undertaking rule, which needs India Post to name the document_type",
      async () => {
        const b = await client.issueBarcode("FGN_SP_MERCHANDISE")
        await client.uploadCustomsDocument({
          article_number: b.barcode, document_type: "INVOICE", document_number: "JYT-UAT-INV-US",
          issue_expiry_date: new Date(), issuer: "Jaal Yantra Textiles", file: { name: "uat-invoice.pdf", content: invoicePdf },
          uploaded_by: "10256468", ip_address: BOX_IP,
        })
        const input = { ...intlBooking({ code: "US", name: "United States" }, { name: "UAT Receiver", line1: "14317 Bayes Ave", city: "Lakewood", state: "OH", mobile: "+12165550100", zipcode: "44107" }, "6214200000"), article_number: b.barcode }
        try {
          const r = await client.bookInternational(input)
          booked.push(r.article_number)
          return { pass: true, observed: `${r.article_number} booked ₹${r.total}` }
        } catch (e: any) {
          return { pass: "info", observed: `OPEN QUESTION for India Post — refused: ${e.message}` }
        }
      })

    const shawl: DutyQuoteInput = {
      destination_code: "US", weight_grams: 800, length_cm: 30, breadth_cm: 25, height_cm: 5, declared_value_inr: 12000,
      items: [{ hs_code: "62142010", description: "Handwoven wool shawl", quantity: 1, weight_grams: 800, value_inr: 12000 }],
      sender: { name: "Jaal Yantra Textiles", line1: "Dharamshala Main Road", city: "DHARAMSHALA", state: "HIMACHAL PRADESH", pincode: 176215 },
      receiver: { name: "UAT Receiver", line1: "14317 Bayes Ave", city: "Lakewood", state: "OH", zipcode: "44107" },
    }
    await testCase("TC-26", "US export tariff (duty to prepay, POST /v1/external/export-tariff-us): wool shawl ₹12,000", "Tariff calculation validated",
      "success:true with export_duty_inr",
      async () => {
        const q = await client.usDutyQuote(shawl)
        return { pass: q.ddp && (q.duty_inr ?? 0) > 0, observed: `US duty ₹${q.duty_inr} on ₹12,000 declared` }
      })

    const euQuote = { ...shawl, destination_code: "DE", product: "FGN_SP_MERCHANDISE" as const, receiver: { name: "UAT Receiver", line1: "Hauptstrasse 1", city: "Berlin", state: "BE", zipcode: "10115" } }
    await testCase("TC-27", "EU export tariff (POST /v1/tariff/eu-export): wool shawl ₹12,000 → Germany, IOSS via India Post", "Tariff calculation validated",
      "Duties/taxes/fees in INR and EUR",
      async () => {
        const q = await client.euDutyQuote({ ...euQuote, ioss: true, ioss_provider: "indiapost" })
        if (!q.ddp) return { pass: false, observed: `no DDP: ${q.message}` }
        return { pass: (q.duty_inr ?? 0) > 0, observed: `₹${q.duty_inr} (duties ₹${q.breakdown_inr?.duties}, taxes ₹${q.breakdown_inr?.taxes}, fees ₹${q.breakdown_inr?.fees}, surcharge ₹${q.breakdown_inr?.surcharge}) = ${q.destination_currency?.code} ${q.destination_currency?.total}` }
      })

    await testCase("TC-28", "EU export tariff: same shawl → Germany, non-IOSS", "Tariff calculation validated",
      "DDP refused; booked as DAP (DDU)",
      async () => {
        const q = await client.euDutyQuote({ ...euQuote, ioss: false })
        return { pass: q.ddp === false && /DDU/.test(q.message ?? ""), observed: q.message ?? `unexpected DDP ₹${q.duty_inr}` }
      })

    await testCase("TC-29", "EU export tariff: India Post sample (copper glasses ₹2,507 → France, e-packet, IOSS)", "Tariff calculation validated",
      "Duties/taxes/fees in INR and EUR",
      async () => {
        const q = await client.euDutyQuote({
          destination_code: "FR", product: "INTL_APP_EPACKET", ioss: true, weight_grams: 1600, length_cm: 15, breadth_cm: 15, height_cm: 15, declared_value_inr: 2507,
          items: [{ hs_code: "74181022", description: "4 PCS COPPER WATER GLASS", quantity: 1, weight_grams: 160, value_inr: 1507 }],
          sender: { name: "test", line1: "Near metro station chhatarpur 101", line2: "shiprocket", city: "Gautam Buddha Nagar", state: "Uttar Pradesh", pincode: 201301 },
          receiver: { name: "Test", line1: "A-0988 Suraksha 122", line2: "near hill station", city: "DE Leon", state: "TX", zipcode: "76444" },
        })
        return { pass: q.ddp && (q.duty_inr ?? 0) > 0, observed: `₹${q.duty_inr} = ${q.destination_currency?.code} ${q.destination_currency?.total}` }
      })

    await testCase("TC-30", "Bulk tracking for every article booked in this run (domestic + international)", "Tracking API validated",
      "One row per booked article with booking details",
      async () => {
        if (!booked.length) return { pass: false, observed: "nothing was booked to track" }
        const pages = await client.trackBulk(booked)
        const rows = pages.flatMap((p) => normalizeTracking(p))
        return {
          pass: rows.length > 0,
          observed: `${booked.length} sent, ${rows.length} returned: ${rows.map((r) => `${r.barcode} ${r.status ?? "-"} (${r.events.length} events)`).join(" | ") || JSON.stringify(pages[0]).slice(0, 300)}`,
        }
      })
  } finally {
    closeTunnel()
  }

  const evidence = {
    title: "India Post CEPT API — UAT test evidence",
    customer: "Jaal Yantra Textiles",
    run_started_at: RUN_AT.toISOString(),
    run_finished_at: new Date().toISOString(),
    base_url: INDIA_POST_UAT_BASE_URL,
    source_ip: BOX_IP,
    uat_username: username,
    customer_id: CUSTOMER_ID,
    contract_id: CONTRACT_ID,
    barcode_series: "ET21433001XIN – ET21434000XIN (UPU S10 check digit)",
    booked_barcodes: booked,
    summary: {
      pass: results.filter((r) => r.status === "PASS").length,
      fail: results.filter((r) => r.status === "FAIL").length,
      info: results.filter((r) => r.status === "INFO").length,
    },
    not_covered: [
      "Event API /event/download — the document names it but gives no request/response specification.",
      "SFTP upload — not applicable (API integration).",
      "Webhook push — needs India Post to configure our endpoint (5–10 day approval per document).",
      "US international booking — needs the document_type India Post expects for the 'US export undertaking'.",
    ],
    cases: results,
  }
  fs.writeFileSync(path.join(OUT, "uat-evidence.json"), JSON.stringify(evidence, null, 2))
  fs.writeFileSync(path.join(OUT, "uat-report.html"), renderHtml(evidence))
  console.log(`\nEvidence: ${OUT}`)
  console.log(evidence.summary)
}

// ── Report ───────────────────────────────────────────────────────────────────

const esc = (s: unknown) =>
  String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)

const ist = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour12: false }) + " IST"

function clip(v: unknown, max = 6000): string {
  const s = typeof v === "string" ? v : JSON.stringify(v, null, 2)
  return s && s.length > max ? `${s.slice(0, max)}\n… (${s.length - max} more characters in uat-evidence.json)` : s ?? ""
}

function renderHtml(e: any): string {
  const rows = e.cases
    .map(
      (c: CaseResult) => `<tr><td>${c.id}</td><td>${esc(c.title)}</td><td>${esc(c.checklist)}</td><td class="${c.status}">${c.status}</td><td>${c.calls[0] ? ist(c.calls[0].started_at) : "—"}</td></tr>`
    )
    .join("")
  const details = e.cases
    .map(
      (c: CaseResult) => `
<section>
  <h3>${c.id} · ${esc(c.title)} <span class="${c.status}">${c.status}</span></h3>
  <p><b>Expected:</b> ${esc(c.expected)}<br><b>Observed:</b> ${esc(c.observed)}</p>
  ${c.calls
    .map(
      (k) => `
  <div class="call">
    <div><b>${k.method}</b> <code>${esc(k.url)}</code></div>
    <div>Sent ${ist(k.started_at)} (${k.started_at}) · ${k.duration_ms} ms · HTTP ${k.http_status ?? "—"} ${k.content_type ? `· ${esc(k.content_type)}` : ""}</div>
    ${k.request_body !== undefined ? `<details><summary>Request body</summary><pre>${esc(clip(k.request_body))}</pre></details>` : ""}
    <details open><summary>Response</summary><pre>${esc(clip(k.response_body ?? k.error ?? ""))}</pre></details>
  </div>`
    )
    .join("")}
</section>`
    )
    .join("")
  return `<!doctype html><html><head><meta charset="utf-8"><title>India Post UAT evidence</title>
<style>
body{font:13px/1.45 -apple-system,Segoe UI,Arial,sans-serif;margin:24px;color:#111}
h1{font-size:20px;margin:0 0 4px}h2{font-size:16px;margin-top:28px}h3{font-size:14px;margin:22px 0 6px}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top}
.PASS{color:#0a7a2f;font-weight:600}.FAIL{color:#b00020;font-weight:600}.INFO{color:#8a5a00;font-weight:600}
.call{border-left:3px solid #ccc;padding:4px 10px;margin:8px 0}pre{white-space:pre-wrap;word-break:break-all;background:#f6f6f6;padding:8px;font-size:11px;margin:4px 0}
code{font-size:11px}section{page-break-inside:auto}
</style></head><body>
<h1>${esc(e.title)}</h1>
<p>${esc(e.customer)} · run ${ist(e.run_started_at)} → ${ist(e.run_finished_at)}<br>
Base URL <code>${esc(e.base_url)}</code> · source IP <b>${esc(e.source_ip)}</b> (whitelisted)<br>
UAT login ${esc(e.uat_username)} · customer id ${esc(e.customer_id)} · contract id ${esc(e.contract_id)} · barcodes ${esc(e.barcode_series)}<br>
Result: <span class="PASS">${e.summary.pass} pass</span> · <span class="FAIL">${e.summary.fail} fail</span> · <span class="INFO">${e.summary.info} info</span>. Passwords and tokens are redacted.</p>
<h2>Summary</h2><table><tr><th>Case</th><th>Test</th><th>Sandbox checklist item</th><th>Result</th><th>Time</th></tr>${rows}</table>
<h2>Booked barcodes</h2><p>${e.booked_barcodes.map(esc).join(", ") || "none"}</p>
<h2>Not covered</h2><ul>${e.not_covered.map((n: string) => `<li>${esc(n)}</li>`).join("")}</ul>
<h2>Details</h2>${details}
</body></html>`
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
