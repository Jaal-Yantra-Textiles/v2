"use client"

import { acceptMadeToOrderTerms } from "@lib/data/cart"
import { MADE_TO_ORDER_TERMS_TEXT } from "@lib/util/made-to-order"
import { useState } from "react"

/**
 * #2732 — the "made to order, no change of mind" tick, shown above Place
 * Order on a cart that has something made for this buyer. Ticking records it
 * on the cart (server timestamp); the order inherits it. Unticking only
 * blocks the button again here — a recorded tick stays on the cart.
 */
export default function MadeToOrderTerms({
  cartId,
  accepted,
  onChange,
}: {
  cartId: string
  accepted: boolean
  onChange: (accepted: boolean) => void
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const toggle = async (next: boolean) => {
    setError(null)
    if (!next) {
      onChange(false)
      return
    }
    setSaving(true)
    try {
      await acceptMadeToOrderTerms(cartId)
      onChange(true)
    } catch (e: any) {
      setError(e?.message || "Could not save your answer. Please try again.")
      onChange(false)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="mb-4 rounded-lg border border-ui-border-base bg-ui-bg-subtle p-4"
      data-testid="made-to-order-terms"
    >
      <label className="flex cursor-pointer items-start gap-3 text-sm text-ui-fg-base">
        <input
          type="checkbox"
          className="mt-0.5 h-5 w-5 shrink-0 accent-ui-fg-base"
          checked={accepted}
          disabled={saving}
          onChange={(e) => toggle(e.target.checked)}
          data-testid="made-to-order-terms-checkbox"
        />
        <span>
          <strong className="block font-medium">Made to order</strong>
          {MADE_TO_ORDER_TERMS_TEXT}
        </span>
      </label>
      {error && (
        <p className="mt-2 text-sm text-ui-fg-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
