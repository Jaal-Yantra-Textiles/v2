/**
 * #2947 — the "ask makers" form as a list of stages, sent together.
 *
 * The founder's two requests in #2956 went out one form at a time, and the
 * second started empty: no material, no size, no photos, although the design
 * had all three. Here each stage starts from the design and from the stage
 * before it, and a stage that would still go out bare is named before sending.
 *
 * Pure, so the prefill, the "what is missing" rule and the payload are tested
 * without React.
 */

export const MAX_STAGES = 6
export const MAX_MAKERS_PER_STAGE = 5
export const MAX_PHOTOS_PER_STAGE = 10

export type StageMaker = {
  id: string
  name: string
  /** Their usual price a piece for this work, when their list has one. */
  rate?: { each: number; setup: number } | null
}

export type StageDraft = {
  technique: string
  quantity: string
  size: string
  material: string
  complexity: "simple" | "moderate" | "complex" | ""
  finishes: string
  style: string
  note: string
  makers: StageMaker[]
  photoIds: string[]
  /** Stage 2 onwards: this maker starts when the earlier stage's pieces arrive. */
  waitsForPrevious: boolean
}

export type MaterialSource = "jyt" | "partner" | "own" | "maker"
export type AskPurpose = "sample" | "production"

/** One material of the order. `perPiece` is metres; left empty for buttons, thread and the like. */
export type MaterialDraft = {
  key: string
  inventory_item_id: string | null
  name: string
  perPiece: string
  source: MaterialSource
  /** Unticked: on the design, but not part of this ask. */
  on: boolean
  /** One sample in each fabric: how many in this one. */
  pieces?: string
}

/** What is being ordered, the same for every stage of it. */
export type OrderDraft = {
  purpose: AskPurpose
  /** The sample's pieces when it is for a sample, else the order's. */
  pieces: string
  full: string
  materials: MaterialDraft[]
  /** JYT inspects the pieces, for a fee. */
  inspect?: boolean
  /** A sample made once in each ticked fabric, not from all of them together. */
  each?: boolean
}

const whole = (v: string) => Math.max(0, Math.floor(Number(v) || 0))

export const newOrder = (materials: MaterialDraft[] = []): OrderDraft => ({
  purpose: "production",
  pieces: "",
  full: "",
  materials,
})

/** Sample first: one piece now, and what was typed becomes the full order. And back. */
export const switchPurpose = (o: OrderDraft, purpose: AskPurpose): OrderDraft => {
  if (purpose === o.purpose) return o
  return purpose === "sample"
    ? { ...o, purpose, pieces: "1", full: whole(o.pieces) > 1 ? o.pieces : o.full }
    : { ...o, purpose, pieces: o.full || o.pieces, full: "", each: false }
}

/** The server's most for one sample. */
export const MAX_EACH_FABRICS = 6

export const madeInEach = (o: OrderDraft) => o.purpose === "sample" && !!o.each

/** One sample in each fabric: a piece of each to start with, and the pieces are always what they add up to. */
export const settleEach = (o: OrderDraft): OrderDraft => {
  if (!madeInEach(o)) return o
  const materials = o.materials.map((m) => (m.pieces === undefined ? { ...m, pieces: "1" } : m))
  const pieces = materials.filter((m) => m.on && m.name.trim()).reduce((n, m) => n + whole(m.pieces ?? ""), 0)
  return { ...o, materials, pieces: pieces ? String(pieces) : "" }
}

export type OrderProblem = "quantity" | "full" | "fullTooSmall" | "eachFabrics" | "eachTooMany" | "eachOnDesign" | "eachPieces"

export const orderProblem = (o: OrderDraft): OrderProblem | null => {
  if (madeInEach(o)) {
    const fabrics = named(o)
    if (fabrics.length < 2) return "eachFabrics"
    if (fabrics.length > MAX_EACH_FABRICS) return "eachTooMany"
    if (fabrics.some((m) => !m.inventory_item_id)) return "eachOnDesign"
    if (fabrics.some((m) => !whole(m.pieces ?? ""))) return "eachPieces"
  }
  if (!whole(o.pieces)) return "quantity"
  if (o.purpose !== "sample") return null
  if (!whole(o.full)) return "full"
  return whole(o.full) > whole(o.pieces) ? null : "fullTooSmall"
}

type DesignMaterialLine = {
  inventory_item_id: string
  name: string
  planned_quantity?: number | null
  /** By the metre: only then is the planned quantity metres. */
  metres: boolean
  fromJyt: boolean
}

/**
 * The design's own material lines as rows. Rows already on the form keep what
 * was typed; a line added meanwhile (fabric just taken from JYT) comes in.
 */
export const materialRows = (lines: DesignMaterialLine[], have: MaterialDraft[] = []): MaterialDraft[] => {
  const fresh = lines
    .filter((l) => l.name.trim())
    .map((l): MaterialDraft => {
      const old = have.find((r) => r.inventory_item_id === l.inventory_item_id)
      const planned = l.metres && Number(l.planned_quantity) > 0 ? String(l.planned_quantity) : ""
      if (old) return { ...old, perPiece: old.perPiece || planned }
      return {
        key: l.inventory_item_id,
        inventory_item_id: l.inventory_item_id,
        name: l.name.trim(),
        perPiece: planned,
        source: l.fromJyt ? "jyt" : "own",
        on: true,
      }
    })
  return [...fresh, ...have.filter((r) => !r.inventory_item_id || !lines.some((l) => l.inventory_item_id === r.inventory_item_id))]
}

const named = (o: OrderDraft) => o.materials.filter((m) => m.on && m.name.trim())

/** The materials in words, for every place that shows one line. */
export const materialWords = (o: OrderDraft) =>
  named(o)
    .map((m) => (madeInEach(o) ? `${m.name.trim()} (${whole(m.pieces ?? "")} ${whole(m.pieces ?? "") === 1 ? "piece" : "pieces"})` : m.name.trim()))
    .join(", ")
    .slice(0, 200)

/** What the design itself already says, carried into every stage. */
export type DesignDefaults = {
  sizes: string
  material: string
  style: string
  photoIds: string[]
}

type DesignLike = {
  [key: string]: unknown
  description?: string | null
  media_files?: Array<{ id?: string | null; url?: string } | string> | null
  size_sets?: Array<{ size_label?: string | null }> | null
  custom_sizes?: Record<string, unknown> | null
}

const uniq = (values: Array<string | null | undefined>) => [
  ...new Set(values.map((v) => (v ?? "").trim()).filter(Boolean)),
]

/**
 * The design's own sizes, materials, description and photos, in the shape the
 * form's fields take. `materialNames` are the design's material lines (its own
 * and JYT's), read by the caller.
 */
export const designDefaults = (design: DesignLike | null | undefined, materialNames: Array<string | null | undefined>): DesignDefaults => {
  const fromSets = (design?.size_sets ?? []).map((s) => s?.size_label)
  const sizeLabels = uniq(fromSets).length
    ? uniq(fromSets)
    : design?.custom_sizes && typeof design.custom_sizes === "object" && !Array.isArray(design.custom_sizes)
    ? uniq(Object.keys(design.custom_sizes))
    : []
  const photoIds = uniq((design?.media_files ?? []).map((m) => (typeof m === "string" ? m : m?.id))).slice(
    0,
    MAX_PHOTOS_PER_STAGE
  )
  return {
    sizes: sizeLabels.join(", ").slice(0, 200),
    material: uniq(materialNames).join(", ").slice(0, 200),
    style: (design?.description ?? "").trim().slice(0, 2000),
    photoIds,
  }
}

/**
 * A new stage. It starts from the stage before it (same pieces, same sizes,
 * same fabric, same photos) and otherwise from the design. The work, the
 * makers and the note are never carried: they are what differs between stages.
 */
export const newStage = (defaults: DesignDefaults, previous?: StageDraft | null): StageDraft => ({
  technique: "",
  quantity: previous?.quantity ?? "",
  size: previous ? previous.size : defaults.sizes,
  material: previous ? previous.material : defaults.material,
  complexity: "",
  finishes: "",
  style: defaults.style,
  note: "",
  makers: [],
  photoIds: previous ? previous.photoIds : defaults.photoIds,
  waitsForPrevious: !!previous,
})

export const stageQuantity = (s: StageDraft) => Math.max(0, Math.floor(Number(s.quantity) || 0))

export type StageProblem = "technique" | "quantity" | "makers"

/** What stops a stage from being sent at all. */
export const stageProblem = (s: StageDraft): StageProblem | null => {
  if (!s.technique) return "technique"
  if (!stageQuantity(s)) return "quantity"
  if (!s.makers.length) return "makers"
  return null
}

export type StageGap = "material" | "size" | "photo"

/**
 * What a stage would go out WITHOUT. It can still be sent (a maker can price
 * plain stitching from a number), but the maker would be pricing blind, so the
 * form names each gap and asks before sending.
 */
export const stageGaps = (s: StageDraft): StageGap[] => {
  const gaps: StageGap[] = []
  if (!s.material.trim()) gaps.push("material")
  if (!s.size.trim()) gaps.push("size")
  if (!s.photoIds.length) gaps.push("photo")
  return gaps
}

export type BatchStagePayload = {
  maker_ids: string[]
  facets: {
    technique: string
    quantity: number
    size: string | null
    material: string | null
    complexity: "simple" | "moderate" | "complex" | null
    finishes: string[]
    style_text: string | null
    materials?: Array<{
      inventory_item_id: string | null
      name: string
      metres_per_piece: number | null
      source: MaterialSource
      pieces?: number
    }>
  }
  purpose?: AskPurpose
  full_quantity?: number | null
  /** The first stage of a sample made in each fabric. */
  fabric_mode?: "each"
  note: string | null
  reference_media_ids: string[]
  /** The full-order price this sample comes before. */
  instead_of_response_id?: string | null
  /** JYT inspects what this maker makes. */
  jyt_inspection?: boolean
  /** 0-based index of the stage in THIS batch this one waits for. */
  after_stage?: number | null
  /** A request already on the design this stage waits for. */
  after_request_id?: string | null
}

/**
 * The stages as the batch route takes them. Stage 1 may come after a request
 * that already exists (`afterRequestId`, from "Add next stage"); each later
 * stage waits for the one before it unless the partner unticked that. A stage
 * that waits gets the earlier maker's pieces, so it is sent no fabric.
 */
export const toBatchPayload = (
  stages: StageDraft[],
  afterRequestId?: string | null,
  order?: OrderDraft,
  insteadOfResponseId?: string | null
): { stages: BatchStagePayload[] } => ({
  stages: stages.map((s, i) => ({
    maker_ids: s.makers.map((m) => m.id),
    facets: {
      technique: s.technique,
      quantity: stageQuantity(s),
      size: s.size.trim() || null,
      material: s.material.trim() || null,
      complexity: s.complexity || null,
      finishes: s.finishes
        .split(",")
        .map((f) => f.trim())
        .filter(Boolean),
      style_text: s.style.trim() || null,
      ...(order && !(i === 0 ? afterRequestId : s.waitsForPrevious) && named(order).length
        ? {
            materials: named(order).map((m) => ({
              inventory_item_id: m.inventory_item_id,
              name: m.name.trim(),
              metres_per_piece: Number(m.perPiece) > 0 ? Number(m.perPiece) : null,
              source: m.source,
              ...(madeInEach(order) ? { pieces: whole(m.pieces ?? "") } : {}),
            })),
          }
        : {}),
    },
    ...(order?.purpose === "sample" ? { purpose: "sample" as const, full_quantity: whole(order.full) } : {}),
    // The finished pieces are inspected: only what the last maker sends.
    ...(order?.inspect && i === stages.length - 1 ? { jyt_inspection: true } : {}),
    ...(order && madeInEach(order) && !(i === 0 ? afterRequestId : s.waitsForPrevious) ? { fabric_mode: "each" as const } : {}),
    note: s.note.trim() || null,
    reference_media_ids: s.photoIds.slice(0, MAX_PHOTOS_PER_STAGE),
    ...(i === 0 && insteadOfResponseId ? { instead_of_response_id: insteadOfResponseId } : {}),
    ...(i === 0
      ? { after_request_id: afterRequestId || null }
      : { after_stage: s.waitsForPrevious ? i - 1 : null }),
  })),
})

type EarlierRequest = {
  id: string
  after_request_id: string | null
  facets: {
    technique: string
    quantity: number
    size?: string | null
    material?: string | null
    complexity?: "simple" | "moderate" | "complex" | null
    finishes?: string[] | null
    style_text?: string | null
    materials?: Array<{ inventory_item_id?: string | null; name: string; metres_per_piece?: number | null; source?: MaterialSource }> | null
  }
  purpose?: AskPurpose
  full_quantity?: number | null
  note: string | null
  reference_media_ids: string[]
  estimates: Array<{
    state: string
    maker: { id: string; name: string | null }
    job?: { producer_run_id: string | null } | null
  }>
}

/**
 * "Order again": the stages of an earlier order as new drafts, with the maker
 * who made them. Nothing of the old price is carried; the maker prices it
 * afresh. `rounds` are the design's orders with their stages in order; `from`
 * is a producer's run (that one stage) or a request (its whole order).
 */
export const againStages = (rounds: EarlierRequest[][], from: string, designPhotoIds: string[]): StageDraft[] | null => {
  const taken = (r: EarlierRequest) => r.estimates.find((e) => e.state === "accepted")
  const all = rounds.flat()
  const job = all.find((r) => taken(r)?.job?.producer_run_id === from)
  const source = job ? [job] : rounds.find((round) => round.some((r) => r.id === from))
  if (!source?.length) return null
  const own = new Set(designPhotoIds)
  return source.slice(0, MAX_STAGES).map((r, i): StageDraft => {
    const maker = taken(r)?.maker
    const photos = r.reference_media_ids.filter((id) => own.has(id))
    return {
      technique: r.facets.technique,
      quantity: String(r.facets.quantity),
      size: r.facets.size ?? "",
      material: r.facets.material ?? "",
      complexity: r.facets.complexity ?? "",
      finishes: (r.facets.finishes ?? []).join(", "),
      style: r.facets.style_text ?? "",
      note: r.note ?? "",
      makers: maker ? [{ id: maker.id, name: maker.name ?? maker.id }] : [],
      // Photos taken off the design since are refused by the server.
      photoIds: (photos.length ? photos : designPhotoIds).slice(0, MAX_PHOTOS_PER_STAGE),
      waitsForPrevious: i > 0 && r.after_request_id === source[i - 1].id,
    }
  })
}

/**
 * What an earlier request was for, as a new order. `lines` are the design's
 * materials today: a material taken off the design since is kept by name only.
 */
export const orderFrom = (r: Pick<EarlierRequest, "facets" | "purpose" | "full_quantity">, lines: DesignMaterialLine[]): OrderDraft => {
  const asked = (r.facets.materials ?? []).map((m, i): MaterialDraft => {
    const line = lines.find((l) => l.inventory_item_id === m.inventory_item_id)
    return {
      key: line?.inventory_item_id ?? `again-${i}`,
      inventory_item_id: line?.inventory_item_id ?? null,
      name: m.name,
      perPiece: m.metres_per_piece ? String(m.metres_per_piece) : "",
      source: m.source ?? "own",
      on: true,
    }
  })
  return {
    purpose: r.purpose ?? "production",
    pieces: String(r.facets.quantity),
    full: r.full_quantity ? String(r.full_quantity) : "",
    // On the design, but not in that order: listed, not ticked.
    materials: materialRows(lines, asked).map((m) => (asked.length && !asked.some((a) => a.key === m.key) ? { ...m, on: false } : m)),
  }
}

/**
 * "Ask for a sample first": one piece now, the full order as the maker priced
 * it, the same work, and only that maker. The size is left for the producer: a
 * sample is one size, the order has all of them. Null when the price is gone.
 */
export const sampleFirstDraft = (
  requests: Array<Pick<EarlierRequest, "facets" | "note" | "reference_media_ids"> & { estimates: Array<{ response_id: string; maker: { id: string; name: string | null } }> }>,
  responseId: string,
  lines: DesignMaterialLine[],
  designPhotoIds: string[]
): { order: OrderDraft; stage: StageDraft } | null => {
  const r = requests.find((x) => x.estimates.some((e) => e.response_id === responseId))
  const maker = r?.estimates.find((e) => e.response_id === responseId)?.maker
  if (!r || !maker) return null
  const own = new Set(designPhotoIds)
  return {
    order: { ...orderFrom(r, lines), purpose: "sample", pieces: "1", full: String(r.facets.quantity) },
    stage: {
      technique: r.facets.technique,
      quantity: "1",
      size: "",
      material: r.facets.material ?? "",
      complexity: r.facets.complexity ?? "",
      finishes: (r.facets.finishes ?? []).join(", "),
      style: r.facets.style_text ?? "",
      note: r.note ?? "",
      makers: [{ id: maker.id, name: maker.name ?? maker.id }],
      photoIds: r.reference_media_ids.filter((id) => own.has(id)),
      waitsForPrevious: false,
    },
  }
}

/** The steps picked last time for this kind of work on the design, newest first. Null = JYT's own. */
export const lastSteps = (
  requests: Array<{
    created_at: string
    facets: { technique: string }
    estimates: Array<{ state: string; job?: unknown; bill?: { task_template_ids?: string[] | null } | null }>
  }>,
  technique: string
): string[] | null => {
  const newest = [...requests].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
  for (const r of newest) {
    if (r.facets.technique !== technique) continue
    const e = r.estimates.find((x) => x.state === "accepted" && !!x.job)
    if (e) return e.bill?.task_template_ids?.length ? e.bill.task_template_ids : null
  }
  return null
}

export type AskFields = Pick<StageDraft, "size" | "material" | "complexity" | "finishes" | "style" | "note" | "photoIds">

/** Only what changed, the way the server takes it: null clears, left out stays. Null when nothing did. */
export const askPatch = (before: AskFields, after: AskFields) => {
  const text = (v: string) => v.trim() || null
  const list = (v: string) => v.split(",").map((f) => f.trim()).filter(Boolean)
  const patch: Record<string, unknown> = {}
  const put = (key: string, a: unknown, b: unknown) => {
    if (JSON.stringify(a) !== JSON.stringify(b)) patch[key] = b
  }
  put("size", text(before.size), text(after.size))
  put("material", text(before.material), text(after.material))
  put("complexity", before.complexity || null, after.complexity || null)
  put("finishes", list(before.finishes), list(after.finishes))
  put("style_text", text(before.style), text(after.style))
  put("note", text(before.note), text(after.note))
  put("reference_media_ids", before.photoIds, after.photoIds)
  return Object.keys(patch).length ? patch : null
}

/** An ask can be changed until the first maker answers it. */
export const canChangeAsk = (r: { status: string; estimates: Array<{ submitted_at: string | null; state: string }> }) =>
  r.status === "open" && r.estimates.length > 0 && r.estimates.every((e) => !e.submitted_at && e.state === "awaiting")
