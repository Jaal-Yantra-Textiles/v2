import { FocusEvent, MouseEvent, PointerEvent, useMemo, useRef, useState } from "react"

import type { BoardTile } from "../../../../../lib/design-board"
import { type DesignPlan, planSteps, stepOfTile, tilesOfStep } from "../../../../../lib/design-plan"

const STEP = "data-step"
const TILE = "data-tile"

/**
 * One activity and its tiles, kept bright together while the rest fade.
 *
 * A mouse or the keyboard shows it for as long as it is there; a tap keeps it
 * until the same one is tapped again. Only `data-` marks change, and the CSS
 * behind them touches opacity and outline alone: nothing moves.
 */
export const usePlanHighlight = (plan: DesignPlan | null, tiles: BoardTile[]) => {
  const [over, setOver] = useState<string | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const [tapped, setTapped] = useState<string | null>(null)
  const touch = useRef(false)

  const steps = useMemo(() => (plan ? planSteps(plan) : []), [plan])
  const tilesOf = useMemo(
    () => new Map(steps.map((s) => [s.id, tilesOfStep(s, tiles, plan?.partners ?? [])])),
    [steps, tiles, plan]
  )
  const wanted = over ?? focused ?? tapped
  const active = steps.some((s) => s.id === wanted) ? wanted : null
  // A step with no tile of its own (a courier's trip) fades nothing.
  const bright = active && tilesOf.get(active)?.size ? tilesOf.get(active)! : null

  const stepAt = (el: EventTarget): string | null | undefined => {
    const hit = (el as HTMLElement).closest?.(`[${STEP}],[${TILE}]`)
    if (!hit) return undefined
    return hit.getAttribute(STEP) ?? stepOfTile(hit.getAttribute(TILE)!, steps, tilesOf)
  }

  return {
    active,
    dimmed: !!bright,
    /** For the element around the list and the board. */
    area: plan
      ? {
          "data-dim": bright ? "" : undefined,
          onPointerDown: (e: PointerEvent) => {
            touch.current = e.pointerType === "touch"
          },
          onPointerOver: (e: PointerEvent) => {
            if (e.pointerType === "touch") return
            const step = stepAt(e.target)
            // In the gap between two tiles the last one stays, so crossing it does not blink.
            if (step !== undefined) setOver(step)
          },
          onPointerLeave: (e: PointerEvent) => {
            setOver(null)
            // A closed drawer gives the focus back to its row; a mouse that leaves still restores everything.
            if (e.pointerType !== "touch") setFocused(null)
          },
          onFocus: (e: FocusEvent) => {
            if ((e.target as HTMLElement).matches(":focus-visible")) setFocused(stepAt(e.target) ?? null)
          },
          onBlur: () => setFocused(null),
          onClick: (e: MouseEvent) => {
            if (!touch.current) return
            // A photo or button on a tile keeps doing what it does.
            const tile = (e.target as HTMLElement).closest(`[${TILE}]`)
            if (tile && (e.target as HTMLElement).closest("a,button")) return
            const step = stepAt(e.target)
            if (step) setTapped((cur) => (cur === step ? null : step))
          },
        }
      : {},
    tile: (key: string) => (plan ? { [TILE]: key, "data-lit": bright?.has(key) ? "" : undefined } : {}),
    row: (id: string) => ({ [STEP]: id, "data-lit": active === id ? "" : undefined }),
    /** The last press was a finger: it selects, and does not open. */
    isTouch: () => touch.current,
  }
}

export type PlanHighlight = ReturnType<typeof usePlanHighlight>
