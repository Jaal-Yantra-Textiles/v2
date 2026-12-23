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

export type StageMaker = { id: string; name: string }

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
  }
  note: string | null
  reference_media_ids: string[]
  /** 0-based index of the stage in THIS batch this one waits for. */
  after_stage?: number | null
  /** A request already on the design this stage waits for. */
  after_request_id?: string | null
}

/**
 * The stages as the batch route takes them. Stage 1 may come after a request
 * that already exists (`afterRequestId`, from "Add next stage"); each later
 * stage waits for the one before it unless the partner unticked that.
 */
export const toBatchPayload = (stages: StageDraft[], afterRequestId?: string | null): { stages: BatchStagePayload[] } => ({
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
    },
    note: s.note.trim() || null,
    reference_media_ids: s.photoIds.slice(0, MAX_PHOTOS_PER_STAGE),
    ...(i === 0
      ? { after_request_id: afterRequestId || null }
      : { after_stage: s.waitsForPrevious ? i - 1 : null }),
  })),
})
