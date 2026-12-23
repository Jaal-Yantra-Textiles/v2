import { Badge, Button, Heading, Input, Text, Textarea, clx } from "@medusajs/ui"
import { ChevronLeft, ChevronRight, SquaresPlus, XMark } from "@medusajs/icons"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useMemo, useRef, useState } from "react"
import { useParams } from "react-router-dom"

import AvatarBox from "../../components/common/logo-box/avatar-box"
import { Skeleton } from "../../components/common/skeleton"
import {
  readProgress,
  rememberDraft,
  rememberPiece,
  startIndex,
} from "../../lib/album-review-progress"
import { sdk } from "../../lib/client"

/**
 * #2909 — a partner is sent one album of photos (e.g. our Kashmir pashmina
 * shoot) on a one-tap link. They swipe through the pieces and, for each, say
 * mill-spun or hand-spun and the wholesale and retail ₹ price range. Photos of
 * the same piece are clubbed into one card and answered once.
 *
 * No login: the token in the URL is the capability (like /design-preview).
 *
 * A FABRIC album (`review.kind === "fabric"`) asks different questions per
 * fabric: what it is made of, the width, how many metres there are and the
 * price for one metre.
 *
 * Opened from an app notification the URL carries the link id (`arev_…`)
 * instead of a token; the signed-in partner routes then serve the same body.
 */

type Spinning = "mill_spun" | "hand_spun" | "not_sure"
type Kind = "piece" | "fabric"
type WidthUnit = "cm" | "inch"

type Photo = { id: string; url: string; name: string | null }

type Answer = {
  spinning: Spinning | null
  wholesale_min: number | null
  wholesale_max: number | null
  retail_min: number | null
  retail_max: number | null
  note: string | null
  // Fabric albums. Optional: older responses do not carry them.
  fibre?: string | null
  width?: number | null
  width_unit?: WidthUnit | null
  metres_available?: number | null
  price_per_metre?: number | null
  min_length_m?: number | null
}

/** `prefilled`: JYT staff filled the answer in from the photos; it is not the partner's until he saves it. */
type Card = { key: string; photos: Photo[]; answered: boolean; prefilled?: boolean; answer: Answer | null }

type ReviewResponse = {
  review: {
    label: string | null
    usable: boolean
    expires_at: string | null
    folder_name?: string | null
    /** Absent on an older server: a piece album. */
    kind?: Kind
  }
  photo_count: number
  cards: Card[]
  answered_cards: number
}

type Draft = {
  spinning: Spinning | null
  wholesale_min: string
  wholesale_max: string
  retail_min: string
  retail_max: string
  note: string
  fibre: string
  width: string
  width_unit: WidthUnit
  metres_available: string
  price_per_metre: string
  min_length_m: string
}

const SPINNING: { value: Spinning; label: string; hint: string }[] = [
  { value: "hand_spun", label: "Hand-spun", hint: "हाथ से काता" },
  { value: "mill_spun", label: "Mill-spun", hint: "मशीन से काता" },
  { value: "not_sure", label: "Not sure", hint: "पता नहीं" },
]

const toDraft = (a: Answer | null): Draft => ({
  spinning: a?.spinning ?? null,
  wholesale_min: a?.wholesale_min != null ? String(a.wholesale_min) : "",
  wholesale_max: a?.wholesale_max != null ? String(a.wholesale_max) : "",
  retail_min: a?.retail_min != null ? String(a.retail_min) : "",
  retail_max: a?.retail_max != null ? String(a.retail_max) : "",
  note: a?.note ?? "",
  fibre: a?.fibre ?? "",
  width: a?.width != null ? String(a.width) : "",
  width_unit: a?.width_unit ?? "inch",
  metres_available: a?.metres_available != null ? String(a.metres_available) : "",
  price_per_metre: a?.price_per_metre != null ? String(a.price_per_metre) : "",
  min_length_m: a?.min_length_m != null ? String(a.min_length_m) : "",
})

const sameDraft = (a: Draft, b: Draft) =>
  (Object.keys(a) as (keyof Draft)[]).every((k) => (a[k] ?? "") === (b[k] ?? ""))

/** An empty box is sent as null, never as 0. Each album sends only its own questions. */
const toBody = (ids: string[], d: Draft, kind: Kind) =>
  kind === "fabric"
    ? {
        media_file_ids: ids,
        fibre: d.fibre.trim() || null,
        width: d.width.trim() || null,
        width_unit: d.width.trim() ? d.width_unit : null,
        metres_available: d.metres_available.trim() || null,
        price_per_metre: d.price_per_metre.trim() || null,
        min_length_m: d.min_length_m.trim() || null,
        note: d.note.trim() || null,
      }
    : {
        media_file_ids: ids,
        spinning: d.spinning,
        wholesale_min: d.wholesale_min.trim() || null,
        wholesale_max: d.wholesale_max.trim() || null,
        retail_min: d.retail_min.trim() || null,
        retail_max: d.retail_max.trim() || null,
        note: d.note.trim() || null,
      }

const rupees = (lo: number | null, hi: number | null) => {
  const f = (n: number) => `₹${n.toLocaleString("en-IN")}`
  if (lo != null && hi != null) return lo === hi ? f(lo) : `${f(lo)}–${f(hi)}`
  if (lo != null) return `from ${f(lo)}`
  if (hi != null) return `up to ${f(hi)}`
  return null
}

/** Digits only, so a phone keyboard can't put "₹" or "," into the number. */
const digits = (v: string) => v.replace(/[^\d]/g, "").slice(0, 8)

/** Digits with one dot and up to two decimals, for metres and width ("12.5"). */
const decimal = (v: string) => {
  const [whole, ...rest] = v.replace(/[^\d.]/g, "").split(".")
  return rest.length ? `${whole.slice(0, 6)}.${rest.join("").slice(0, 2)}` : whole.slice(0, 6)
}

const WIDTH_UNITS: { value: WidthUnit; label: string }[] = [
  { value: "inch", label: "inch" },
  { value: "cm", label: "cm" },
]

/** One labelled box with a unit after it, e.g. "How many metres do you have? [ 12.5 ] m". */
const UnitInput = ({
  label,
  hint,
  value,
  onChange,
  prefix,
  suffix,
  whole,
}: {
  label: string
  hint?: string
  value: string
  onChange: (v: string) => void
  prefix?: string
  suffix?: string
  whole?: boolean
}) => (
  <div className="flex flex-col gap-y-1.5">
    <Text size="small" weight="plus">
      {label} {hint && <span className="text-ui-fg-muted font-normal">· {hint}</span>}
    </Text>
    <div className="relative">
      {prefix && (
        <span className="text-ui-fg-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm">
          {prefix}
        </span>
      )}
      <Input
        inputMode={whole ? "numeric" : "decimal"}
        className={clx(prefix && "pl-7", suffix && "pr-14")}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(whole ? digits(e.target.value) : decimal(e.target.value))}
      />
      {suffix && (
        <span className="text-ui-fg-muted pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm">
          {suffix}
        </span>
      )}
    </div>
  </div>
)

const RangeInput = ({
  label,
  hint,
  min,
  max,
  onMin,
  onMax,
}: {
  label: string
  hint: string
  min: string
  max: string
  onMin: (v: string) => void
  onMax: (v: string) => void
}) => (
  <div className="flex flex-col gap-y-1.5">
    <Text size="small" weight="plus">
      {label} <span className="text-ui-fg-muted font-normal">· {hint}</span>
    </Text>
    <div className="flex items-center gap-x-2">
      <div className="relative flex-1">
        <span className="text-ui-fg-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm">₹</span>
        <Input
          inputMode="numeric"
          className="pl-7"
          placeholder="From"
          aria-label={`${label} from`}
          value={min}
          onChange={(e) => onMin(digits(e.target.value))}
        />
      </div>
      <span className="text-ui-fg-muted">–</span>
      <div className="relative flex-1">
        <span className="text-ui-fg-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm">₹</span>
        <Input
          inputMode="numeric"
          className="pl-7"
          placeholder="To"
          aria-label={`${label} to`}
          value={max}
          onChange={(e) => onMax(digits(e.target.value))}
        />
      </div>
    </div>
  </div>
)

/** Full-screen photo, for a close look at weave and finish. */
/**
 * A photo that shows a shimmer until it has loaded, and a retry if it fails —
 * partners open these on slow mobile data.
 */
const LoadingImage = ({
  src,
  alt,
  className,
  frameClassName,
  onClick,
}: {
  src: string
  alt: string
  className?: string
  frameClassName?: string
  onClick?: () => void
}) => {
  const [state, setState] = useState<"loading" | "done" | "failed">("loading")
  const [attempt, setAttempt] = useState(0)
  const ref = useRef<HTMLImageElement>(null)
  useEffect(() => {
    setState("loading")
    // Already in the browser cache: onLoad may have fired before React listened.
    if (ref.current?.complete && ref.current.naturalWidth > 0) setState("done")
  }, [src, attempt])
  const url = attempt ? `${src}${src.includes("?") ? "&" : "?"}r=${attempt}` : src
  return (
    <div className={clx("relative flex items-center justify-center", frameClassName)}>
      {state === "loading" && (
        <Skeleton className="absolute inset-0 size-full rounded-none opacity-60" />
      )}
      {state === "failed" ? (
        <button
          type="button"
          onClick={() => setAttempt((a) => a + 1)}
          className="text-ui-fg-on-color flex flex-col items-center gap-y-1 p-4 text-sm"
        >
          Photo did not load. Tap to try again.
        </button>
      ) : (
        <img
          ref={ref}
          src={url}
          alt={alt}
          onLoad={() => setState("done")}
          onError={() => setState("failed")}
          onClick={onClick}
          className={clx(className, "transition-opacity duration-300", state === "done" ? "opacity-100" : "opacity-0")}
        />
      )}
    </div>
  )
}

const PhotoViewer = ({ photos, start, onClose }: { photos: Photo[]; start: number; onClose: () => void }) => {
  const [i, setI] = useState(start)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
      if (e.key === "ArrowRight") setI((x) => Math.min(photos.length - 1, x + 1))
      if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [photos.length, onClose])
  const p = photos[i]
  return (
    <div role="dialog" aria-label="Photo" className="fixed inset-0 z-50 flex flex-col bg-black">
      <div className="flex items-center justify-between p-3 text-white">
        <span className="text-sm">
          {i + 1} / {photos.length}
        </span>
        <button aria-label="Close" onClick={onClose} className="rounded-full p-2 hover:bg-white/10">
          <XMark />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto" style={{ touchAction: "pinch-zoom" }}>
        <LoadingImage src={p.url} alt={p.name ?? "Photo"} frameClassName="size-full" className="max-h-full max-w-full object-contain" />
      </div>
      {photos.length > 1 && (
        <div className="flex justify-between p-3">
          <Button variant="secondary" disabled={i === 0} onClick={() => setI(i - 1)}>
            <ChevronLeft /> Previous photo
          </Button>
          <Button variant="secondary" disabled={i === photos.length - 1} onClick={() => setI(i + 1)}>
            Next photo <ChevronRight />
          </Button>
        </div>
      )}
    </div>
  )
}

export const AlbumReview = () => {
  const { token } = useParams()
  const qc = useQueryClient()
  const key = ["album-review", token]

  // From an app notification the URL holds the link id, not a token: the
  // signed-in partner routes answer with the same body.
  const base = token?.startsWith("arev_") ? `/partners/album-review-links/${token}` : `/partners/album-reviews/${token}`

  const { data, isPending, isError } = useQuery<ReviewResponse>({
    queryKey: key,
    queryFn: () => sdk.client.fetch<ReviewResponse>(base, { method: "GET" }),
    enabled: !!token,
    retry: false,
  })

  const save = useMutation({
    mutationFn: (body: ReturnType<typeof toBody>) =>
      sdk.client.fetch<ReviewResponse>(`${base}/cards`, { method: "POST", body }),
    onSuccess: (fresh) => qc.setQueryData(key, fresh),
  })

  const cards = data?.cards ?? []
  const kind: Kind = data?.review.kind === "fabric" ? "fabric" : "piece"
  const isFabric = kind === "fabric"
  /** What one card is called on this album. */
  const thing = isFabric ? "fabric" : "piece"
  const Thing = isFabric ? "Fabric" : "Piece"
  const [index, setIndex] = useState(0)
  // Back where they left off after a refresh: the remembered piece, else the first open one.
  const restored = useRef(false)
  useEffect(() => {
    if (restored.current || !token || !cards.length) return
    restored.current = true
    setIndex(startIndex(cards, readProgress(token).photo_id))
  }, [cards, token])
  const [photoIndex, setPhotoIndex] = useState(0)
  const [viewer, setViewer] = useState<number | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedFlash, setSavedFlash] = useState(false)

  const card = cards[Math.min(index, Math.max(0, cards.length - 1))]
  const saved = useMemo(() => toDraft(card?.answer ?? null), [card])
  const [draft, setDraft] = useState<Draft>(saved)
  // A new card (or a fresh server copy of this one) resets the form.
  useEffect(() => {
    // Typing not yet saved (from before a refresh) wins over the server copy.
    const unsaved = token && card ? readProgress(token).drafts[card.key] : undefined
    setDraft(unsaved ? { ...saved, ...(unsaved as Partial<Draft>) } : saved)
    setPhotoIndex(0)
    setError(null)
  }, [card?.key, saved, token])

  useEffect(() => {
    if (token && card && restored.current) rememberPiece(token, card.photos[0].id)
  }, [token, card])

  const dirty = !!card && !sameDraft(draft, saved)
  // A card staff filled in is still to do: Save is open even with nothing
  // changed. Kept apart from `dirty` so swiping past it does not confirm it.
  const needsSave = dirty || !!card?.prefilled

  // Keep unsaved typing on this phone until it is saved.
  useEffect(() => {
    if (!token || !card) return
    rememberDraft(token, card.key, dirty ? (draft as unknown as Record<string, string | null>) : null)
  }, [token, card, draft, dirty])

  // Warm the next piece's photo so a swipe shows it at once.
  useEffect(() => {
    const next = cards[index + 1]?.photos[0]?.url
    if (next) new Image().src = next
  }, [cards, index])

  const persist = async (ids: string[], d: Draft) => {
    setError(null)
    try {
      await save.mutateAsync(toBody(ids, d, kind))
      setSavedFlash(true)
      window.setTimeout(() => setSavedFlash(false), 1200)
      return true
    } catch (e: any) {
      setError(e?.message || "Could not save. Please check your internet and try again.")
      return false
    }
  }

  const go = async (to: number, opts?: { confirm?: boolean }) => {
    if (!card || to < 0 || to >= cards.length) return
    // Typing is always saved on the way out. A staff-filled card the partner
    // has not changed is saved only from the "Save & next" button (`confirm`).
    const mustSave = dirty || (!!opts?.confirm && !!card.prefilled)
    if (mustSave && !(await persist(card.photos.map((p) => p.id), draft))) return
    setIndex(to)
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  /** Club this card into the previous one: same piece, one answer. */
  const clubWithPrevious = async () => {
    if (!card || index === 0) return
    const prev = cards[index - 1]
    // Keep whichever answer exists, the previous card's first.
    const prevDraft = toDraft(prev.answer)
    const useDraft = prev.answered ? prevDraft : dirty || card.answered ? draft : prevDraft
    const ok = await persist([...prev.photos.map((p) => p.id), ...card.photos.map((p) => p.id)], useDraft)
    if (ok) setIndex(index - 1)
  }

  /** Take one photo out of this card: it becomes its own piece again. */
  const separate = async (photoId: string) => {
    if (!card || card.photos.length < 2) return
    const rest = card.photos.filter((p) => p.id !== photoId).map((p) => p.id)
    await persist(rest, draft)
  }

  // Swipe between pieces on the photo.
  const touch = useRef<{ x: number; y: number } | null>(null)
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0]
    touch.current = { x: t.clientX, y: t.clientY }
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = touch.current
    touch.current = null
    if (!s) return
    const t = e.changedTouches[0]
    const dx = t.clientX - s.x
    const dy = t.clientY - s.y
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return
    if (card && card.photos.length > 1) {
      // Inside a clubbed card, swipe walks its photos first.
      const next = photoIndex + (dx < 0 ? 1 : -1)
      if (next >= 0 && next < card.photos.length) {
        setPhotoIndex(next)
        return
      }
    }
    go(index + (dx < 0 ? 1 : -1))
  }

  if (isPending) {
    return (
      <Frame>
        <Skeleton className="h-6 w-48" />
        <Skeleton className="aspect-[4/5] w-full rounded-xl" />
        <Skeleton className="h-32 w-full rounded-xl" />
      </Frame>
    )
  }

  if (isError || !data) {
    return (
      <Frame>
        <Heading>Link not found</Heading>
        <Text className="text-ui-fg-subtle">Please ask us for a new link.</Text>
      </Frame>
    )
  }

  if (!data.review.usable) {
    return (
      <Frame>
        <Heading>This link has expired</Heading>
        <Text className="text-ui-fg-subtle">Thank you. Please ask us for a new link if you have more to tell us.</Text>
      </Frame>
    )
  }

  if (!card) {
    return (
      <Frame>
        <Heading>{data.review.label}</Heading>
        <Text className="text-ui-fg-subtle">There are no photos in this album yet.</Text>
      </Frame>
    )
  }

  const photo = card.photos[Math.min(photoIndex, card.photos.length - 1)]
  const done = data.answered_cards
  const pct = Math.round((done / Math.max(1, cards.length)) * 100)

  return (
    <Frame>
      <div className="flex flex-col gap-y-2">
        <Heading level="h1">{data.review.label}</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          {isFabric
            ? "For each fabric: what it is made of, the width, how many metres you have and your price for one metre. Photos of the same fabric? Tap “Same fabric as previous”."
            : "For each piece: hand-spun or mill-spun, and your price range per piece. Photos of the same piece? Tap “Same piece as previous”."}
        </Text>
        <div className="flex items-center justify-between gap-x-3">
          <Text size="small" weight="plus">
            {Thing} {index + 1} of {cards.length}
          </Text>
          <Text size="small" className="text-ui-fg-subtle">
            {done} answered
          </Text>
        </div>
        <div className="bg-ui-bg-subtle-pressed h-1.5 w-full overflow-hidden rounded-full" aria-hidden>
          <div className="bg-ui-fg-interactive h-full transition-all" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="bg-ui-bg-base shadow-elevation-card-rest overflow-hidden rounded-xl border">
        <div
          className="relative flex h-[58dvh] max-h-[640px] min-h-[300px] items-center justify-center bg-black"
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
        >
          <LoadingImage
            key={photo.id}
            src={photo.url}
            alt={photo.name ?? `${Thing} ${index + 1}`}
            frameClassName="size-full"
            className="max-h-full max-w-full cursor-zoom-in object-contain"
            onClick={() => setViewer(photoIndex)}
          />
          {card.answered && (
            <Badge color="green" size="small" className="absolute left-3 top-3">
              Answered
            </Badge>
          )}
          {card.prefilled && !card.answered && (
            <Badge color="orange" size="small" className="absolute left-3 top-3">
              Please check
            </Badge>
          )}
          {card.photos.length > 1 && (
            <Badge size="small" className="absolute right-3 top-3">
              {photoIndex + 1} / {card.photos.length} photos of this {thing}
            </Badge>
          )}
          <button
            aria-label={`Previous ${thing}`}
            disabled={index === 0 || save.isPending}
            onClick={() => go(index - 1)}
            className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white disabled:opacity-30"
          >
            <ChevronLeft />
          </button>
          <button
            aria-label={`Next ${thing}`}
            disabled={index === cards.length - 1 || save.isPending}
            onClick={() => go(index + 1)}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white disabled:opacity-30"
          >
            <ChevronRight />
          </button>
        </div>

        {card.photos.length > 1 && (
          <div className="flex gap-x-2 overflow-x-auto p-3">
            {card.photos.map((p, i) => (
              <div key={p.id} className="relative shrink-0">
                <button
                  onClick={() => setPhotoIndex(i)}
                  className={clx(
                    "block size-16 overflow-hidden rounded-md border-2",
                    i === photoIndex ? "border-ui-fg-interactive" : "border-transparent"
                  )}
                  aria-label={`Photo ${i + 1}`}
                >
                  <LoadingImage src={p.url} alt="" frameClassName="size-full" className="size-full object-cover" />
                </button>
                <button
                  onClick={() => separate(p.id)}
                  disabled={save.isPending}
                  className="bg-ui-bg-base text-ui-fg-subtle absolute -right-1 -top-1 rounded-full border p-0.5"
                  aria-label={`Not the same ${thing}: separate this photo`}
                  title={`Not the same ${thing}`}
                >
                  <XMark className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-col gap-y-4 p-4">
          {card.prefilled && (
            <div className="bg-ui-bg-highlight border-ui-border-interactive rounded-lg border p-3" role="status">
              <Text size="small" weight="plus">
                We filled this in from your photos. Check it and save.
              </Text>
              <Text size="small" className="text-ui-fg-muted">
                हमने आपकी फोटो देखकर यह भरा है। जाँच लें और सेव करें।
              </Text>
            </div>
          )}
          {isFabric ? (
            <>
              <UnitInput
                label="Price for one metre (₹)"
                hint="एक मीटर का दाम"
                prefix="₹"
                whole
                value={draft.price_per_metre}
                onChange={(v) => setDraft({ ...draft, price_per_metre: v })}
              />
              <UnitInput
                label="How many metres do you have?"
                hint="कितने मीटर हैं"
                suffix="metres"
                value={draft.metres_available}
                onChange={(v) => setDraft({ ...draft, metres_available: v })}
              />
              <div className="flex flex-col gap-y-1.5">
                <Text size="small" weight="plus">
                  Width <span className="text-ui-fg-muted font-normal">· चौड़ाई (पना)</span>
                </Text>
                <div className="flex items-center gap-x-2">
                  <Input
                    inputMode="decimal"
                    className="flex-1"
                    aria-label="Width"
                    value={draft.width}
                    onChange={(e) => setDraft({ ...draft, width: decimal(e.target.value) })}
                  />
                  {WIDTH_UNITS.map((u) => (
                    <button
                      key={u.value}
                      type="button"
                      onClick={() => setDraft({ ...draft, width_unit: u.value })}
                      aria-pressed={draft.width_unit === u.value}
                      className={clx(
                        "min-h-[40px] min-w-[56px] rounded-lg border px-3 text-sm font-medium",
                        draft.width_unit === u.value
                          ? "border-ui-fg-interactive bg-ui-bg-interactive text-ui-fg-on-color"
                          : "bg-ui-bg-base text-ui-fg-base"
                      )}
                    >
                      {u.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-y-1.5">
                <Text size="small" weight="plus">
                  What is it made of? <span className="text-ui-fg-muted font-normal">· किस धागे का है</span>
                </Text>
                <Input
                  placeholder="Cotton, silk, wool…"
                  aria-label="What is it made of?"
                  maxLength={80}
                  value={draft.fibre}
                  onChange={(e) => setDraft({ ...draft, fibre: e.target.value })}
                />
              </div>
              <UnitInput
                label="Smallest length you will sell"
                hint="optional · कम से कम कितना"
                suffix="metres"
                value={draft.min_length_m}
                onChange={(v) => setDraft({ ...draft, min_length_m: v })}
              />
            </>
          ) : (
            <>
          <div className="flex flex-col gap-y-1.5">
            <Text size="small" weight="plus">
              Spinning <span className="text-ui-fg-muted font-normal">· कताई</span>
            </Text>
            <div className="grid grid-cols-3 gap-2">
              {SPINNING.map((s) => (
                <button
                  key={s.value}
                  onClick={() => setDraft({ ...draft, spinning: draft.spinning === s.value ? null : s.value })}
                  aria-pressed={draft.spinning === s.value}
                  className={clx(
                    "flex min-h-[52px] flex-col items-center justify-center rounded-lg border px-2 text-sm font-medium",
                    draft.spinning === s.value
                      ? "border-ui-fg-interactive bg-ui-bg-interactive text-ui-fg-on-color"
                      : "bg-ui-bg-base text-ui-fg-base"
                  )}
                >
                  {s.label}
                  <span className="text-xs font-normal opacity-80">{s.hint}</span>
                </button>
              ))}
            </div>
          </div>

          <RangeInput
            label="Wholesale price"
            hint="थोक, per piece"
            min={draft.wholesale_min}
            max={draft.wholesale_max}
            onMin={(v) => setDraft({ ...draft, wholesale_min: v })}
            onMax={(v) => setDraft({ ...draft, wholesale_max: v })}
          />
          <RangeInput
            label="Retail price"
            hint="खुदरा, per piece"
            min={draft.retail_min}
            max={draft.retail_max}
            onMin={(v) => setDraft({ ...draft, retail_min: v })}
            onMax={(v) => setDraft({ ...draft, retail_max: v })}
          />
            </>
          )}
          <Textarea
            placeholder="Anything else? (optional)"
            value={draft.note}
            rows={2}
            onChange={(e) => setDraft({ ...draft, note: e.target.value })}
          />

          {error && (
            <Text size="small" className="text-ui-fg-error">
              {error}
            </Text>
          )}

          <div className="flex flex-col gap-2 sm:flex-row sm:justify-between">
            <Button
              variant="secondary"
              disabled={index === 0 || save.isPending}
              onClick={clubWithPrevious}
              title={`This photo shows the same ${thing} as the one before`}
            >
              <SquaresPlus /> Same {thing} as previous
            </Button>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                className="flex-1"
                disabled={!needsSave || save.isPending}
                onClick={() => persist(card.photos.map((p) => p.id), draft)}
              >
                {savedFlash ? "Saved ✓" : "Save"}
              </Button>
              <Button
                className="flex-1"
                isLoading={save.isPending}
                disabled={index === cards.length - 1 && !needsSave}
                onClick={() =>
                  index === cards.length - 1 ? persist(card.photos.map((p) => p.id), draft) : go(index + 1, { confirm: true })
                }
              >
                {index === cards.length - 1 ? "Save" : "Save & next"} <ChevronRight />
              </Button>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-y-3">
        <Button variant="transparent" onClick={() => setShowAll(!showAll)}>
          {showAll ? `Hide all ${thing}s` : `See all ${cards.length} ${thing}s`}
        </Button>
        {showAll && (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {cards.map((c, i) => {
              const price = isFabric
                ? c.answer?.price_per_metre != null
                  ? `₹${c.answer.price_per_metre.toLocaleString("en-IN")} / m`
                  : null
                : rupees(c.answer?.wholesale_min ?? null, c.answer?.wholesale_max ?? null)
              return (
                <button
                  key={c.key}
                  onClick={() => go(i)}
                  className={clx(
                    "relative overflow-hidden rounded-lg border-2 text-left",
                    i === index ? "border-ui-fg-interactive" : "border-transparent"
                  )}
                >
                  <LoadingImage src={c.photos[0].url} alt="" frameClassName="aspect-square w-full" className="size-full object-cover" />
                  {c.photos.length > 1 && (
                    <span className="absolute right-1 top-1 rounded bg-black/60 px-1 text-xs text-white">
                      ×{c.photos.length}
                    </span>
                  )}
                  {c.answered && (
                    <span className="absolute left-1 top-1 rounded bg-green-600 px-1 text-xs text-white">✓</span>
                  )}
                  {price && (
                    <span className="absolute inset-x-0 bottom-0 bg-black/60 px-1 text-xs text-white">{price}</span>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {viewer != null && <PhotoViewer photos={card.photos} start={viewer} onClose={() => setViewer(null)} />}
    </Frame>
  )
}

const Frame = ({ children }: { children: React.ReactNode }) => (
  <div className="bg-ui-bg-subtle min-h-dvh">
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-y-4 px-3 py-4 sm:py-8">
      <div className="flex items-center gap-x-2">
        <AvatarBox />
      </div>
      {children}
    </div>
  </div>
)
