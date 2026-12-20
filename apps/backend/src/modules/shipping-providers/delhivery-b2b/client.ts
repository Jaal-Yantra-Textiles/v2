/**
 * #2949 — Delhivery B2B (LTL / part-truck-load) client.
 *
 * This is NOT the Express API the B2C client drives (`track.delhivery.com`,
 * static token). B2B is a different host, a login that returns a 24-hour JWT,
 * and a different object: one booking is an LR (a 9-digit LR number) holding
 * one or more boxes, booked through an ASYNC manifest job.
 *
 * What each call is based on (see apps/docs/notes/CARRIER_B2B.md):
 *
 *  LIVE  = shape read from a call on the real account, 2026-12-21
 *  PATH  = the path answered a read-only call (so it exists), but only its
 *          error shape was seen
 *  ASSUMED = written from memory of Delhivery's B2B docs, which sit behind the
 *          Delhivery One login and could not be read. Never called live.
 *
 *  login                POST   /ums/login                  LIVE
 *  pincode              GET    /pincode-service/{pin}      LIVE
 *  freight estimate     POST   /freight/estimate           LIVE
 *  transit days         GET    /tat/estimate               LIVE
 *  manifest status      GET    /manifest?job_id=           PATH
 *  track                GET    /lrn/track?lrnum=           PATH
 *  label links          GET    /label/get_urls/{size}/{lr} PATH
 *  book (manifest)      POST   /manifest                   LIVE request (see below)
 *  cancel               DELETE /lrn/cancel/{lr}            ASSUMED
 *  pickup request       POST   /pickup_requests            ASSUMED
 *  register warehouse   POST   /client-warehouse/create/   ASSUMED (booking no longer uses it)
 *
 * The booking REQUEST is confirmed: a fully valid one was accepted and handed
 * back a job. That job then failed on the wallet (`{ reason, status, job_id }`),
 * so no LR number has been seen yet: the shape of a SUCCESSFUL job, and of
 * cancel / label / tracking on a real LR, is still assumed.
 *
 * 🔴 Everything that writes goes through the stub (`DELHIVERY_B2B_STUB=1`) in
 * tests and local runs. A real manifest is a real truck booking.
 */
import { MedusaError } from "@medusajs/framework/utils"

const PROD_BASE = "https://ltl-clients-api.delhivery.com"
const DEV_BASE = "https://ltl-clients-api-dev.delhivery.com"

export type FetchLike = (input: string, init?: Record<string, any>) => Promise<any>

export type DelhiveryB2bOptions = {
  username: string
  password: string
  sandbox?: boolean
  /** Deterministic transport for tests and local runs (`DELHIVERY_B2B_STUB=1`). */
  fetchImpl?: FetchLike
  /** Clock and sleep, injectable so tests do not wait. */
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  /** How long to wait for the manifest job. Defaults: 10 tries, 1.5 s apart. */
  manifestPollAttempts?: number
  manifestPollDelayMs?: number
}

/**
 * CONFIRMED LIVE 2026-12-21: `/manifest` is multipart, and its structured
 * fields are read as PYTHON literals, not JSON. A JSON `false` makes the whole
 * field "not a valid list"; `False` is accepted. So booleans and null are
 * written the Python way. Strings stay JSON-quoted (valid in both).
 */
export function pyLiteral(value: unknown): string {
  if (value === null || value === undefined) return "None"
  if (value === true) return "True"
  if (value === false) return "False"
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "None"
  if (typeof value === "string") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(pyLiteral).join(", ")}]`
  if (typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `${JSON.stringify(k)}: ${pyLiteral(v)}`)
      .join(", ")}}`
  }
  return JSON.stringify(String(value))
}

export class DelhiveryB2bApiError extends MedusaError {
  readonly status?: number
  readonly raw?: any

  constructor(message: string, opts?: { status?: number; raw?: any }) {
    super(MedusaError.Types.INVALID_DATA, message)
    this.status = opts?.status
    this.raw = opts?.raw
  }
}

/** Refresh this long before the JWT's own expiry. */
const TOKEN_SKEW_MS = 5 * 60 * 1000
/** Used when the JWT carries no readable `exp`. Live tokens last 24 h. */
const TOKEN_FALLBACK_TTL_MS = 12 * 60 * 60 * 1000

type CachedToken = { jwt: string; expiresAt: number }

/**
 * One login per account per process, shared by every client instance: the
 * resolver builds a new client on each call, and a login per request would
 * be a wasted round-trip (and an easy way to get rate limited).
 */
const tokenCache = new Map<string, CachedToken>()

export const clearDelhiveryB2bTokenCache = () => tokenCache.clear()

/** PURE. Expiry (ms epoch) from a JWT's `exp`, or null when unreadable. */
export function jwtExpiryMs(jwt: string): number | null {
  try {
    const payload = JSON.parse(Buffer.from(String(jwt).split(".")[1], "base64url").toString())
    const exp = Number(payload?.exp)
    return Number.isFinite(exp) && exp > 0 ? exp * 1000 : null
  } catch {
    return null
  }
}

/**
 * Delhivery's error text: `{ success:false, error:{ code, message } }`, or a
 * failed booking job's `{ reason, status, job_id }`.
 */
export function delhiveryB2bErrorMessage(body: any, fallback: string): string {
  const candidates = [
    body?.error?.message,
    body?.message,
    body?.error,
    body?.reason,
    body?.data?.reason,
  ]
  const m = candidates.find((c) => typeof c === "string" && c.trim())
  return m ? plainDelhiveryB2bReason(String(m).trim()) : fallback
}

/**
 * CONFIRMED LIVE 2026-12-21: a valid booking on an account whose wallet is
 * empty is accepted, and the job then fails with "Wallet not activated or
 * insufficient balance". Say what to do about it; keep Delhivery's words too.
 */
export const DELHIVERY_B2B_WALLET_MESSAGE =
  "The Delhivery B2B wallet is not activated or has no balance, so nothing was booked. Add money to the wallet in Delhivery One, then book again."

export function plainDelhiveryB2bReason(reason: string): string {
  if (/wallet/i.test(reason) && !reason.startsWith(DELHIVERY_B2B_WALLET_MESSAGE)) {
    return `${DELHIVERY_B2B_WALLET_MESSAGE} (Delhivery said: ${reason})`
  }
  return reason
}

/**
 * PURE. Whether a booking-job reply says the job failed. The live failure was
 * `{ reason, status, job_id }`; a job still being worked on carries no reason.
 */
export function manifestJobFailed(job: any): boolean {
  const status = String(job?.status ?? "").toLowerCase()
  if (/fail|error|reject|declin/.test(status)) return true
  const reason = typeof job?.reason === "string" ? job.reason.trim() : ""
  return !!reason && !/pend|progress|process|queue|init|creat|accept/.test(status)
}

export type B2bBox = { length_cm: number; width_cm: number; height_cm: number; box_count: number }

export type B2bFreightEstimateInput = {
  source_pin: string
  consignee_pin: string
  weight_g: number
  dimensions: B2bBox[]
  payment_mode: "prepaid" | "cod"
  inv_amount: number
  freight_mode: string
  rov_insurance?: boolean
  cod_amount?: number
}

export type B2bManifestInput = {
  /** Our own reference; echoed on the LR as the order id. */
  order_id: string
  pickup_location_name: string
  payment_mode: "prepaid" | "cod"
  cod_amount?: number
  weight_g: number
  /** Leave out to bill our own account. */
  freight_mode?: string
  /** Inline ship-from; wins over `pickup_location_name`. */
  pickup_location_detail?: {
    shipper: string
    address: string
    city: string
    region: string
    pin: string
    phone: string
  }
  rov_insurance?: boolean
  description: string
  dropoff_location: {
    consignee_name: string
    address: string
    city: string
    state: string
    zip: string
    phone: string
    email?: string
  }
  invoices: { inv_num: string; inv_amt: number; ewaybill?: string }[]
  dimensions: B2bBox[]
  billing_address?: Record<string, any>
}

export type B2bManifestResult = {
  job_id: string
  lrnum: string
  master_waybill?: string
  waybills: string[]
  raw: any
}

export class DelhiveryB2bClient {
  private base: string
  private username: string
  private password: string
  private fetch_: FetchLike
  private now: () => number
  private sleep: (ms: number) => Promise<void>
  private pollAttempts: number
  private pollDelayMs: number

  constructor(options: DelhiveryB2bOptions) {
    this.base = options.sandbox ? DEV_BASE : PROD_BASE
    this.username = options.username
    this.password = options.password
    this.fetch_ = options.fetchImpl ?? ((input, init) => fetch(input, init as any))
    this.now = options.now ?? (() => Date.now())
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
    this.pollAttempts = options.manifestPollAttempts ?? 10
    this.pollDelayMs = options.manifestPollDelayMs ?? 1500
  }

  private cacheKey(): string {
    return `${this.base}|${this.username}`
  }

  private async readBody(res: any): Promise<any> {
    const text = await res.text().catch(() => "")
    try {
      return text ? JSON.parse(text) : {}
    } catch {
      return { raw: text }
    }
  }

  /** Log in, or reuse the cached JWT while it is still good. */
  async getToken(force = false): Promise<string> {
    const key = this.cacheKey()
    const cached = tokenCache.get(key)
    if (!force && cached && cached.expiresAt - TOKEN_SKEW_MS > this.now()) {
      return cached.jwt
    }
    const res = await this.fetch_(`${this.base}/ums/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: this.username, password: this.password }),
    })
    const body = await this.readBody(res)
    const jwt = body?.data?.jwt
    if (!res.ok || !jwt) {
      tokenCache.delete(key)
      throw new DelhiveryB2bApiError(
        `Delhivery B2B login failed: ${delhiveryB2bErrorMessage(body, `HTTP ${res.status}`)}`,
        { status: res.status }
      )
    }
    tokenCache.set(key, {
      jwt,
      expiresAt: jwtExpiryMs(jwt) ?? this.now() + TOKEN_FALLBACK_TTL_MS,
    })
    return jwt
  }

  /**
   * One authenticated call. A 401 means the cached JWT died early (password
   * change, logout elsewhere): log in again and retry ONCE.
   */
  private async request(
    method: string,
    path: string,
    opts: { json?: any; form?: FormData; what: string }
  ): Promise<any> {
    const send = async (jwt: string) => {
      const headers: Record<string, string> = { Authorization: `Bearer ${jwt}` }
      let body: any
      if (opts.form) {
        body = opts.form // fetch sets the multipart boundary itself
      } else if (opts.json !== undefined) {
        headers["Content-Type"] = "application/json"
        body = JSON.stringify(opts.json)
      }
      return this.fetch_(`${this.base}${path}`, { method, headers, ...(body ? { body } : {}) })
    }

    let res = await send(await this.getToken())
    if (res.status === 401) {
      res = await send(await this.getToken(true))
    }
    const body = await this.readBody(res)
    if (!res.ok || body?.success === false) {
      throw new DelhiveryB2bApiError(
        `Delhivery B2B ${opts.what} failed: ${delhiveryB2bErrorMessage(body, `HTTP ${res.status}`)}`,
        { status: res.status, raw: body }
      )
    }
    return body
  }

  /** `data.pincode_serviceability_data[]`; an invalid pin is a 400 → throws. */
  async pincodeService(pincode: string): Promise<any> {
    const body = await this.request("GET", `/pincode-service/${encodeURIComponent(pincode)}`, {
      what: "pincode check",
    })
    return body?.data ?? {}
  }

  /** `data: { total, charged_wt, min_charged_wt, price_breakup: {...} }`. */
  async freightEstimate(input: B2bFreightEstimateInput): Promise<any> {
    const body = await this.request("POST", "/freight/estimate", {
      what: "freight estimate",
      json: {
        dimensions: input.dimensions,
        weight_g: input.weight_g,
        source_pin: input.source_pin,
        consignee_pin: input.consignee_pin,
        payment_mode: input.payment_mode,
        inv_amount: input.inv_amount,
        freight_mode: input.freight_mode,
        rov_insurance: input.rov_insurance ?? false,
        ...(input.payment_mode === "cod" ? { cod_amount: input.cod_amount ?? 0 } : {}),
      },
    })
    return body?.data ?? {}
  }

  /** Transit days between two pins: `data.tat`. */
  async transitDays(originPin: string, destinationPin: string): Promise<number | undefined> {
    const body = await this.request(
      "GET",
      `/tat/estimate?origin_pin=${encodeURIComponent(originPin)}&destination_pin=${encodeURIComponent(destinationPin)}`,
      { what: "transit time" }
    )
    const n = Number(body?.data?.tat)
    return Number.isFinite(n) && n > 0 ? n : undefined
  }

  /**
   * Book an LR: a multipart form whose structured parts are Python literals
   * (request CONFIRMED LIVE 2026-12-21), then poll the job until Delhivery
   * hands back the LR number (the successful job's shape is still ASSUMED).
   *
   * 🔴 The job is async. If the LR number has not arrived when polling gives
   * up, the booking may STILL be created on Delhivery's side: the error says
   * so and carries the job id, so nobody books it a second time blind.
   */
  async createManifest(input: B2bManifestInput): Promise<B2bManifestResult> {
    const boxCount = input.dimensions.reduce((s, d) => s + (Number(d.box_count) || 0), 0) || 1
    const form = new FormData()
    // CONFIRMED LIVE 2026-12-21: one of pickup_location_name / _id / _detail.
    // The inline detail names the shipper (us, or the partner sending the
    // goods), so no warehouse has to exist on the B2B account first.
    if (input.pickup_location_detail) {
      form.append("pickup_location_detail", pyLiteral(input.pickup_location_detail))
    } else {
      form.append("pickup_location_name", input.pickup_location_name)
    }
    form.append("payment_mode", input.payment_mode)
    if (input.payment_mode === "cod") form.append("cod_amount", String(input.cod_amount ?? 0))
    form.append("weight", String(input.weight_g))
    // CONFIRMED LIVE 2026-12-21: with NO freight_mode the freight is billed to
    // our account. "fod" / "fop" (pay on delivery / pickup) need a
    // billing_address {name, company, consignor, address, city, state, pin, phone}.
    if (input.freight_mode) form.append("freight_mode", input.freight_mode)
    form.append("rov_insurance", String(input.rov_insurance ?? false))
    form.append("fm_pickup", "true")
    form.append("dropoff_location", pyLiteral(input.dropoff_location))
    form.append(
      "shipment_details",
      pyLiteral([
        {
          order_id: input.order_id,
          box_count: boxCount,
          description: input.description,
          weight: input.weight_g,
          waybills: [],
          master: false,
        },
      ])
    )
    form.append(
      "dimensions",
      pyLiteral(
        input.dimensions.map((d) => ({
          box_count: d.box_count,
          length: d.length_cm,
          width: d.width_cm,
          height: d.height_cm,
        }))
      )
    )
    form.append("invoices", pyLiteral(input.invoices))
    if (input.billing_address) {
      form.append("billing_address", pyLiteral(input.billing_address))
    }

    const created = await this.request("POST", "/manifest", { what: "booking", form })
    const jobId = String(created?.data?.job_id ?? created?.job_id ?? "")
    if (!jobId) {
      throw new DelhiveryB2bApiError(
        "Delhivery B2B accepted the booking but returned no job id. Check Delhivery One before booking again.",
        { raw: created }
      )
    }

    let last: any = null
    for (let attempt = 0; attempt < this.pollAttempts; attempt++) {
      if (attempt > 0) await this.sleep(this.pollDelayMs)
      last = await this.manifestStatus(jobId)
      const lrnum = readLrnum(last)
      if (lrnum) {
        return {
          job_id: jobId,
          lrnum,
          master_waybill: last?.master_waybill ?? last?.master ?? undefined,
          waybills: Array.isArray(last?.waybills) ? last.waybills.map(String) : [],
          raw: last,
        }
      }
      if (manifestJobFailed(last)) {
        throw new DelhiveryB2bApiError(
          `Delhivery B2B refused the booking: ${delhiveryB2bErrorMessage(
            last,
            String(last?.status || "the booking job failed")
          )}`,
          { raw: last }
        )
      }
    }
    throw new DelhiveryB2bApiError(
      `Delhivery B2B has not returned an LR number yet (job ${jobId}). The booking may still go through: check Delhivery One for this job before booking again.`,
      { raw: last }
    )
  }

  /**
   * The manifest job: pending, done with the LR number, or failed with
   * `{ reason, status, job_id }`. Read from `data` when there is one, else
   * from the reply itself, so a failure is never mistaken for "still pending".
   */
  async manifestStatus(jobId: string): Promise<any> {
    const body = await this.request("GET", `/manifest?job_id=${encodeURIComponent(jobId)}`, {
      what: "booking status",
    })
    return body?.data && typeof body.data === "object" ? body.data : (body ?? {})
  }

  async track(lrnum: string): Promise<any> {
    assertLrnum(lrnum, "track")
    const body = await this.request("GET", `/lrn/track?lrnum=${encodeURIComponent(lrnum)}`, {
      what: "tracking",
    })
    return body?.data ?? {}
  }

  /** Label links for an LR. `size`: a4 (default) or one of Delhivery's label sizes. */
  async labelUrls(lrnum: string, size = "a4"): Promise<any> {
    assertLrnum(lrnum, "fetch the label for")
    const body = await this.request(
      "GET",
      `/label/get_urls/${encodeURIComponent(size)}/${encodeURIComponent(lrnum)}`,
      { what: "label" }
    )
    return body?.data ?? body
  }

  async cancel(lrnum: string): Promise<any> {
    assertLrnum(lrnum, "cancel")
    return this.request("DELETE", `/lrn/cancel/${encodeURIComponent(lrnum)}`, {
      what: "cancellation",
    })
  }

  async createPickupRequest(input: {
    client_warehouse: string
    pickup_date: string
    start_time: string
    expected_package_count: number
  }): Promise<any> {
    const body = await this.request("POST", "/pickup_requests", {
      what: "pickup request",
      json: input,
    })
    return body?.data ?? body
  }

  async createWarehouse(input: {
    name: string
    pin_code: string
    city: string
    state: string
    country?: string
    address: string
    contact_person: string
    phone_number: string
    email?: string
  }): Promise<any> {
    return this.request("POST", "/client-warehouse/create/", {
      what: "warehouse registration",
      json: {
        name: input.name,
        pin_code: input.pin_code,
        city: input.city,
        state: input.state,
        country: input.country ?? "India",
        address_details: {
          address: input.address,
          contact_person: input.contact_person,
          phone_number: input.phone_number,
          ...(input.email ? { email: input.email } : {}),
        },
      },
    })
  }
}

/** Delhivery's own rule for an LR number (from its validation error): 9 digits, no leading zero. */
export const isLrnum = (v?: string | null): boolean => /^[1-9][0-9]{8}$/.test(String(v ?? "").trim())

function assertLrnum(lrnum: string, action: string): void {
  if (!isLrnum(lrnum)) {
    throw new DelhiveryB2bApiError(
      `Cannot ${action} "${lrnum}": a Delhivery B2B LR number is 9 digits.`
    )
  }
}

/** The LR number, wherever the job result carries it. */
function readLrnum(data: any): string {
  const candidates = [data?.lrnum, data?.lrn, data?.lr_number, data?.response?.lrnum, data?.response?.lrn]
  const hit = candidates.map((c) => String(c ?? "").trim()).find((c) => isLrnum(c))
  return hit ?? ""
}
