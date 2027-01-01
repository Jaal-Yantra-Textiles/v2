/**
 * #2608 S1 — what a quote brief shows: options, the partners per step with
 * their sample photos, and an ESTIMATE built from live rates.
 *
 * 🔑 An estimate is not a price. Every figure here is labelled as one, rates
 * are read live (never frozen onto the brief), and a step without a rate says
 * "we'll confirm" rather than contributing ₹0. A step nobody can do says
 * "we're exploring partners" and is still shown.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { PARTNER_CAPABILITY_MODULE } from "../../partner_capability"
import { isSellable } from "../../partner_capability/lib/rate-kind"
import { getTechnique } from "../../partner_capability/lib/techniques"
import { attachCapabilityMedia } from "../../../workflows/partner/capability-media"
import { fetchExchangeRate } from "../../../lib/fx/exchange-rate"
import { loadPartnerProfile } from "../../../api/store/custom/partners/profile-lib/load-profile"
import { priceVersion } from "./auto-quote-rules"
import { optionMargin } from "./brief-margin"
import { fibreView, loadFibreMaterials } from "./brief-fibre"
import { askedQuestions, buildBriefOrder, estimateFromOrder, pieceCount, readPart, type BriefPartLike } from "./brief-parts"
import { timelineOption } from "./brief-timeline"
import { houseStorefrontOrigin } from "./quote-link"
import { producerStorefrontUrl } from "./quote-producer"
import { jytStorefrontLink } from "../../../lib/jyt-storefront-link"

const STALE_AFTER_DAYS = 180

export const ESTIMATE_DISCLAIMER =
  "Estimates only, from the workshops' recent rates. Not a confirmed price: we confirm every figure before you pay anything."

export type RateLike = {
  id: string
  unit: string
  currency_code: string
  price_low: number
  price_high: number | null
  setup_fee: number | null
  min_qty: number | null
  max_qty: number | null
  lead_days: number | null
  status: string
  observed_at: string | Date
}

export type ChoiceEstimate = {
  /** Per piece, in the rate's currency. */
  low: number
  high: number
  currency_code: string
  unit: string
  qty_per_piece: number
  setup_fee: number | null
  lead_days: number | null
  /** `confirmed` rate vs a `proposed` one nobody has checked yet. */
  rate_confirmed: boolean
  stale: boolean
}

/** One choice's per-piece estimate, or null when it has no usable rate. */
export const estimateChoice = (
  rate: RateLike | null | undefined,
  qtyPerPiece: number | null | undefined,
  now: Date = new Date()
): ChoiceEstimate | null => {
  if (!rate) return null
  const low = Number(rate.price_low)
  if (!Number.isFinite(low)) return null
  // `??`, not `||`: a 0 is a real number here and must not become 1.
  const q = qtyPerPiece != null && Number(qtyPerPiece) > 0 ? Number(qtyPerPiece) : 1
  const high = rate.price_high != null ? Number(rate.price_high) : low
  return {
    low: round2(low * q),
    high: round2(high * q),
    currency_code: String(rate.currency_code).toLowerCase(),
    unit: rate.unit,
    qty_per_piece: q,
    setup_fee: rate.setup_fee != null ? Number(rate.setup_fee) : null,
    lead_days: rate.lead_days ?? null,
    rate_confirmed: rate.status === "confirmed",
    stale: now.getTime() - new Date(rate.observed_at).getTime() > STALE_AFTER_DAYS * 86_400_000,
  }
}

export type StepForEstimate = {
  label: string
  /** Charged once for the order (a dye lot per colour), not once per piece. */
  per_order?: boolean
  selected_choice_id: string | null
  choices: { id: string; estimate: ChoiceEstimate | null }[]
}

export type OptionEstimate = {
  currency_code: string
  per_piece_low: number
  per_piece_high: number
  /** One-time setup fees across the steps counted. */
  setup_total: number
  /**
   * Steps charged once for the whole order, not per piece (her own colour:
   * one dye lot per colour). Already inside total_low / total_high.
   */
  once_low: number
  once_high: number
  once_steps: string[]
  /** For the buyer's quantity, when she has given one. */
  total_low: number | null
  total_high: number | null
  quantity: number | null
  /** Steps that add to the price but have no figure yet. */
  pending_steps: string[]
  /** Every step has a figure. Still an estimate. */
  complete: boolean
  /** Some figure rests on a rate nobody has confirmed. */
  has_unconfirmed: boolean
  /** Rates in another currency were left out rather than converted. */
  skipped_currency: string[]
}

/**
 * Sum one option's steps.
 *
 * A step counts the buyer's chosen partner; with no pick, the range across
 * every partner that has a rate (cheapest low, dearest high), so the range is
 * honest about the choice still open.
 */
export const estimateOption = (
  steps: StepForEstimate[],
  currencyCode: string,
  quantity: number | null
): OptionEstimate => {
  const currency = currencyCode.toLowerCase()
  let low = 0
  let high = 0
  let setup = 0
  let onceLow = 0
  let onceHigh = 0
  const onceSteps: string[] = []
  let hasUnconfirmed = false
  const pending: string[] = []
  const skipped = new Set<string>()

  for (const step of steps) {
    const picked = step.selected_choice_id
      ? step.choices.filter((c) => c.id === step.selected_choice_id)
      : step.choices
    const priced = picked
      .map((c) => c.estimate)
      .filter((e): e is ChoiceEstimate => !!e)
    const usable = priced.filter((e) => {
      if (e.currency_code !== currency) {
        skipped.add(e.currency_code)
        return false
      }
      return true
    })
    if (!usable.length) {
      pending.push(step.label)
      continue
    }
    if (step.per_order) {
      onceLow += Math.min(...usable.map((e) => e.low))
      onceHigh += Math.max(...usable.map((e) => e.high))
      onceSteps.push(step.label)
    } else {
      low += Math.min(...usable.map((e) => e.low))
      high += Math.max(...usable.map((e) => e.high))
    }
    setup += Math.max(0, ...usable.map((e) => e.setup_fee ?? 0))
    if (usable.some((e) => !e.rate_confirmed)) hasUnconfirmed = true
  }

  const qty = quantity != null && quantity > 0 ? quantity : null
  return {
    currency_code: currency,
    per_piece_low: round2(low),
    per_piece_high: round2(high),
    setup_total: round2(setup),
    once_low: round2(onceLow),
    once_high: round2(onceHigh),
    once_steps: onceSteps,
    total_low: qty ? round2(low * qty + setup + onceLow) : null,
    total_high: qty ? round2(high * qty + setup + onceHigh) : null,
    quantity: qty,
    pending_steps: pending,
    complete: pending.length === 0,
    has_unconfirmed: hasUnconfirmed,
    skipped_currency: [...skipped],
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** The hand work inside a step's price, or null when days or rate are unset. */
export const workView = (
  s: { work_label?: string | null; work_days?: number | null; work_day_rate?: number | null; technique?: string | null; label?: string },
  currency: string
) => {
  const days = Number(s.work_days)
  const perDay = Number(s.work_day_rate)
  if (!(days > 0) || !(perDay > 0)) return null
  return {
    label: s.work_label || getTechnique(s.technique ?? undefined)?.label || s.label || "Hand work",
    days,
    per_day: perDay,
    cost: round2(days * perDay),
    currency_code: currency,
  }
}

/**
 * The steps that count toward an option's estimate, timeline and story: every
 * required step, plus the optional extras the buyer turned on.
 */
export const countedSteps = <T extends { optional?: boolean; included?: boolean; hidden?: boolean }>(steps: T[]): T[] =>
  steps.filter((s) => !s.hidden && (!s.optional || s.included))

/**
 * What a buyer can truthfully tell HER customers about each craft. Plain facts
 * about the technique, never claims about a particular workshop (no "fair
 * trade", no "100 years old") that nobody has checked.
 */
export const TECHNIQUE_STORY: Record<string, string> = {
  hand_spinning: "Yarn spun by hand on a charkha before it ever reaches the loom.",
  handloom_weaving: "Woven by hand on a loom, thread by thread. Small irregularities are the mark of the hand, not a fault.",
  powerloom_weaving: "Woven on a power loom for an even, consistent cloth.",
  knitting: "Knitted stitch by stitch.",
  natural_dyeing: "Coloured with plant-based dyes, so shades vary a little from batch to batch.",
  chemical_dyeing: "Dyed to a fixed recipe for steady, repeatable colour.",
  tie_dye: "Patterned by tying the cloth before it is dyed, so no two pieces come out the same.",
  block_print: "Printed by hand with carved wooden blocks, one stamp and one colour at a time.",
  screen_print: "Printed by hand through a mesh screen, one colour at a time.",
  digital_print: "Printed digitally, for fine detail and many colours.",
  hand_painting: "Painted by hand by an artist, so every piece is one of a kind.",
  hand_embroidery: "Embroidered by hand, stitch by stitch.",
  machine_embroidery: "Embroidered by machine for crisp, repeatable detail.",
  stitching: "Cut and stitched by hand in a small workshop.",
  finishing: "Finished by hand: washed, pressed and checked piece by piece.",
  pattern_making: "Patterned and graded by hand before cutting.",
}

export type BriefFx = {
  base_currency: string
  display_currency: string
  /** 1 base = rate display. Null when no conversion happened. */
  rate: number | null
  converted: boolean
  /** Why it was not converted, when it wasn't. */
  reason: string | null
}

/** Convert every money figure in a built brief view, in place. Pure. */
export const convertBriefMoney = (view: any, rate: number, to: string) => {
  const c = (n: number | null | undefined) => (n == null ? n : round2(n * rate))
  for (const o of view.options ?? []) {
    for (const s of o.steps ?? []) {
      for (const ch of s.choices ?? []) {
        if (!ch.estimate) continue
        ch.estimate = { ...ch.estimate, low: c(ch.estimate.low), high: c(ch.estimate.high), setup_fee: c(ch.estimate.setup_fee), currency_code: to }
      }
      if (s.fibre && s.fibre.cost != null) {
        s.fibre = { ...s.fibre, per_kg: c(s.fibre.per_kg), cost: c(s.fibre.cost), currency_code: to }
      }
      if (s.work) {
        s.work = { ...s.work, per_day: c(s.work.per_day), cost: c(s.work.cost), currency_code: to }
      }
    }
    const e = o.estimate
    o.estimate = {
      ...e,
      currency_code: to,
      per_piece_low: c(e.per_piece_low),
      per_piece_high: c(e.per_piece_high),
      setup_total: c(e.setup_total),
      once_low: c(e.once_low),
      once_high: c(e.once_high),
      total_low: c(e.total_low),
      total_high: c(e.total_high),
    }
  }
  view.currency_code = to
  return view
}

/** The currency of the region that serves `country`, or null. */
const regionCurrency = async (query: any, country: string | null | undefined): Promise<string | null> => {
  const cc = String(country ?? "").trim().toLowerCase()
  if (!/^[a-z]{2}$/.test(cc)) return null
  const { data } = await query.graph({ entity: "region", fields: ["currency_code", "countries.iso_2"] })
  const region = (data as any[]).find((r) => (r.countries ?? []).some((x: any) => x.iso_2 === cc))
  return region?.currency_code?.toLowerCase() ?? null
}

const quantityAnswer = (questions: any[]): number | null => {
  const q = questions.find((x) => x.key === "quantity")
  const n = q?.answer != null ? Number(q.answer) : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}

/**
 * Load a brief with everything the page needs. `audience: "buyer"` drops
 * internal fields (token hash, rate ids, created_by).
 */
export const buildBriefView = async (
  container: any,
  briefId: string,
  opts: { audience: "buyer" | "admin"; country?: string | null } = { audience: "buyer" }
) => {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const capability: any = container.resolve(PARTNER_CAPABILITY_MODULE)

  const { data } = await query.graph({
    entity: "partner_quote_brief",
    fields: [
      "*",
      "options.*",
      "options.parts.*",
      "options.steps.*",
      "options.steps.choices.*",
      "questions.*",
      "updates.*",
    ],
    filters: { id: briefId },
  })
  const brief = (data as any[])[0]
  if (!brief) return null

  // A hidden style is out of the buyer's answer entirely: its steps, prices and
  // workshops, and the questions only it asks. Staff still see it, marked.
  const options = [...(brief.options ?? [])]
    .filter((o: any) => opts.audience === "admin" || !o.hidden)
    .sort(byPosition)
  const partsOf = (o: any): BriefPartLike[] => [...(o.parts ?? [])].sort(byPosition).map((p: any) => readPart({ ...p, option_id: o.id }))
  const allParts = options.flatMap(partsOf)
  const partById = new Map(allParts.map((p: BriefPartLike) => [p.id, p]))
  const staffFields = new Map<string, any>(
    options.flatMap((o: any) =>
      (o.parts ?? []).map((p: any) => [
        p.id,
        {
          staff_quantity: Number(p.quantity),
          unit_weight_grams: p.unit_weight_grams ?? null,
          hs_code: p.hs_code ?? null,
          handmade_shawl: !!p.handmade_shawl,
        },
      ])
    )
  )
  /** A step in a hidden part is hidden too. */
  const isLive = (s: any) => !s.hidden && !partById.get(s.part_id)?.hidden
  const choices = options.flatMap((o: any) => (o.steps ?? []).flatMap((s: any) => s.choices ?? []))

  const partnerIds = [...new Set<string>([brief.partner_id, ...choices.map((c: any) => c.partner_id)])]
  // What a maker charges us is not even read for the buyer's page.
  const rateIds = [
    ...new Set<string>(choices.flatMap((c: any) => [c.rate_id, ...(opts.audience === "admin" ? [c.cost_rate_id] : [])]).filter(Boolean)),
  ]
  const sampleIds = [...new Set<string>(choices.flatMap((c: any) => (Array.isArray(c.sample_ids) ? c.sample_ids : [])))]

  // Every read filtered by id — an empty id list must not become "no filter".
  const [partners, rates, samples] = await Promise.all([
    partnerIds.length
      ? query
          .graph({
            entity: "partners",
            fields: ["id", "name", "handle", "is_public", "status", "storefront_domain", "custom_domain", "custom_domain_verified", "stock_locations.address.city", "stock_locations.address.province"],
            filters: { id: partnerIds },
          })
          .then((r: any) => r.data as any[])
      : [],
    rateIds.length ? capability.listPartnerCapabilityRates({ id: rateIds }) : [],
    sampleIds.length
      ? capability
          .listPartnerCapabilitySamples({ id: sampleIds })
          .then((rows: any[]) => attachCapabilityMedia(container, rows))
      : [],
  ])
  const partnerById = new Map<string, any>((partners as any[]).map((p) => [p.id, p]))

  /**
   * The workshops' PUBLIC profiles (#2444) — only partners who switched
   * `is_public` on; everyone else is shown by name only. Links: their page on
   * our main storefront, and their own store when they have one.
   */
  const country = String(opts.country ?? brief.destination_country_code ?? "").toLowerCase()
  const houseOrigin = houseStorefrontOrigin()
  const profileById = new Map<string, any>()
  {
    const offered = new Set<string>(choices.map((c: any) => c.partner_id))
    await Promise.all(
      [...partnerById.values()]
        .filter((p) => offered.has(p.id))
        .map(async (p) => {
          const plainStoreUrl = (() => {
            try {
              return producerStorefrontUrl(p)
            } catch {
              return null
            }
          })()
          // A dedicated store's link carries JYT's code (#3062).
          const store_url = plainStoreUrl
            ? await jytStorefrontLink(container, p.id, plainStoreUrl, "quote-brief")
            : null
          let profile: any = null
          if (p.is_public && p.handle) {
            profile = await loadPartnerProfile(container, p.handle, []).catch(() => null)
          }
          // Where they work: the city of their warehouse(s) (#2053 link). Shown
          // for every workshop, public profile or not: a town is not private.
          const place =
            [...new Set<string>(
              (p.stock_locations ?? [])
                .map((l: any) => [l?.address?.city, l?.address?.province].filter(Boolean).join(", "))
                .filter(Boolean)
            )][0] ?? null
          profileById.set(p.id, {
            place,
            store_url,
            profile_url: profile && houseOrigin && country ? `${houseOrigin}/${country}/partners/${encodeURIComponent(p.handle)}` : null,
            tagline: profile?.tagline ?? null,
            about: profile?.about ? String(profile.about).slice(0, 400) : null,
            cover_image: profile?.cover_image ?? null,
            logo: profile?.logo ?? null,
            team_size: profile?.team_size ?? null,
            roles: profile?.roles ?? [],
            pieces_made: profile?.making?.pieces_made ?? 0,
            making_since: profile?.making?.making_since ?? null,
            photos: (profile?.capabilities ?? []).flatMap((c: any) => (c.images ?? []).map((i: any) => i.url)).slice(0, 6),
          })
        })
    )
  }
  const rateById = new Map<string, any>((rates as any[]).map((r) => [r.id, r]))
  const sampleById = new Map<string, any>((samples as any[]).map((s) => [s.id, s]))

  const fibreById = await loadFibreMaterials(
    container,
    options.flatMap((o: any) => (o.steps ?? []).map((s: any) => s.fibre_material_id))
  )
  const briefCurrency = String(brief.currency_code ?? "").toLowerCase()

  const questions = [...(brief.questions ?? [])].sort(byPosition)
  // Staff see every question, with the styles as they set them.
  const asked: any[] =
    opts.audience === "admin"
      ? questions.map((q: any) => ({ ...q, option_ids: Array.isArray(q.option_ids) && q.option_ids.length ? q.option_ids : null }))
      : askedQuestions(questions, allParts, options.map((o: any) => o.id))
  const quantity = quantityAnswer(questions)
  const deadlineRaw = questions.find((q: any) => q.key === "deadline")?.answer
  const deadlineAnswer = typeof deadlineRaw === "string" ? deadlineRaw : null
  const now = new Date()

  const optionViews = options.map((o: any) => {
    // A hidden step is off her page entirely; the admin still sees it, marked.
    const visible = (o.steps ?? []).filter((s: any) => opts.audience === "admin" || isLive(s))
    const parts = allParts.filter((p: BriefPartLike) => p.option_id === o.id && (opts.audience === "admin" || !p.hidden))
    const shownParts = parts.filter((p: BriefPartLike) => !p.hidden)
    const steps = [...visible].sort(byPosition).map((s: any) => {
      const stepChoices = [...(s.choices ?? [])].sort(byPosition).map((c: any) => {
        const attached = c.rate_id ? rateById.get(c.rate_id) : null
        // Staff can say later that a rate is what we pay. It is then no price for a buyer.
        const rate = attached && isSellable(attached) ? attached : null
        const partner = partnerById.get(c.partner_id)
        return {
          id: c.id,
          partner: {
            id: c.partner_id,
            name: partner?.name?.trim() || "Partner workshop",
            handle: partner?.handle ?? null,
            ...(profileById.get(c.partner_id) ?? { place: null, store_url: null, profile_url: null, photos: [], roles: [] }),
          },
          note: c.note ?? null,
          estimate: estimateChoice(rate, s.qty_per_piece, now),
          samples: (Array.isArray(c.sample_ids) ? c.sample_ids : [])
            .map((id: string) => sampleById.get(id))
            .filter(Boolean)
            .map((x: any) => ({
              id: x.id,
              title: x.title,
              material: x.material ?? null,
              photos: (x.media ?? []).map((m: any) => m.url).filter(Boolean),
            })),
          ...(opts.audience === "admin"
            ? {
                rate_id: c.rate_id ?? null,
                rate: rate && { kind: rate.kind ?? null, tax_basis: rate.tax_basis, min_qty: rate.min_qty ?? null, max_qty: rate.max_qty ?? null },
                cost_rate_id: c.cost_rate_id ?? null,
                cost: estimateChoice(c.cost_rate_id ? rateById.get(c.cost_rate_id) : null, s.qty_per_piece, now),
              }
            : {}),
        }
      })
      return {
        id: s.id,
        label: s.label,
        ...(s.part_id ? { part_id: s.part_id as string } : {}),
        kind: s.kind,
        technique: s.technique ?? null,
        technique_label: getTechnique(s.technique)?.label ?? null,
        qty_per_piece: s.qty_per_piece ?? null,
        lead_days: s.lead_days ?? null,
        note: s.note ?? null,
        selected_choice_id: s.selected_choice_id ?? null,
        /** An extra she may add; counts only when `included`. */
        optional: !!s.optional,
        included: !!s.optional && !!s.buyer_included,
        /** Charged once for the order, not per piece (one dye lot per colour). */
        per_order: !!s.per_order,
        /** Off her page and out of every figure (admin view only ever shows true). */
        hidden: !!s.hidden,
        /**
         * The fibre inside this step's price, for "what's in the price". A
         * share of the step's figure, never added to it. Its money is only
         * shown when it is in the brief's currency.
         */
        fibre: (() => {
          const f = fibreView(fibreById.get(s.fibre_material_id), s.fibre_grams)
          if (f && f.currency_code && f.currency_code !== briefCurrency) return { ...f, per_kg: null, cost: null }
          return f
        })(),
        /**
         * The hand work inside this step's price (days × day rate, one piece).
         * A share of the step's figure, never added to it; null when unset.
         */
        work: workView(s, briefCurrency),
        /** none = "we're exploring partners"; ask = partners but no figure yet. */
        state: !stepChoices.length
          ? ("exploring" as const)
          : stepChoices.some((c: any) => c.estimate)
            ? ("estimated" as const)
            : ("ask" as const),
        choices: stepChoices,
      }
    })
    const counted = countedSteps(steps.filter(isLive))
    // Parts are made side by side, so the order is ready when the slowest is.
    const timelineOf = (part?: BriefPartLike) =>
      timelineOption(
        counted.filter((s: any) => !part || !s.part_id || s.part_id === part.id) as any,
        brief.sample_days ?? null,
        deadlineAnswer,
        now
      )
    return {
      id: o.id,
      title: o.title,
      description: o.description ?? null,
      buyer_selected: !!o.buyer_selected,
      ...(opts.audience === "admin" ? { hidden: !!o.hidden } : {}),
      steps,
      estimate: estimateOption(counted, brief.currency_code, quantity),
      timeline: shownParts.length ? slowest(shownParts.map(timelineOf)) : timelineOf(),
      ...(parts.length ? { parts: opts.audience === "admin" ? parts.map((p) => ({ ...p, ...staffFields.get(p.id) })) : parts } : {}),
      story: {
        headline: o.story ?? null,
        points: counted
          .filter((s: any) => s.technique && TECHNIQUE_STORY[s.technique])
          .map((s: any) => {
            const picked = s.choices.find((c: any) => c.id === s.selected_choice_id)
            const makers = picked ? [picked] : s.choices
            return {
              label: s.label,
              text: TECHNIQUE_STORY[s.technique],
              by: s.state === "exploring" ? null : makers.map((c: any) => c.partner.name),
            }
          }),
      },
    }
  })

  const price_version = priceVersion({
    currency_code: briefCurrency,
    gst_rate: brief.gst_rate,
    delivery_included: brief.delivery_included,
    options: options
      .filter((o: any) => !o.hidden)
      .map((o: any) => ({
        id: o.id,
        parts: (o.parts ?? []).filter((p: any) => !p.hidden),
        steps: (optionViews.find((v: any) => v.id === o.id)?.steps ?? []).filter(isLive),
      })),
  })
  if (opts.audience === "admin") {
    for (const o of optionViews as any[]) {
      o.margin = optionMargin(countedSteps(o.steps.filter(isLive)), (o.parts ?? []).filter((p: BriefPartLike) => !p.hidden), {
        currency: briefCurrency,
        quantity,
      })
    }
  }

  const lead = partnerById.get(brief.partner_id)

  // Estimates in the buyer's currency: the region serving the page's country.
  const baseCurrency = String(brief.currency_code).toLowerCase()
  // Admins see our cost currency unless they ask for a country.
  const display =
    opts.audience === "admin" && !opts.country
      ? baseCurrency
      : (await regionCurrency(query, opts.country ?? brief.destination_country_code).catch(() => null)) ?? baseCurrency
  // Priced from the estimates in the brief's own currency, so it runs before
  // the conversion below rewrites them.
  const priceParts = (fxRate: number, currency: string) => {
    for (const o of optionViews as any[]) {
      const shownParts = (o.parts ?? []).filter((p: BriefPartLike) => !p.hidden)
      if (!shownParts.length) continue
      o.order = buildBriefOrder(o.steps.filter(isLive), shownParts, {
        currency: baseCurrency,
        display: currency,
        fxRate,
        gstRate: brief.gst_rate,
      })
    }
  }
  priceParts(1, baseCurrency)
  const fx: BriefFx = { base_currency: baseCurrency, display_currency: baseCurrency, rate: null, converted: false, reason: null }
  if (display !== baseCurrency) {
    try {
      const rate = await fetchExchangeRate(baseCurrency, display)
      priceParts(rate, display)
      const holder = { options: optionViews, currency_code: baseCurrency }
      convertBriefMoney(holder, rate, display)
      Object.assign(fx, { display_currency: display, rate, converted: true })
    } catch (e: any) {
      fx.reason = `No exchange rate for ${baseCurrency.toUpperCase()}→${display.toUpperCase()} right now; shown in ${baseCurrency.toUpperCase()}.`
    }
  }

  for (const o of optionViews as any[]) {
    if (o.order) o.estimate = { ...o.estimate, ...estimateFromOrder(o.order) }
  }

  const base = {
    id: brief.id,
    title: brief.title,
    intro: brief.intro ?? null,
    status: brief.status,
    lead: { id: brief.partner_id, name: lead?.name?.trim() || null },
    recipient_name: brief.recipient_name ?? null,
    recipient_company: brief.recipient_company ?? null,
    destination_country_code: brief.destination_country_code,
    currency_code: fx.display_currency,
    fx,
    sample_quantity: brief.sample_quantity ?? null,
    sample_days: brief.sample_days ?? null,
    /** The shop words its price notes by this. */
    delivery_included: brief.delivery_included === true,
    ...(brief.gst_rate ? { gst_rate: Number(brief.gst_rate) } : {}),
    submitted_at: brief.submitted_at ?? null,
    expires_at: brief.expires_at ?? null,
    estimate_disclaimer: ESTIMATE_DISCLAIMER,
    /** The page sends it back with the brief, so we know which prices the buyer looked at, and in which currency. */
    price_version: `${price_version}:${fx.display_currency}`,
    options: optionViews,
    questions: asked.map((q: any) => ({
      id: q.id,
      key: q.key,
      label: q.label,
      help: q.help ?? null,
      kind: q.kind,
      options: Array.isArray(q.options) ? q.options : null,
      allow_custom: !!q.allow_custom,
      required: !!q.required,
      option_ids: q.option_ids,
      ...(q.part_id ? { part_id: q.part_id as string } : {}),
      ...(q.only_listed ? { only_listed: true } : {}),
      ...(q.must_add_up ? { must_add_up: true, pieces: pieceCount(q, partById.get(q.part_id)) } : {}),
      answer: q.answer ?? null,
    })),
    updates: [...(brief.updates ?? [])]
      .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .map((u: any) => ({
        id: u.id,
        kind: u.kind,
        message: u.message,
        media_urls: Array.isArray(u.media_urls) ? u.media_urls : [],
        created_at: u.created_at,
      })),
  }

  if (opts.audience === "buyer") return base
  return {
    ...base,
    partner_id: brief.partner_id,
    store_id: brief.store_id,
    customer_id: brief.customer_id ?? null,
    buyer_email: brief.buyer_email ?? null,
    deposit_pct: brief.deposit_pct ?? null,
    balance_trigger: brief.balance_trigger ?? null,
    destination_postal_code: brief.destination_postal_code ?? null,
    destination_city: brief.destination_city ?? null,
    auto_quote: !!brief.auto_quote,
    auto_quote_with_notes: !!brief.auto_quote_with_notes,
    auto_quote_max_total: brief.auto_quote_max_total == null ? null : Number(brief.auto_quote_max_total),
    auto_quote_result: brief.auto_quote_result ?? null,
    opened_at: brief.opened_at ?? null,
    view_count: brief.view_count ?? 0,
    last_viewed_at: brief.last_viewed_at ?? null,
    quote_id: brief.quote_id ?? null,
    crm_person_id: brief.crm_person_id ?? null,
    crm_opportunity_id: brief.crm_opportunity_id ?? null,
    has_link: !!brief.token_hash,
  }
}

/** The timeline that decides the date: one with unknown steps first, then the longest. */
const slowest = <T extends { unknown_steps: string[]; production_high: number | null }>(all: T[]): T =>
  [...all].sort((a, b) => b.unknown_steps.length - a.unknown_steps.length || (b.production_high ?? 0) - (a.production_high ?? 0))[0]

const byPosition = (a: any, b: any) => (a.position ?? 0) - (b.position ?? 0)
