/**
 * Deterministic Delhivery B2B transport (`DELHIVERY_B2B_STUB=1`).
 *
 * A real manifest books a real truck, so tests and local runs never post one.
 * The transport is injected as the client's `fetchImpl` (same reason as the
 * B2C stub: patching global fetch does not reach the in-process server).
 *
 * The stub keeps Delhivery's rules that matter to our code rather than
 * returning one canned body:
 *  - every call but login needs the Bearer token the login handed out;
 *  - a booking is refused the way the live validator refused ours on
 *    2026-12-21: a JSON body, JSON booleans inside a structured field, a
 *    missing required field, pay-on-delivery freight with no billing address;
 *  - the manifest is async: the first status poll is still pending;
 *  - an empty wallet accepts the booking and then fails the job
 *    (`walletEmpty`), which is what the live account did;
 *  - an LR number is 9 digits; a cancelled LR cannot be cancelled twice.
 *
 * Still ASSUMED (no LR number has been seen live): the successful job's
 * shape, cancel, label, tracking, pickup request, warehouse registration, and
 * the rule that a pickup NAME must already be on the B2B account. The error
 * envelope around the validator's messages is the stub's own.
 *
 * All amounts are made up.
 */
const json = (body: any, status = 200) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  }) as any

const fail = (status: number, message: string) =>
  json({ success: false, error: { code: status, message } }, status)

/** Unsigned JWT with an `exp`, so the client's expiry reading is exercised. */
const fakeJwt = (expSeconds: number) => {
  const part = (o: any) => Buffer.from(JSON.stringify(o)).toString("base64url")
  return `${part({ alg: "none" })}.${part({ exp: expSeconds })}.stub`
}

export const delhiveryB2bStubState: {
  logins: number
  token?: string
  /** Seconds the next token lives. Default 24 h, like the live one. */
  tokenTtlSeconds: number
  registeredWarehouses: Set<string>
  /** job id → { polls, lrnum } */
  jobs: Map<string, { polls: number; lrnum: string }>
  cancelled: Set<string>
  lastManifest?: Record<string, any>
  lastEstimateBody?: any
  lastPickupBody?: any
  nextLr: number
  /** Polls that answer "pending" before the LR appears. Default 1. */
  pendingPolls: number
  /** Force the next authenticated call to 401 once (token died early). */
  expireTokenOnce: boolean
  /**
   * The account's wallet has no money: the booking is accepted, then its job
   * fails. "top" puts the failure on the reply itself instead of under `data`
   * (which of the two the live API does was not recorded).
   */
  walletEmpty: false | "data" | "top"
} = {
  logins: 0,
  tokenTtlSeconds: 86400,
  registeredWarehouses: new Set<string>(),
  jobs: new Map(),
  cancelled: new Set<string>(),
  nextLr: 900000001,
  pendingPolls: 1,
  expireTokenOnce: false,
  walletEmpty: false,
}

export const resetDelhiveryB2bStub = () => {
  delhiveryB2bStubState.logins = 0
  delhiveryB2bStubState.token = undefined
  delhiveryB2bStubState.tokenTtlSeconds = 86400
  delhiveryB2bStubState.registeredWarehouses = new Set<string>()
  delhiveryB2bStubState.jobs = new Map()
  delhiveryB2bStubState.cancelled = new Set<string>()
  delhiveryB2bStubState.lastManifest = undefined
  delhiveryB2bStubState.lastEstimateBody = undefined
  delhiveryB2bStubState.lastPickupBody = undefined
  delhiveryB2bStubState.nextLr = 900000001
  delhiveryB2bStubState.pendingPolls = 1
  delhiveryB2bStubState.expireTokenOnce = false
  delhiveryB2bStubState.walletEmpty = false
}

/** Delhivery's words for a failed job on an empty wallet (seen live). */
export const STUB_WALLET_REASON =
  "Wallet not activated or insufficient balance. In sufficient wallet balance"

/**
 * Read one Python literal the way the live `/manifest` does: `True`, `False`
 * and `None` are values; a bare JSON `true` / `false` / `null` is not (the live
 * validator answers "value is not a valid list"). Strings are double-quoted.
 * Throws on anything else.
 */
export function parsePyLiteral(text: string): any {
  let out = ""
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (ch === '"') {
      let j = i + 1
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1
      if (j >= text.length) throw new Error("unterminated string")
      out += text.slice(i, j + 1)
      i = j + 1
    } else if (/[A-Za-z_]/.test(ch)) {
      let j = i
      while (j < text.length && /[A-Za-z_]/.test(text[j])) j++
      const word = text.slice(i, j)
      if (word === "True") out += "true"
      else if (word === "False") out += "false"
      else if (word === "None") out += "null"
      else throw new Error(`name '${word}' is not a literal`)
      i = j
    } else {
      out += ch
      i++
    }
  }
  return JSON.parse(out)
}

/** The structured `/manifest` fields, and what each must be. */
const STRUCTURED_FIELDS: Record<string, "list" | "dict"> = {
  shipment_details: "list",
  dimensions: "list",
  invoices: "list",
  dropoff_location: "dict",
  pickup_location_detail: "dict",
  billing_address: "dict",
}

const missingKeys = (obj: any, keys: string[]) =>
  keys.filter((k) => obj?.[k] === undefined || obj?.[k] === null || obj?.[k] === "")

const parseJson = (init: any): any => {
  try {
    return init?.body ? JSON.parse(init.body) : undefined
  } catch {
    return undefined
  }
}

/**
 * Multipart form → plain object, with the structured parts read as Python
 * literals. `error` is the validator's answer to the first part it cannot read.
 * A JSON (non-multipart) body yields no fields at all, as on the live API.
 */
const parseForm = (init: any): { form: Record<string, any>; error?: string } => {
  const form: Record<string, any> = {}
  let error: string | undefined
  const body = init?.body
  if (body && typeof body !== "string" && typeof body.forEach === "function") {
    body.forEach((value: any, key: string) => {
      const text = String(value)
      const kind = STRUCTURED_FIELDS[key]
      if (!kind) {
        form[key] = text
        return
      }
      try {
        const parsed = parsePyLiteral(text)
        const isList = Array.isArray(parsed)
        if (kind === "list" ? !isList : isList || typeof parsed !== "object" || !parsed) {
          throw new Error("wrong type")
        }
        form[key] = parsed
      } catch {
        error = error ?? `${key}: value is not a valid ${kind}`
      }
    })
  }
  return { form, error }
}

/** The live validator's rules for a booking; the first broken one, or nothing. */
const manifestProblem = (form: Record<string, any>, registered: Set<string>): string | undefined => {
  if (!form.weight) return "weight: field required"
  if (!["prepaid", "cod"].includes(String(form.payment_mode))) {
    return "payment_mode: value is not a valid enumeration member; permitted: 'prepaid', 'cod'"
  }
  if (!form.shipment_details?.length) return "shipment_details: field required"
  for (const d of form.shipment_details) {
    const miss = missingKeys(d, ["order_id", "box_count", "description"])
    if (miss.length) return `shipment_details -> ${miss[0]}: field required`
  }
  if (!form.invoices?.length) return "invoices: field required"
  for (const inv of form.invoices) {
    const hasNumbers = !missingKeys(inv, ["inv_num", "inv_amt"]).length
    if (!hasNumbers && !inv?.inv_qr_code) return "invoices: inv_num and inv_amt, or inv_qr_code, required"
  }
  if (!form.dimensions?.length) return "dimensions: field required"
  for (const d of form.dimensions) {
    const miss = missingKeys(d, ["length", "width", "height", "box_count"])
    if (miss.length) return `dimensions -> ${miss[0]}: field required`
  }
  if (form.pickup_location_detail) {
    const miss = missingKeys(form.pickup_location_detail, [
      "city",
      "region",
      "shipper",
      "pin",
      "phone",
      "address",
    ])
    if (miss.length) return `pickup_location_detail -> ${miss[0]}: field required`
  } else if (form.pickup_location_name || form.pickup_location_id) {
    // ASSUMED: a named warehouse has to be on the B2B account already.
    const name = String(form.pickup_location_name || "")
    if (name && !registered.has(name)) return `Pickup location ${name} not found`
  } else {
    return "One of pickup_location_name, pickup_location_id or pickup_location_detail is required"
  }
  if (form.dropoff_location) {
    const miss = missingKeys(form.dropoff_location, [
      "consignee_name",
      "address",
      "city",
      "state",
      "zip",
      "phone",
    ])
    if (miss.length) return `dropoff_location -> ${miss[0]}: field required`
  } else if (!form.dropoff_store_code) {
    return "One of dropoff_location or dropoff_store_code is required"
  }
  const freight = String(form.freight_mode || "").toLowerCase()
  if (freight === "fod" || freight === "fop") {
    if (!form.billing_address) return "Billing address is mandatory when freight mode is FoD or FoP"
    const miss = missingKeys(form.billing_address, [
      "name",
      "company",
      "consignor",
      "address",
      "city",
      "state",
      "pin",
      "phone",
    ])
    if (miss.length) return `billing_address -> ${miss[0]}: field required`
  }
  return undefined
}

export function createDelhiveryB2bStubFetch(now: () => number = () => Date.now()) {
  const s = delhiveryB2bStubState
  return async (input: string, init?: Record<string, any>): Promise<any> => {
    const url = new URL(String(input))
    const path = url.pathname
    const method = String(init?.method || "GET").toUpperCase()

    if (path === "/ums/login" && method === "POST") {
      const body = parseJson(init)
      if (!body?.username || !body?.password) return fail(401, "Invalid credentials")
      s.logins++
      s.token = fakeJwt(Math.floor(now() / 1000) + s.tokenTtlSeconds) + s.logins
      return json({ success: true, data: { jwt: s.token } })
    }

    if (s.expireTokenOnce) {
      s.expireTokenOnce = false
      return fail(401, "Token expired")
    }
    if (!s.token || init?.headers?.Authorization !== `Bearer ${s.token}`) {
      return fail(401, "Unauthorized")
    }

    if (path.startsWith("/pincode-service/")) {
      const pin = decodeURIComponent(path.split("/").pop() || "")
      if (!/^[1-9][0-9]{5}$/.test(pin)) return fail(400, `['${pin} is not valid pin']`)
      return json({
        success: true,
        data: {
          pincode_serviceability_data: pin.startsWith("99")
            ? []
            : [{ pincode: pin, city: "Stub City", state: "Stub State", oda: false }],
        },
      })
    }

    if (path === "/freight/estimate" && method === "POST") {
      const body = parseJson(init)
      s.lastEstimateBody = body
      if (String(body?.freight_mode).toLowerCase() === "fop") {
        return fail(400, "Freight mode FoP not allowed for B2B")
      }
      // Made-up tariff: 7 per kg on the charged weight, minimum 20 kg.
      const charged = Math.max(Math.ceil((Number(body?.weight_g) || 0) / 1000), 20)
      return json({
        success: true,
        data: {
          total: charged * 7,
          charged_wt: charged,
          min_charged_wt: 20,
          price_breakup: { base_freight_charge: charged * 7, gst: 0 },
        },
      })
    }

    if (path === "/tat/estimate") {
      return json({ success: true, data: { tat: 4 } })
    }

    if (path === "/client-warehouse/create/" && method === "POST") {
      const body = parseJson(init)
      const name = String(body?.name || "")
      if (!name) return fail(400, "name is required")
      if (s.registeredWarehouses.has(name)) return fail(400, "Warehouse with this name already exists")
      s.registeredWarehouses.add(name)
      return json({ success: true, data: { name } })
    }

    if (path === "/manifest" && method === "POST") {
      const { form, error } = parseForm(init)
      s.lastManifest = form
      const problem = error ?? manifestProblem(form, s.registeredWarehouses)
      if (problem) return fail(400, problem)
      const jobId = `stub-job-${s.jobs.size + 1}`
      s.jobs.set(jobId, { polls: 0, lrnum: String(s.nextLr++) })
      return json({ success: true, data: { job_id: jobId } })
    }

    if (path === "/manifest" && method === "GET") {
      const job = s.jobs.get(url.searchParams.get("job_id") || "")
      if (!job) return fail(404, "Invalid job id")
      job.polls++
      if (job.polls <= s.pendingPolls) return json({ success: true, data: { status: "Pending" } })
      if (s.walletEmpty) {
        const failed = {
          reason: STUB_WALLET_REASON,
          status: "Failed",
          job_id: url.searchParams.get("job_id"),
        }
        return json(s.walletEmpty === "top" ? failed : { success: true, data: failed })
      }
      return json({
        success: true,
        data: { status: "Complete", lrnum: job.lrnum, master_waybill: `M${job.lrnum}`, waybills: [`W${job.lrnum}`] },
      })
    }

    const known = (lr: string) => Array.from(s.jobs.values()).some((j) => j.lrnum === lr)

    if (path === "/lrn/track") {
      const lr = url.searchParams.get("lrnum") || ""
      if (!/^[1-9][0-9]{8}$/.test(lr)) return fail(400, "Validation Error: ['lrnum: string does not match regex']")
      if (!known(lr)) return fail(404, "Data not found.")
      return json({
        success: true,
        data: {
          lrnum: lr,
          status: s.cancelled.has(lr) ? "Cancelled" : "Manifested",
          scans: [{ scan_timestamp: "2026-01-01T10:00:00Z", status: "Manifested", location: "Stub Hub" }],
        },
      })
    }

    if (path.startsWith("/label/get_urls/")) {
      const lr = path.split("/").pop() || ""
      if (!known(lr)) return fail(400, "LRN data not found. Please try again after some time.")
      return json({ success: true, data: [`https://stub.invalid/labels/${lr}.pdf`] })
    }

    if (path.startsWith("/lrn/cancel/") && method === "DELETE") {
      const lr = path.split("/").pop() || ""
      if (!known(lr)) return fail(404, "Data not found.")
      if (s.cancelled.has(lr)) return fail(400, "LR already cancelled")
      s.cancelled.add(lr)
      return json({ success: true, data: { lrnum: lr, status: "Cancelled" } })
    }

    if (path === "/pickup_requests" && method === "POST") {
      const body = parseJson(init)
      s.lastPickupBody = body
      if (!s.registeredWarehouses.has(String(body?.client_warehouse || ""))) {
        return fail(400, "Client warehouse not found")
      }
      return json({ success: true, data: { pickup_id: 4242 } })
    }

    return fail(404, `stub: no handler for ${method} ${path}`)
  }
}
