/**
 * #2949 — which rails a parcel goes on: retail (B2C) or B2B.
 *
 * Founder rules:
 *  - 2026-12-20: a shipment whose chargeable weight (the higher of actual and
 *    volumetric) is ABOVE 10 kg is a B2B shipment. At or below 10 kg it stays
 *    on today's B2C rails.
 *  - 2026-12-21: a shipment FOR AN INVENTORY ORDER is B2B whatever it weighs.
 *  - 2026-12-24: a PRODUCTION RUN's goods transfer ("Send onwards") is B2B
 *    whatever it weighs ("apply b2b on runs regardless of weight").
 *
 * This is the ONE place that decision is made. Rating and booking both call
 * `laneForShipment` with the same weight and box, so a quote and its booking
 * can never land on different accounts.
 *
 * Also here: reading the two B2B accounts from env. A B2B account is separate
 * from the B2C one (its own customer code, key and login). When it is missing
 * the answer is "not available, and why" - never the B2C account.
 */
import {
  DTDC_B2B_DEFAULT_COURIER_ID,
  DTDC_B2B_SERVICES,
  DtdcB2bServiceDef,
  dtdcB2bServiceByName,
} from "./dtdc-b2b-services"

import { b2bThresholdKg, chargeableKg, shipmentLane, volumetricKg } from "../../lib/carrier-rates"
import type { Dimensions, ShipmentKind } from "./provider-interface"

export type ShipmentLane = "b2c" | "b2b"

type Env = Record<string, string | undefined>

/** Carriers that have a separate B2B account. Everything else has one lane. */
export const B2B_LANE_CARRIERS = ["dtdc", "delhivery"] as const
export type B2bLaneCarrier = (typeof B2B_LANE_CARRIERS)[number]

/** Stamped on `provider_refs` of a B2B booking, so label/track/cancel find the account. */
export const CARRIER_LANE_REF = "carrier_lane"

/** cm³ per kg. The usual courier divisor; override with CARRIER_VOLUMETRIC_DIVISOR. */
export const DEFAULT_VOLUMETRIC_DIVISOR = 5000

export const volumetricDivisor = (env: Env = process.env): number => {
  const n = Number(env.CARRIER_VOLUMETRIC_DIVISOR)
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_VOLUMETRIC_DIVISOR
}

export type ShipmentLaneInfo = {
  lane: ShipmentLane
  /**
   * What decided it. `inventory_order` / `production_run_transfer`: that kind
   * of parcel always goes B2B, whatever it weighs. `weight`: the 10 kg rule.
   */
  decided_by: "weight" | ShipmentKind
  actual_kg: number
  volumetric_kg: number
  /** max(actual, volumetric), rounded to 10 g. */
  chargeable_kg: number
  threshold_kg: number
}

/**
 * `ShipmentKind`: what the parcel is for, when that matters to the lane.
 * Inventory orders (founder, 2026-12-21) and production-run goods transfers
 * (founder, 2026-12-24) are B2B whatever they weigh. Everything else (order
 * labels, retail, material transfers) leaves it unset and goes by weight.
 */
export type { ShipmentKind }

/** The kinds that put a parcel on the B2B lane whatever it weighs. */
export const ALWAYS_B2B_KINDS: readonly ShipmentKind[] = [
  "inventory_order",
  "production_run_transfer",
]

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * PURE. The lane for one parcel.
 *
 * A box needs all three sides; a partial box has no volume and is ignored
 * (the lane is then decided on actual weight alone).
 */
export function laneForShipment(
  input: {
    weight_grams?: number | null
    dimensions_cm?: Partial<Dimensions> | null
    shipment_kind?: ShipmentKind | null
  },
  env: Env = process.env
): ShipmentLaneInfo {
  const info = laneByWeight(input, env)
  const kind = input.shipment_kind
  return kind && ALWAYS_B2B_KINDS.includes(kind)
    ? { ...info, lane: "b2b", decided_by: kind }
    : info
}

/**
 * The courier ids the B2B rate rows carry, and the carrier each one books on.
 * A screen that lists rate rows and books the chosen `courier_id` needs no
 * other knowledge to end up on the right carrier.
 */
export const B2B_COURIER_IDS: Record<string, B2bLaneCarrier> = {
  delhivery_b2b: "delhivery",
  // The account's default service, then one id per bookable service.
  [DTDC_B2B_DEFAULT_COURIER_ID]: "dtdc",
  ...Object.fromEntries(DTDC_B2B_SERVICES.map((s) => [s.courier_id, "dtdc" as const])),
}

/** PURE. The carrier behind a B2B rate row's `courier_id`, or null. */
export const carrierForB2bCourierId = (id?: string | number | null): B2bLaneCarrier | null =>
  B2B_COURIER_IDS[String(id ?? "").trim().toLowerCase()] ?? null

function laneByWeight(
  input: { weight_grams?: number | null; dimensions_cm?: Partial<Dimensions> | null },
  env: Env
): ShipmentLaneInfo {
  const actualKg = Math.max(Number(input.weight_grams) || 0, 0) / 1000
  const d = input.dimensions_cm
  const length = Number(d?.length) || 0
  const width = Number(d?.width) || 0
  const height = Number(d?.height) || 0
  const boxes =
    length > 0 && width > 0 && height > 0
      ? [{ length_cm: length, width_cm: width, height_cm: height }]
      : []
  const divisor = volumetricDivisor(env)
  const threshold = b2bThresholdKg(env)
  const chargeable = chargeableKg(actualKg, boxes, divisor)
  return {
    lane: shipmentLane(chargeable, threshold),
    decided_by: "weight",
    actual_kg: round2(actualKg),
    volumetric_kg: round2(volumetricKg(boxes, divisor)),
    chargeable_kg: chargeable,
    threshold_kg: threshold,
  }
}

export const isB2bLaneCarrier = (carrier?: string | null): carrier is B2bLaneCarrier =>
  (B2B_LANE_CARRIERS as readonly string[]).includes(String(carrier || "").trim().toLowerCase())

/**
 * Is weight-based routing switched on? OFF by default: until
 * CARRIER_B2B_ROUTING=1, DTDC and Delhivery book exactly as they do today.
 * (#2949: "prove it on one real >10 kg order before making it the default".)
 */
export const b2bRoutingEnabled = (env: Env = process.env): boolean => {
  const v = String(env.CARRIER_B2B_ROUTING || "").trim().toLowerCase()
  return v === "1" || v === "true"
}

const has = (v?: string) => typeof v === "string" && v.trim().length > 0

// ─── DTDC B2B account ─────────────────────────────────────────────────────────

/** The cheaper surface service (founder's choice, 2026-12-21). */
export const DTDC_B2B_DEFAULT_SERVICE = DTDC_B2B_SERVICES[0].service

export type DtdcB2bConfig =
  | {
      ok: true
      customer_code: string
      api_key: string
      service_type: string
      tracking_username?: string
      tracking_password?: string
      tracking_access_token?: string
      sandbox: boolean
    }
  | { ok: false; reason: string }

/**
 * The DTDC B2B account from env, or the reason it cannot be used.
 *
 * 🔴 #3027: the customer code is `DTDC_B2B_CUSTOMER_CODE` and nothing else.
 * It used to fall back to the retail `DTDC_CUSTOMER_CODE`. CONFIRMED LIVE
 * 2026-12-23: with a code that does not belong to the B2B key, DTDC answers a
 * booking `WRONG_INPUT / UNAUTHORIZED` (HTTP 200), while label, track and
 * cancel still work, so the mistake only shows when someone books. Without
 * its own code there is now no B2B account, and the reason says which
 * variable to set. 🔴 The KEY is never shared either: without
 * `DTDC_B2B_API_KEY` there is no B2B account.
 */
export function dtdcB2bConfig(env: Env = process.env): DtdcB2bConfig {
  const customerCode = has(env.DTDC_B2B_CUSTOMER_CODE) ? env.DTDC_B2B_CUSTOMER_CODE!.trim() : ""
  const missing = [
    !has(env.DTDC_B2B_API_KEY) && "DTDC_B2B_API_KEY",
    !customerCode && "DTDC_B2B_CUSTOMER_CODE",
  ].filter(Boolean)
  if (missing.length) {
    return {
      ok: false,
      reason:
        `The DTDC B2B account is not set up (missing ${missing.join(", ")}).` +
        (!customerCode
          ? " The B2B key books only under its own customer code, so the retail DTDC_CUSTOMER_CODE is not used in its place."
          : ""),
    }
  }
  const rawService = has(env.DTDC_B2B_SERVICE_TYPE)
    ? env.DTDC_B2B_SERVICE_TYPE!.trim()
    : DTDC_B2B_DEFAULT_SERVICE
  // Only the three services the B2B account books (confirmed live). The DTDC
  // client replaces a service it does not know with PRIORITY (air): refuse
  // here instead, so a typo cannot put 30 kg on a plane.
  const service = dtdcB2bServiceByName(rawService)?.service
  if (!service) {
    return {
      ok: false,
      reason: `DTDC_B2B_SERVICE_TYPE "${rawService}" is not a service the DTDC B2B account books. Use one of: ${DTDC_B2B_SERVICES.map(
        (s) => s.service
      ).join(", ")}.`,
    }
  }
  return {
    ok: true,
    customer_code: customerCode,
    api_key: env.DTDC_B2B_API_KEY!.trim(),
    service_type: service,
    // #3027: B2B waybills are tracked with the B2B key on the booking host
    // (dtdc-b2b-tracking.ts); this login answers "Not Authorized" for them.
    // Still handed to the client, which wants one; nothing B2B reads it.
    tracking_username: env.DTDC_B2B_TRACKING_USERNAME || env.DTDC_TRACKING_USERNAME,
    tracking_password: env.DTDC_B2B_TRACKING_PASSWORD || env.DTDC_TRACKING_PASSWORD,
    tracking_access_token:
      env.DTDC_B2B_TRACKING_ACCESS_TOKEN || env.DTDC_TRACKING_ACCESS_TOKEN,
    sandbox: env.DTDC_B2B_SANDBOX === "true",
  }
}

/**
 * PURE. The DTDC service a B2B booking goes on: one of the three the account
 * books, when someone chose one (by name or by its rate-row id); otherwise the
 * configured default. A `B2C ...` service (the inventory default) belongs to
 * the retail account, and anything else the B2B account refuses, so both go
 * on the default.
 */
export function dtdcB2bServiceDef(
  preferred: string | number | null | undefined,
  configured: string
): DtdcB2bServiceDef {
  return (
    dtdcB2bServiceByName(preferred) ?? dtdcB2bServiceByName(configured) ?? DTDC_B2B_SERVICES[0]
  )
}

/** PURE. Its stable name (`GROUND_EXPRESS`, `PRIORITY`, `PREMIUM`). */
export function dtdcB2bService(
  preferred: string | number | null | undefined,
  configured: string
): string {
  return dtdcB2bServiceDef(preferred, configured).service
}

// ─── Delhivery B2B (LTL) account ──────────────────────────────────────────────

export type DelhiveryB2bConfig =
  | {
      ok: true
      username: string
      password: string
      sandbox: boolean
      freight_mode: string
      label_size: string
    }
  | { ok: false; reason: string }

export function delhiveryB2bConfig(env: Env = process.env): DelhiveryB2bConfig {
  const missing = [
    !has(env.DELHIVERY_B2B_USERNAME) && "DELHIVERY_B2B_USERNAME",
    !has(env.DELHIVERY_B2B_PASSWORD) && "DELHIVERY_B2B_PASSWORD",
  ].filter(Boolean)
  if (missing.length) {
    return {
      ok: false,
      reason: `The Delhivery B2B account is not set up (missing ${missing.join(", ")}).`,
    }
  }
  return {
    ok: true,
    username: env.DELHIVERY_B2B_USERNAME!.trim(),
    password: env.DELHIVERY_B2B_PASSWORD!,
    sandbox: env.DELHIVERY_B2B_SANDBOX === "true",
    // The live account refuses "fop" ("not allowed for B2B"); "fod" quotes.
    freight_mode: has(env.DELHIVERY_B2B_FREIGHT_MODE)
      ? env.DELHIVERY_B2B_FREIGHT_MODE!.trim().toLowerCase()
      : "fod",
    label_size: has(env.DELHIVERY_B2B_LABEL_SIZE)
      ? env.DELHIVERY_B2B_LABEL_SIZE!.trim().toLowerCase()
      : "a4",
  }
}
