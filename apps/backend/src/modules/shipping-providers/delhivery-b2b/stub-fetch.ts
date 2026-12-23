/**
 * Deterministic Delhivery B2B transport (`DELHIVERY_B2B_STUB=1`).
 *
 * A real manifest books a real truck, so tests and local runs never post one.
 * The transport is injected as the client's `fetchImpl` (same reason as the
 * B2C stub: patching global fetch does not reach the in-process server).
 *
 * The stub keeps Delhivery's rules that matter to our code rather than
 * returning one canned body. Each is what the live account did on 2026-12-21
 * (one booking made and cancelled), unless marked ASSUMED:
 *  - every call but login needs the Bearer token the login handed out;
 *  - a warehouse is registered with a return address and a real boolean
 *    `same_as_fwd_add`, else "ret_address: ret_address is required";
 *  - a booking naming a warehouse that is not registered is refused at once
 *    ("FAAS: warehouse<NAME> has not been configured"); an inline ship-from
 *    passes the validator and then FAILS IN THE JOB ("ClientWarehouse matching
 *    query does not exist");
 *  - the validator refuses a JSON body, JSON booleans inside a structured
 *    field, a missing required field, and fod / fop with no billing address;
 *  - the manifest is async: the first status reads are still pending, then
 *    `{ status: "Complete", lrnum, job_id, waybills, doc_waybill, master_waybill }`;
 *  - an empty wallet accepts the booking and then fails the job (`walletEmpty`);
 *  - tracking answers `{ lrnum, status, mcount, wbns[] }`, and still says
 *    MANIFESTED right after a cancel (it lags);
 *  - cancel answers `{ success, request_id, data: "For LR ..., Shipment has
 *    been cancelled." }`; label links are an array of URL strings.
 *
 * Seen live on 2026-12-23 (#3027):
 *  - warehouse registration refuses the ISO country code ("We are not
 *    operational in IN") and takes the name "India";
 *  - a warehouse registered a moment ago is not bookable for about a minute
 *    (`newWarehouseRefusals`: how many bookings it refuses first; which of the
 *    two unknown-warehouse answers it gives then was not recorded, so the stub
 *    refuses at once, by name);
 *  - a "fod" booking needs the payer's GSTIN under `gst_number` (or a PAN) in
 *    the billing address; the key `gstin` does not count;
 *  - every pickup request files a new request (`pickupPosts` counts them).
 *
 * ASSUMED: the key a PAN travels under (`pan`), the pickup request, the reply to registering a name that already
 * exists, a second cancel of the same LR, the failed job's `status` word, and
 * the error envelope around the validator's messages. Collect on delivery,
 * fod / fop and insurance are accepted here as the validator accepted their
 * shape; none was ever booked live.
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
  jobs: Map<string, { polls: number; lrnum: string; failReason?: string }>
  cancelled: Set<string>
  lastManifest?: Record<string, any>
  lastEstimateBody?: any
  lastPickupBody?: any
  lastWarehouseBody?: any
  /** Pickup requests filed. The live API files a new one on every call. */
  pickupPosts: number
  /** Bookings a newly registered warehouse refuses before it is bookable. Default 0. */
  newWarehouseRefusals: number
  /** warehouse name → bookings it still refuses */
  warmingWarehouses: Map<string, number>
  /** Calls to the warehouse registration, to prove when it is (not) made. */
  warehouseCalls: number
  /** POSTs to /manifest, to prove nothing is booked twice. */
  manifestPosts: number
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
  pickupPosts: 0,
  newWarehouseRefusals: 0,
  warmingWarehouses: new Map<string, number>(),
  warehouseCalls: 0,
  manifestPosts: 0,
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
  delhiveryB2bStubState.lastWarehouseBody = undefined
  delhiveryB2bStubState.warehouseCalls = 0
  delhiveryB2bStubState.pickupPosts = 0
  delhiveryB2bStubState.newWarehouseRefusals = 0
  delhiveryB2bStubState.warmingWarehouses = new Map<string, number>()
  delhiveryB2bStubState.manifestPosts = 0
  delhiveryB2bStubState.nextLr = 900000001
  delhiveryB2bStubState.pendingPolls = 1
  delhiveryB2bStubState.expireTokenOnce = false
  delhiveryB2bStubState.walletEmpty = false
}

/** Delhivery's words when the ship-from is not a warehouse on the account (seen live). */
export const stubUnknownWarehouseByName = (name: string) =>
  `FAAS: warehouse${name} has not been configured`
/** Delhivery's words for a country given as its ISO code (seen live, 2026-12-23). */
export const stubCountryRefusal = (country: string) => `We are not operational in ${country}`
/** Delhivery's words for a to-pay booking with no tax id (seen live, 2026-12-23). */
export const STUB_TAX_ID_REASON = "Either PAN or GSTIN must be provided in the billing address"
export const STUB_INLINE_WAREHOUSE_REASON =
  "Partner failed to manifest data. Reason: <ClientWarehouse matching query does not exist.>"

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
    // Seen live: a name that is not on the B2B account is refused at once.
    const name = String(form.pickup_location_name || "")
    if (name && !registered.has(name)) return stubUnknownWarehouseByName(name)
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
    // Seen live on "fod". `gstin` is not a key it reads.
    if (freight === "fod" && !form.billing_address.gst_number && !form.billing_address.pan) {
      return STUB_TAX_ID_REASON
    }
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
      s.warehouseCalls++
      s.lastWarehouseBody = body
      const name = String(body?.name || "")
      if (!name) return fail(400, "name: name is required")
      if (!body?.pin_code) return fail(400, "pin_code: pin_code is required")
      if (!body?.address_details?.address || !body?.address_details?.phone_number) {
        return fail(400, "address_details: address and phone_number are required")
      }
      if (typeof body?.same_as_fwd_add !== "boolean") {
        return fail(400, "same_as_fwd_add: value is not a valid boolean")
      }
      if (!body?.ret_address) return fail(400, "ret_address: ret_address is required")
      // Seen live: the ISO code is refused, the name is taken.
      for (const country of [body?.country, body?.ret_address?.country]) {
        if (country !== "India") return fail(400, stubCountryRefusal(String(country)))
      }
      // ASSUMED: this reply was never seen live.
      if (s.registeredWarehouses.has(name)) return fail(400, "Warehouse with this name already exists")
      s.registeredWarehouses.add(name)
      if (s.newWarehouseRefusals > 0) s.warmingWarehouses.set(name, s.newWarehouseRefusals)
      return json({
        data: {
          success: true,
          message: "Create successful!",
          error: {},
          result: {
            id: s.registeredWarehouses.size,
            name,
            uuid_key: `stub-uuid-${s.registeredWarehouses.size}`,
            registered_name: name,
            is_warehouse: true,
            product_type: "B2B",
            same_as_fwd_add: body.same_as_fwd_add,
            address_details: body.address_details,
            city: body.city,
            state: body.state,
          },
        },
      })
    }

    if (path === "/manifest" && method === "POST") {
      const { form, error } = parseForm(init)
      s.lastManifest = form
      const problem = error ?? manifestProblem(form, s.registeredWarehouses)
      if (problem) return fail(400, problem)
      // Seen live: a warehouse registered a moment ago is not bookable yet.
      const warming = String(form.pickup_location_name || "")
      const left = s.warmingWarehouses.get(warming) ?? 0
      if (left > 0) {
        s.warmingWarehouses.set(warming, left - 1)
        return fail(400, stubUnknownWarehouseByName(warming))
      }
      s.manifestPosts++
      const jobId = `stub-job-${s.jobs.size + 1}`
      // Seen live: an inline ship-from is accepted, then the job fails.
      if (form.pickup_location_detail) {
        s.jobs.set(jobId, { polls: 0, lrnum: "", failReason: STUB_INLINE_WAREHOUSE_REASON })
        return json({ success: true, data: { job_id: jobId } })
      }
      s.jobs.set(jobId, { polls: 0, lrnum: String(s.nextLr++) })
      return json({ success: true, data: { job_id: jobId } })
    }

    if (path === "/manifest" && method === "GET") {
      const job = s.jobs.get(url.searchParams.get("job_id") || "")
      if (!job) return fail(404, "Invalid job id")
      job.polls++
      if (job.polls <= s.pendingPolls) return json({ success: true, data: { status: "Pending" } })
      const jobId = url.searchParams.get("job_id")
      if (s.walletEmpty || job.failReason) {
        const failed = {
          reason: job.failReason ?? STUB_WALLET_REASON,
          status: "Failed",
          job_id: jobId,
        }
        return json(s.walletEmpty === "top" ? failed : { success: true, data: failed })
      }
      return json({
        success: true,
        data: {
          lrnum: job.lrnum,
          job_id: jobId,
          waybills: [`W${job.lrnum}`],
          doc_waybill: `D${job.lrnum}`,
          master_waybill: `M${job.lrnum}`,
          status: "Complete",
        },
      })
    }

    const known = (lr: string) => Array.from(s.jobs.values()).some((j) => j.lrnum === lr)

    if (path === "/lrn/track") {
      const lr = url.searchParams.get("lrnum") || ""
      if (!/^[1-9][0-9]{8}$/.test(lr)) return fail(400, "Validation Error: ['lrnum: string does not match regex']")
      if (!known(lr)) return fail(404, "Data not found.")
      // Seen live: still MANIFESTED seconds after a cancel. Tracking lags.
      return json({
        success: true,
        data: {
          lrnum: lr,
          status: "MANIFESTED",
          mcount: 1,
          wbns: [
            {
              status: "MANIFESTED",
              location: "Stub Hub",
              wbn: `W${lr}`,
              count: 1,
              lrnum: lr,
              manifested_date: "2026-01-01T10:00:00Z",
              scan_remark: "Shipment manifested",
              scan_timestamp: "2026-01-01T10:00:00Z",
            },
          ],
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
      return json({
        success: true,
        request_id: "stub-request-1",
        data: `For LR ${lr}, Shipment has been cancelled.`,
      })
    }

    if (path === "/pickup_requests" && method === "POST") {
      const body = parseJson(init)
      s.lastPickupBody = body
      if (!s.registeredWarehouses.has(String(body?.client_warehouse || ""))) {
        return fail(400, "Client warehouse not found")
      }
      // A new request, with a new id, every time.
      s.pickupPosts++
      return json({ success: true, data: { pickup_id: 4241 + s.pickupPosts } })
    }

    return fail(404, `stub: no handler for ${method} ${path}`)
  }
}
