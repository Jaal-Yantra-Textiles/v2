import { HttpTypes } from "@medusajs/types"
import { clx } from "@medusajs/ui"
import Modal from "@modules/common/components/modal"
import React, { useEffect, useMemo, useState } from "react"
import {
  isVisualOption,
  joinPack,
  optionSwatches,
  parsePack,
  splitPacks,
  type OptionSwatch,
} from "./option-swatches"

type OptionSelectProps = {
  option: HttpTypes.StoreProductOption
  current: string | undefined
  updateOption: (title: string, value: string) => void
  title: string
  disabled: boolean
  /** The product's variants: where each colour's photo and hex are found. */
  variants?: HttpTypes.StoreProductVariant[]
  /**
   * Show every colour inline instead of the first few plus "View all". Used
   * inside the phone's options sheet, which is already a pop-up.
   */
  showAll?: boolean
  "data-testid"?: string
}

/**
 * Option values are admin-entered and can be long ("Small Tunic — Kala Cotton
 * & Linen / Kala Cotton Red"). Long plain values take a full row and wrap to
 * at most two lines.
 */
const LONG_VALUE = 18

/** How many colours sit on the page before the rest move into "View all". */
const INLINE_COUNT = 4

/**
 * A colour option draws as round swatches: the colour's own photo when its
 * variants have one, else its hex (option value or variant `metadata.hex`).
 * Anything else (Size, Length, or colours with neither) stays an ordinary
 * button.
 *
 * On the page only the first few colours show, always including the chosen
 * one; the rest open in a pop-up where the chosen colour is ringed.
 *
 * The name always stays under the swatch: a bare circle is unreadable to a
 * screen reader and ambiguous between close shades.
 */
const OptionSelect: React.FC<OptionSelectProps> = ({
  option,
  current,
  updateOption,
  title,
  variants,
  showAll = false,
  "data-testid": dataTestId,
  disabled,
}) => {
  const swatches = useMemo(
    () => optionSwatches(option, variants ?? []),
    [option, variants]
  )
  const visual = isVisualOption(swatches)
  // "Seafoam" + "Seafoam · 12 m pack" become one swatch and a pack choice.
  const split = useMemo(
    () => (visual ? splitPacks(swatches) : null),
    [visual, swatches]
  )
  const picked = split ? parsePack(current, split) : null
  const [suffix, setSuffix] = useState(picked?.suffix ?? "")
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (picked && current) setSuffix(picked.suffix)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current])

  if (!visual) {
    return (
      <div className="flex flex-col gap-y-3">
        <span className="text-sm">Select {title}</span>
        <div className="flex flex-wrap gap-2" data-testid={dataTestId}>
          {swatches.map((v) => (
            <button
              onClick={() => updateOption(option.id, v.value)}
              key={v.value}
              title={v.value}
              aria-label={v.value}
              className={clx(
                "border-ui-border-base bg-ui-bg-subtle border text-small-regular min-h-10 rounded-rounded px-3 py-2 flex-1 min-w-[4.5rem] max-w-full flex items-center justify-center gap-x-2 text-center leading-tight",
                {
                  "basis-full": v.value.length > LONG_VALUE,
                  "border-ui-border-interactive": v.value === current,
                  "hover:shadow-elevation-card-rest transition-shadow ease-in-out duration-150":
                    v.value !== current,
                }
              )}
              disabled={disabled}
              data-testid="option-button"
            >
              <span className="min-w-0 break-words line-clamp-2">{v.value}</span>
            </button>
          ))}
        </div>
      </div>
    )
  }

  const plainLabel = split?.suffixes.some((x) => /\bm\b.*pack/i.test(x))
    ? "By the metre"
    : "Single"
  const tiles = split ? split.bases : swatches
  const selectedBase = split ? picked?.base : current

  const choose = (base: string) => {
    if (!split) return updateOption(option.id, base)
    const full = joinPack(base, suffix)
    updateOption(option.id, split.values.has(full) ? full : base)
  }
  const chooseSuffix = (next: string) => {
    setSuffix(next)
    if (split && picked?.base) {
      const full = joinPack(picked.base, next)
      if (split.values.has(full)) updateOption(option.id, full)
    }
  }

  // The chosen colour always stays visible on the page.
  const inline = (() => {
    if (showAll || tiles.length <= INLINE_COUNT) return tiles
    const first = tiles.slice(0, INLINE_COUNT)
    const sel = tiles.find((t) => t.value === selectedBase)
    if (!sel || first.includes(sel)) return first
    return [sel, ...tiles.filter((t) => t !== sel).slice(0, INLINE_COUNT - 1)]
  })()
  const hidden = tiles.length - inline.length

  const packChoice = split ? (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Pack">
      {["", ...split.suffixes].map((x) => (
        <button
          key={x || "plain"}
          type="button"
          role="radio"
          aria-checked={suffix === x}
          disabled={disabled}
          onClick={() => chooseSuffix(x)}
          data-testid="pack-button"
          className={clx(
            "rounded-full border px-3 py-1 text-xs",
            suffix === x
              ? "border-ui-border-interactive bg-ui-bg-base font-medium"
              : "border-ui-border-base bg-ui-bg-subtle"
          )}
        >
          {x || plainLabel}
        </button>
      ))}
    </div>
  ) : null

  const swatch = (s: OptionSwatch, onPick: () => void, fluid = false) => {
    const selected = s.value === selectedBase
    return (
      <button
        key={s.value}
        type="button"
        role="radio"
        aria-checked={selected}
        onClick={onPick}
        disabled={disabled}
        data-testid="option-button"
        title={s.value}
        className={clx(
          "group flex flex-col items-center gap-y-1.5 text-center",
          fluid ? "w-full min-w-0" : "w-[4.5rem]"
        )}
      >
        <span
          className={clx(
            "relative block overflow-hidden rounded-full border bg-ui-bg-base",
            fluid ? "aspect-square w-full max-w-14" : "size-14",
            "ring-offset-2 ring-offset-white transition-shadow duration-150",
            selected
              ? "border-transparent ring-2 ring-ui-fg-base"
              : "border-ui-border-base group-hover:ring-1 group-hover:ring-ui-border-strong"
          )}
        >
          {s.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={s.image}
              alt=""
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : s.hex ? (
            <span
              aria-hidden="true"
              className="absolute inset-0"
              style={{ backgroundColor: s.hex }}
            />
          ) : (
            <span
              aria-hidden="true"
              className="absolute inset-0 grid place-items-center text-ui-fg-muted text-xs"
            >
              —
            </span>
          )}
        </span>
        <span
          className={clx(
            "text-xs leading-tight break-words line-clamp-2",
            selected ? "font-medium text-ui-fg-base" : "text-ui-fg-subtle"
          )}
        >
          {s.value}
        </span>
      </button>
    )
  }

  return (
    <div className="flex flex-col gap-y-3">
      <span className="text-sm">
        Select {title}
        {current ? <span className="text-ui-fg-subtle">: {current}</span> : null}
      </span>
      {packChoice}
      <div
        className={clx(
          "gap-x-2 gap-y-3",
          showAll
            ? "grid grid-cols-4 xsmall:grid-cols-5 justify-items-center"
            : "grid grid-cols-5"
        )}
        data-testid={dataTestId}
        role="radiogroup"
        aria-label={title}
      >
        {inline.map((s) => swatch(s, () => choose(s.value), !showAll))}
        {hidden > 0 ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            disabled={disabled}
            data-testid="option-view-all"
            className="group flex w-full min-w-0 flex-col items-center gap-y-1.5 text-center"
          >
            <span className="grid aspect-square w-full max-w-14 place-items-center rounded-full border border-dashed border-ui-border-strong bg-ui-bg-subtle text-sm font-medium group-hover:bg-ui-bg-base">
              +{hidden}
            </span>
            <span className="text-xs leading-tight text-ui-fg-subtle">
              View all
            </span>
          </button>
        ) : null}
      </div>

      {hidden > 0 ? (
        <Modal
          isOpen={open}
          close={() => setOpen(false)}
          size="large"
          data-testid="option-all-modal"
        >
          <Modal.Title>
            <span>
              {title} · {tiles.length}
              {current ? (
                <span className="text-ui-fg-subtle text-sm font-normal">
                  {"  "}Selected: {current}
                </span>
              ) : null}
            </span>
          </Modal.Title>
          <div
            className="flex min-h-0 flex-col gap-y-4 overflow-y-auto overscroll-contain pt-4"
            data-lenis-prevent
          >
            {packChoice}
            <div
              className="grid grid-cols-4 xsmall:grid-cols-5 small:grid-cols-6 gap-x-2 gap-y-4 justify-items-center"
              role="radiogroup"
              aria-label={title}
            >
              {tiles.map((s) =>
                swatch(s, () => {
                  choose(s.value)
                  setOpen(false)
                })
              )}
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  )
}

export default OptionSelect
