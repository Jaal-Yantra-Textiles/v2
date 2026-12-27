/**
 * Carrier-keyed shipping-provider resolver (#31 spike).
 *
 * Given a carrier id (as persisted on `fulfillment.data.carrier`), returns a
 * ShippingProviderClient with credentials sourced from the `SocialPlatform`
 * external-platform store (`category: "shipping"`), decrypted via the
 * encryption module. Falls back to env vars so existing Delhivery flows keep
 * working before any platform record is created.
 *
 * This replaces the `new DelhiveryClient(...)` + `if (carrier === "delhivery")`
 * branching in the partner label/tracking/pickup routes. Those routes will be
 * migrated onto `resolveShippingProvider(req.scope, carrier)` in a follow-up.
 *
 * Credentials are read from `api_config`, preferring the encrypted
 * `<field>_encrypted` blob and falling back to any plaintext (mirrors how the
 * google-ads workflow steps decrypt). The platform is matched by
 * `api_config.provider` / `api_config.provider_type` / name, case-insensitively.
 */
import { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { ENCRYPTION_MODULE } from "../encryption"
import type EncryptionService from "../encryption/service"
import { SOCIALS_MODULE } from "../socials"
import { CarrierId, ShipmentRef, ShipmentResult, ShippingProviderClient } from "./provider-interface"
import { DelhiveryProviderAdapter } from "./delhivery/adapter"
import { isPartnerOwnedPlatform } from "../socials/lib/partner-providers"
import {
  DELHIVERY_NOT_SET_UP,
  delhiveryAccountFromRow,
  onStoreInstance,
  pickPartnerShippingRow,
} from "./partner-shipping-account"
import { ShiprocketClient } from "./shiprocket/client"
import { BlueDartProviderAdapter } from "./bluedart/adapter"
import { DhlUnifiedTrackingClient } from "./dhl-unified-tracking"
import { DtdcProviderAdapter } from "@jytextiles/medusa-plugin-dtdc-shipping/providers/dtdc/adapter"
import { dtdcDescription } from "./dtdc-description"
import { relabelDtdcTracking } from "./dtdc-scan-type"
import { trackDtdcB2b } from "./dtdc-b2b-tracking"
import {
  dtdcB2bWire,
  dtdcB2bWireFetch,
  dtdcRefusalMessage,
  dtdcRefusalText,
  withDtdcB2bWire,
} from "./dtdc-b2b-services"
import { ShipglobalClient } from "./shipglobal/client"
import { StarfleetClient, StarfleetConsignorKyc } from "./starfleet/client"
import { DelhiveryB2bProviderAdapter } from "./delhivery-b2b/adapter"
import { withLaneRouting } from "./lane-router"
import {
  B2bLaneCarrier,
  b2bRoutingEnabled,
  CARRIER_LANE_REF,
  delhiveryB2bConfig,
  dtdcB2bConfig,
  dtdcB2bServiceDef,
} from "./shipment-lane"

/** Carriers `resolveShippingProvider` can return a live client for. */
export const SUPPORTED_CARRIERS: CarrierId[] = [
  "delhivery",
  "shiprocket",
  "bluedart",
  "dtdc",
  "shipglobal",
  "starfleet",
]

/**
 * True when a carrier has a registered ShippingProviderClient. Consumer routes
 * use this to decide whether to drive the carrier API or fall back to stored
 * data (e.g. manual fulfillments with no carrier).
 */
export function isSupportedCarrier(
  carrier?: string | null
): carrier is CarrierId {
  return SUPPORTED_CARRIERS.includes(String(carrier || "").toLowerCase() as CarrierId)
}

/**
 * Reconstruct a ShipmentRef from a fulfillment's persisted `data`. The provider
 * service writes `{ carrier, waybill, ...provider_refs }` flat onto
 * `fulfillment.data`, so Delhivery needs only the waybill while Shiprocket's
 * label/track/cancel need `shipment_id` / `sr_order_id`. This collects both.
 */
export function shipmentRefFromFulfillment(
  data?: Record<string, any> | null
): ShipmentRef {
  const d = data || {}
  const awb = d.waybill || d.tracking_number || d.awb || undefined
  return {
    awb,
    provider_refs: {
      waybill: awb,
      shipment_id: d.shipment_id,
      sr_order_id: d.sr_order_id,
      // #2949: which account booked it (B2B bookings only), when a row holds
      // it flat rather than under provider_refs.
      ...(d[CARRIER_LANE_REF] ? { [CARRIER_LANE_REF]: d[CARRIER_LANE_REF] } : {}),
      ...(d.provider_refs || {}),
    },
  }
}

/**
 * #2949 — the B2B account's client for a carrier, or why there is none.
 *
 * Env only (`DTDC_B2B_*`, `DELHIVERY_B2B_*`): a B2B account is never read from
 * the B2C platform record and never borrows the B2C key, token or (#3027)
 * customer code: DTDC B2B needs `DTDC_B2B_API_KEY` AND `DTDC_B2B_CUSTOMER_CODE`.
 * `*_B2B_STUB=1` swaps in the deterministic transport, so tests and local runs
 * cannot book a real consignment.
 */
export function resolveB2bProvider(
  carrier: B2bLaneCarrier,
  env: Record<string, string | undefined> = process.env
): { provider: ShippingProviderClient | null; reason?: string; service?: string } {
  if (carrier === "dtdc") {
    const cfg = dtdcB2bConfig(env)
    if (!cfg.ok) return { provider: null, reason: cfg.reason }
    const b2bStubFetch =
      env.DTDC_B2B_STUB === "1"
        ? require("./dtdc-b2b-stub-fetch").createDtdcB2bStubFetch()
        : undefined
    const dtdc = new DtdcProviderAdapter({
      customer_code: cfg.customer_code,
      api_key: cfg.api_key,
      sandbox: cfg.sandbox,
      tracking_username: cfg.tracking_username,
      tracking_password: cfg.tracking_password,
      tracking_access_token: cfg.tracking_access_token,
      // A service the published plugin knows; the real one goes on the wire below.
      default_service_type: dtdcB2bServiceDef(null, cfg.service_type).plugin_service,
      default_commodity_id: env.DTDC_DEFAULT_COMMODITY_ID,
      // The booking call is rewritten on the way out: the live host wants
      // "GROUND EXPRESS" with a space, and the plugin has no PREMIUM.
      fetchImpl: dtdcB2bWireFetch(b2bStubFetch),
    } as any) as unknown as ShippingProviderClient
    // #3027: the tracking login the plugin uses answers "Not Authorized" for a
    // B2B waybill. The booking host tracks it, with the B2B key.
    dtdc.track = (ref) =>
      trackDtdcB2b(ref, { api_key: cfg.api_key, sandbox: cfg.sandbox, fetchImpl: b2bStubFetch })
    const createShipment = dtdc.createShipment.bind(dtdc)
    dtdc.createShipment = async (input) => {
      // One of the three B2B services: the one chosen, else the default.
      // Never a `B2C ...` service on the B2B account.
      const def = dtdcB2bServiceDef(input.preferred_courier_id, cfg.service_type)
      const wire = dtdcB2bWire(def, cfg.sandbox)
      // These exist on Delhivery B2B only. Dropping them without a word would
      // leave a parcel "insured" that is not.
      const notOnDtdc = [
        input.freight_mode ? "freight paid by the consignee or at pickup" : "",
        input.insurance === true ? "insurance" : "",
      ].filter(Boolean)
      if (notOnDtdc.length) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `DTDC B2B: ${notOnDtdc.join(", ")} cannot be booked on DTDC from here; it is a Delhivery B2B option. Nothing was booked.`
        )
      }
      try {
        const result = await withDtdcB2bWire<ShipmentResult>(wire, () =>
          createShipment({
            ...input,
            // #3027: goods leaving a partner's own place go out in the
            // partner's name, not the location's company or handle. It is
            // sent as the booking's origin name (not yet checked on a printed
            // label). `shipper_name` is only set when exactly one partner
            // owns the ship-from.
            ...(input.from && String(input.shipper_name ?? "").trim()
              ? { from: { ...input.from, name: String(input.shipper_name).trim() } }
              : {}),
            preferred_courier_id: def.plugin_service,
            product_description: dtdcDescription(input),
          })
        )
        return {
          ...result,
          provider_refs: { ...(result.provider_refs || {}), service_type: def.service },
        }
      } catch (e: any) {
        // Say what DTDC refused, and stop. No quiet move to another service.
        const plain = dtdcRefusalMessage(dtdcRefusalText(e), {
          account: "b2b",
          service: def.service,
          from_pincode: input.from?.pincode,
          to_pincode: input.to?.pincode,
        })
        if (plain) throw new MedusaError(MedusaError.Types.INVALID_DATA, plain)
        throw e
      }
    }
    return { provider: dtdc, service: cfg.service_type }
  }

  const cfg = delhiveryB2bConfig(env)
  if (!cfg.ok) return { provider: null, reason: cfg.reason }
  return {
    provider: new DelhiveryB2bProviderAdapter({
      username: cfg.username,
      password: cfg.password,
      sandbox: cfg.sandbox,
      freight_mode: cfg.freight_mode,
      label_size: cfg.label_size,
      fetchImpl:
        env.DELHIVERY_B2B_STUB === "1"
          ? require("./delhivery-b2b/stub-fetch").createDelhiveryB2bStubFetch()
          : undefined,
    }),
  }
}

/**
 * Wrap a carrier's B2C client with weight-based account routing. With routing
 * off and no B2B account, the B2C client is returned as it is: nothing about
 * today's behaviour changes until someone sets the B2B vars.
 */
function laneRouted(
  carrier: B2bLaneCarrier,
  label: string,
  b2c: ShippingProviderClient
): ShippingProviderClient {
  const routingEnabled = b2bRoutingEnabled()
  const b2b = resolveB2bProvider(carrier)
  if (!routingEnabled && !b2b.provider) return b2c
  return withLaneRouting(b2c, {
    label,
    b2b: b2b.provider,
    b2bUnavailableReason: b2b.reason,
    routingEnabled,
  })
}

/** Decrypt a `<field>` from an api_config, preferring the encrypted blob. */
function readSecret(
  apiConfig: Record<string, any>,
  field: string,
  encryption?: EncryptionService
): string | undefined {
  const enc = apiConfig?.[`${field}_encrypted`]
  if (enc && encryption) {
    try {
      return encryption.decrypt(enc)
    } catch {
      /* fall through to plaintext */
    }
  }
  const plain = apiConfig?.[field]
  return typeof plain === "string" && plain.length ? plain : undefined
}

/**
 * Pick the shipping row a carrier's credentials come from (#343):
 *  - on JYT: JYT's own rows only. A partner-owned row (`metadata.partner_id`)
 *    is never used for JYT's own bookings.
 *  - on a dedicated instance: for Delhivery, the partner's own row only.
 *    Other carriers keep today's lookup (the instance holds no JYT rows).
 * Exported for the unit test.
 */
export function pickShippingPlatform(
  platforms: any[] | null | undefined,
  carrier: string,
  env: Record<string, string | undefined> = process.env
): Record<string, any> | null {
  if (onStoreInstance(env) && carrier === "delhivery") {
    return pickPartnerShippingRow(platforms, carrier)
  }
  const candidates = onStoreInstance(env)
    ? platforms || []
    : (platforms || []).filter((p: any) => !isPartnerOwnedPlatform(p))
  const match = candidates.find((p: any) => {
    const cfg = (p.api_config as Record<string, any>) || {}
    const type = String(cfg.provider_type || cfg.provider || p.name || "").toLowerCase()
    return type === carrier || type.includes(carrier)
  })
  return match || null
}

/** Find the active shipping platform record for a carrier, if one exists. */
async function findShippingPlatform(
  container: MedusaContainer,
  carrier: string
): Promise<Record<string, any> | null> {
  try {
    const socials = container.resolve(SOCIALS_MODULE) as any
    const platforms = await socials.listSocialPlatforms({
      category: "shipping",
      status: "active",
    })
    return pickShippingPlatform(platforms, carrier)
  } catch {
    // socials module unavailable — caller falls back to env vars
    return null
  }
}

/**
 * Resolve a ShippingProviderClient for the given carrier. Prefers an admin-
 * configured external-platform record; falls back to env vars.
 */
export async function resolveShippingProvider(
  container: MedusaContainer,
  carrier: CarrierId | string
): Promise<ShippingProviderClient> {
  const id = String(carrier || "").toLowerCase()
  let encryption: EncryptionService | undefined
  try {
    encryption = container.resolve(ENCRYPTION_MODULE) as EncryptionService
  } catch {
    encryption = undefined
  }

  const platform = await findShippingPlatform(container, id)
  const cfg = (platform?.api_config as Record<string, any>) || {}

  if (id === "delhivery" && onStoreInstance()) {
    // #343: a dedicated instance books on the partner's own Delhivery account
    // only. No env token, no JYT row, no B2B lane (that is JYT's account).
    const account = await delhiveryAccountFromRow(
      platform,
      encryption ? (enc) => encryption!.decrypt(enc) : undefined
    )
    if (!account) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, DELHIVERY_NOT_SET_UP)
    }
    return new DelhiveryProviderAdapter({
      api_token: account.api_token,
      sandbox: account.sandbox,
      fetchImpl:
        process.env.DELHIVERY_STUB === "1"
          ? require("./delhivery/stub-fetch").createDelhiveryStubFetch()
          : undefined,
    })
  }

  if (id === "delhivery") {
    const apiToken =
      readSecret(cfg, "api_key", encryption) ||
      readSecret(cfg, "api_token", encryption) ||
      readSecret(cfg, "access_token", encryption) ||
      process.env.DELHIVERY_API_TOKEN
    if (!apiToken) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        "Delhivery credentials not configured (no shipping platform record or DELHIVERY_API_TOKEN)"
      )
    }
    const sandbox =
      (cfg.mode ? cfg.mode === "test" : undefined) ??
      process.env.DELHIVERY_SANDBOX === "true"
    // Tests/CI inject a deterministic transport (DELHIVERY_STUB=1) — Delhivery
    // has no usable sandbox, so a live create would mint a billable waybill.
    return laneRouted(
      "delhivery",
      "Delhivery",
      new DelhiveryProviderAdapter({
        api_token: apiToken,
        sandbox,
        fetchImpl:
          process.env.DELHIVERY_STUB === "1"
            ? require("./delhivery/stub-fetch").createDelhiveryStubFetch()
            : undefined,
      })
    )
  }

  if (id === "shiprocket") {
    const email =
      cfg.email || cfg.username || process.env.SHIPROCKET_EMAIL
    const password =
      readSecret(cfg, "password", encryption) ||
      process.env.SHIPROCKET_PASSWORD ||
      process.env.SHIPROCKET_API_PASSWORD
    if (!email || !password) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        "Shiprocket credentials not configured (no shipping platform record or SHIPROCKET_EMAIL + SHIPROCKET_API_PASSWORD/SHIPROCKET_PASSWORD)"
      )
    }
    // Tests/CI inject a deterministic transport (SHIPROCKET_STUB=1) so the
    // in-process server never calls the real API — patching global.fetch isn't
    // reliable across the test↔server boundary (#647). Inert otherwise.
    const fetchImpl =
      process.env.SHIPROCKET_STUB === "1"
        ? require("./shiprocket/stub-fetch").createShiprocketStubFetch()
        : undefined

    return new ShiprocketClient({
      email,
      password,
      pickup_location:
        cfg.pickup_location || process.env.SHIPROCKET_PICKUP_LOCATION,
      fetchImpl,
    })
  }

  if (id === "bluedart") {
    // Two-layer credentials: the gateway pair mints the JWT, the shipping
    // account travels in the request body. BOTH are required — a valid JWT with
    // a wrong LicenceKey fails deep inside the call with "UnauthorizedUser".
    const clientId =
      readSecret(cfg, "client_id", encryption) || process.env.BLUE_DART_CLIENT_ID
    const clientSecret =
      readSecret(cfg, "client_secret", encryption) ||
      process.env.BLUE_DART_CLIENT_SECRET
    const loginId =
      readSecret(cfg, "login_id", encryption) || process.env.BLUE_DART_LOGIN_ID
    const licenceKey =
      readSecret(cfg, "licence_key", encryption) ||
      process.env.BLUE_DART_LICENCE_KEY
    const customerCode =
      cfg.customer_code || process.env.BLUE_DART_CUSTOMER_CODE

    const missing = [
      !clientId && "BLUE_DART_CLIENT_ID",
      !clientSecret && "BLUE_DART_CLIENT_SECRET",
      !loginId && "BLUE_DART_LOGIN_ID",
      !licenceKey && "BLUE_DART_LICENCE_KEY",
      !customerCode && "BLUE_DART_CUSTOMER_CODE",
    ].filter(Boolean)
    if (missing.length) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `Blue Dart credentials not configured (missing ${missing.join(", ")})`
      )
    }

    // Tracking goes through DHL's unified API when a key is available — Blue
    // Dart's own tracking endpoint needs a licence key we don't hold. The
    // gateway client id doubles as the DHL-API-Key.
    const trackingKey =
      readSecret(cfg, "dhl_tracking_api_key", encryption) ||
      process.env.DHL_UNIFIED_TRACKING_API_KEY ||
      clientId

    return new BlueDartProviderAdapter(
      {
        client_id: clientId!,
        client_secret: clientSecret!,
        login_id: loginId!,
        licence_key: licenceKey!,
        customer_code: customerCode!,
        api_type: cfg.api_type || process.env.BLUE_DART_API_TYPE,
        version: cfg.version || process.env.BLUE_DART_VERSION,
        origin_area: cfg.origin_area || process.env.BLUE_DART_ORIGIN_AREA,
        tracking_licence_key: process.env.BLUE_DART_TRACKING_LICENCE_KEY,
        // ⚠️ Blue Dart's sandbox issues SEPARATE shipping credentials — the
        // production LoginID does NOT work against it ("RequestAuthenticationFailed").
        // So sandbox mode is only meaningful with sandbox creds configured too.
        sandbox:
          (cfg.mode ? cfg.mode === "test" : undefined) ??
          process.env.BLUE_DART_SANDBOX === "true",
      },
      trackingKey
        ? new DhlUnifiedTrackingClient({ api_key: trackingKey })
        : undefined
    )
  }

  if (id === "dtdc") {
    // Two API surfaces with SEPARATE auth, but both are env/plaintext — DTDC
    // issues the customer_code + api-key pair for booking, and a
    // username/password (or a pre-minted X-Access-Token) for tracking.
    const customerCode =
      cfg.customer_code || process.env.DTDC_CUSTOMER_CODE
    const apiKey =
      readSecret(cfg, "api_key", encryption) || process.env.DTDC_API_KEY
    if (!customerCode || !apiKey) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        "DTDC credentials not configured (no shipping platform record or DTDC_CUSTOMER_CODE + DTDC_API_KEY)"
      )
    }
    const dtdc = new DtdcProviderAdapter({
      customer_code: customerCode!,
      api_key: apiKey!,
      sandbox:
        (cfg.mode ? cfg.mode === "test" : undefined) ??
        process.env.DTDC_SANDBOX === "true",
      tracking_username:
        cfg.tracking_username || process.env.DTDC_TRACKING_USERNAME,
      tracking_password:
        readSecret(cfg, "tracking_password", encryption) ||
        process.env.DTDC_TRACKING_PASSWORD,
      tracking_access_token:
        readSecret(cfg, "tracking_access_token", encryption) ||
        process.env.DTDC_TRACKING_ACCESS_TOKEN,
      default_service_type:
        (cfg.default_service_type as any) ||
        process.env.DTDC_DEFAULT_SERVICE_TYPE,
    } as any) as unknown as ShippingProviderClient
    // The published plugin labels "Pickup Awaited" / "Not Picked" as picked up
    // and "Not Delivered" as delivered. Re-label its events (dtdc-scan-type.ts).
    const trackRetail = dtdc.track.bind(dtdc)
    dtdc.track = async (ref) => relabelDtdcTracking(await trackRetail(ref))
    // The plugin joins every item name into the description, and DTDC refuses
    // one of 250+ characters — so cap it here, for every DTDC caller.
    const createShipment = dtdc.createShipment.bind(dtdc)
    dtdc.createShipment = async (input) => {
      try {
        return await createShipment({ ...input, product_description: dtdcDescription(input) })
      } catch (e: any) {
        // The retail account is a prepaid wallet, and refuses services it does
        // not have: say so in plain words (#2949).
        const plain = dtdcRefusalMessage(dtdcRefusalText(e), {
          account: "retail",
          service: input.preferred_courier_id == null ? null : String(input.preferred_courier_id),
          from_pincode: input.from?.pincode,
          to_pincode: input.to?.pincode,
        })
        if (plain) throw new MedusaError(MedusaError.Types.INVALID_DATA, plain)
        throw e
      }
    }
    return laneRouted("dtdc", "DTDC", dtdc)
  }

  if (id === "shipglobal") {
    // Cross-border courier (India → international), HTTP Basic auth. The
    // username is the account email, the password is issued by ShipGlobal.
    const username =
      cfg.username || cfg.email || process.env.SHIPGLOBAL_USERNAME
    const password =
      readSecret(cfg, "password", encryption) || process.env.SHIPGLOBAL_PASSWORD
    if (!username || !password) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        "ShipGlobal credentials not configured (no shipping platform record or SHIPGLOBAL_USERNAME + SHIPGLOBAL_PASSWORD)"
      )
    }
    // Tests/CI inject a deterministic transport (SHIPGLOBAL_STUB=1) — ShipGlobal
    // has no usable sandbox, so a live create would mint a billable waybill.
    const fetchImpl =
      process.env.SHIPGLOBAL_STUB === "1"
        ? require("./shipglobal/stub-fetch").createShipglobalStubFetch()
        : undefined
    return new ShipglobalClient({
      username: username!,
      password: password!,
      service: cfg.service || process.env.SHIPGLOBAL_SERVICE,
      fetchImpl,
    })
  }

  if (id === "starfleet") {
    // Delhivery International ("StarFleet") — OAuth2 password grant. Cross-border
    // only; the pickup warehouse is env-specific (a prod warehouse does not exist
    // in staging). See apps/docs/notes/STARFLEET_API.md.
    const username = cfg.username || cfg.email || process.env.STARFLEET_USERNAME
    const password =
      readSecret(cfg, "password", encryption) || process.env.STARFLEET_PASSWORD
    const clientId = cfg.client_id || process.env.STARFLEET_CLIENT_ID
    const clientSecret =
      readSecret(cfg, "client_secret", encryption) ||
      process.env.STARFLEET_CLIENT_SECRET
    if (!username || !password || !clientId || !clientSecret) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        "Delhivery International (StarFleet) credentials not configured (no shipping platform record or STARFLEET_USERNAME + STARFLEET_PASSWORD + STARFLEET_CLIENT_ID + STARFLEET_CLIENT_SECRET)"
      )
    }

    const consignorKyc: StarfleetConsignorKyc = {
      document_id: cfg.document_id,
      document_type: cfg.document_type,
      iec: cfg.iec,
      pan: readSecret(cfg, "pan", encryption),
      gstin: readSecret(cfg, "gstin", encryption),
      bank_ad_code: cfg.bank_ad_code,
      bank_ifsc: cfg.bank_ifsc,
      bank_ac: readSecret(cfg, "bank_ac", encryption),
    }

    const fetchImpl =
      process.env.STARFLEET_STUB === "1"
        ? require("./starfleet/stub-fetch").createStarfleetStubFetch()
        : undefined

    return new StarfleetClient({
      username: username!,
      password: password!,
      client_id: clientId!,
      client_secret: clientSecret!,
      client_name: cfg.client_name || process.env.STARFLEET_CLIENT_NAME,
      service_type: cfg.service_type || process.env.STARFLEET_SERVICE_TYPE,
      pickup_warehouse_id:
        cfg.pickup_warehouse_id || process.env.STARFLEET_PICKUP_WAREHOUSE_ID,
      consignor_kyc: consignorKyc,
      fetchImpl,
    })
  }

  throw new MedusaError(
    MedusaError.Types.INVALID_DATA,
    `No shipping provider registered for carrier "${carrier}"`
  )
}
