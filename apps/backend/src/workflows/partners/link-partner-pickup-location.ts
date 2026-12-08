import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import type { Link } from "@medusajs/framework/modules-sdk"

import partnerStockLocationLink from "../../links/partner-stock-location"
import { PARTNER_MODULE } from "../../modules/partner"

import {
  PARTNER_LOCATION_ROLE_KEY,
  PICKUP_ONLY_ROLE,
} from "../production-runs/lib/partner-location"

/**
 * #2818 — link a stock location that ALREADY exists to a partner as a
 * pickup-only address.
 *
 * Bhagalpur SHG ships from a second weaving site (Mujahidpur). Its location was
 * created on its own on 2026-12-08 and already registered with Delhivery, but
 * it belonged to no partner, because a second linked location used to make the
 * partner's home warehouse ambiguous and stop their runs completing. A
 * pickup-only location is skipped by that resolver, so it can now be linked.
 *
 * Refuses a location already linked to ANOTHER partner (one address, one
 * owner), and a location already linked to this partner as its home (turning
 * the home warehouse into pickup-only would leave runs nowhere to bank).
 */
export type LinkPartnerPickupLocationInput = { partner_id: string; location_id: string }

const checkPickupLocationStep = createStep(
  "check-partner-pickup-location",
  async (input: LinkPartnerPickupLocationInput, { container }) => {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

    const { data: partners } = await query.graph({
      entity: "partners",
      fields: ["id", "name"],
      filters: { id: input.partner_id },
    })
    if (!partners?.[0]) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Partner ${input.partner_id} not found.`)
    }

    const { data: locations } = await query.graph({
      entity: "stock_location",
      fields: ["id", "name", "metadata"],
      filters: { id: input.location_id },
    })
    const location = locations?.[0]
    if (!location) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Stock location ${input.location_id} not found.`)
    }

    const { data: links } = await query.graph({
      entity: partnerStockLocationLink.entryPoint,
      fields: ["partner_id", "stock_location_id"],
      filters: { stock_location_id: input.location_id },
    })
    const holderIds = Array.from(
      new Set(((links || []) as any[]).map((l) => String(l?.partner_id || "")).filter(Boolean))
    )
    const other = holderIds.find((id) => id !== input.partner_id)
    if (other) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Stock location ${location.name || input.location_id} already belongs to partner ` +
          `${other}. One address, one owner.`
      )
    }
    const alreadyMine = holderIds.includes(input.partner_id)
    const isPickup = (location.metadata as any)?.[PARTNER_LOCATION_ROLE_KEY] === PICKUP_ONLY_ROLE
    if (alreadyMine && !isPickup) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Stock location ${location.name || input.location_id} is already this partner's home ` +
          `warehouse. Making it pickup-only would leave their finished goods nowhere to bank.`
      )
    }

    return new StepResponse({ location, already_linked: alreadyMine })
  }
)

/** Link partner → location unless it already is; dismiss on failure only if we made it. */
const linkPickupLocationStep = createStep(
  "link-partner-pickup-location-row",
  async (
    input: { partner_id: string; location_id: string; already_linked: boolean },
    { container }
  ) => {
    if (input.already_linked) return new StepResponse({ created: false }, null)
    const remoteLink = container.resolve(ContainerRegistrationKeys.LINK) as Link
    await remoteLink.create({
      [PARTNER_MODULE]: { partner_id: input.partner_id },
      [Modules.STOCK_LOCATION]: { stock_location_id: input.location_id },
    })
    return new StepResponse({ created: true }, input)
  },
  async (compensation, { container }) => {
    if (!compensation) return
    const remoteLink = container.resolve(ContainerRegistrationKeys.LINK) as Link
    await remoteLink.dismiss({
      [PARTNER_MODULE]: { partner_id: compensation.partner_id },
      [Modules.STOCK_LOCATION]: { stock_location_id: compensation.location_id },
    })
  }
)

/** Mark the location pickup-only, merging into its metadata; restore on failure. */
const markPickupOnlyStep = createStep(
  "mark-location-pickup-only",
  async (input: { location_id: string; metadata: Record<string, unknown> | null }, { container }) => {
    const service: any = container.resolve(Modules.STOCK_LOCATION)
    const previous = input.metadata ?? null
    await service.updateStockLocations(input.location_id, {
      metadata: { ...(previous ?? {}), [PARTNER_LOCATION_ROLE_KEY]: PICKUP_ONLY_ROLE },
    })
    return new StepResponse({ ok: true }, { location_id: input.location_id, previous })
  },
  async (compensation, { container }) => {
    if (!compensation) return
    const service: any = container.resolve(Modules.STOCK_LOCATION)
    await service.updateStockLocations(compensation.location_id, {
      metadata: compensation.previous ?? {},
    })
  }
)

export const linkPartnerPickupLocationWorkflow = createWorkflow(
  "link-partner-pickup-location",
  (input: LinkPartnerPickupLocationInput) => {
    const checked = checkPickupLocationStep(input)
    markPickupOnlyStep({
      location_id: input.location_id,
      metadata: (checked as any).location.metadata,
    })
    linkPickupLocationStep({
      partner_id: input.partner_id,
      location_id: input.location_id,
      already_linked: (checked as any).already_linked,
    })
    return new WorkflowResponse({ location_id: input.location_id })
  }
)
