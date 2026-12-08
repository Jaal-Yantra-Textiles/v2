import { Badge, Button, Heading, Input, Select, Text } from "@medusajs/ui"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { sdk } from "../../lib/config"
import type { WizardProductLine } from "./design-order-draft"

/**
 * #2595 — put SHOP PRODUCTS on a design order, beside (or instead of) designs.
 *
 * Chirag's order is the case: two shirts we already list and one new trouser.
 * A product line keeps the shop name and size, and is either taken FROM STOCK
 * (the piece is set aside when the order is placed, so the shop can't sell a
 * one-of-one twice) or MADE TO ORDER (a run for that product when the order is
 * produced; the partner is named then, as for design lines).
 *
 * The price is in the ORDER's currency, which is chosen on the next step.
 */

type ProductHit = {
  id: string
  title: string
  thumbnail?: string | null
  variants?: Array<{ id: string; title?: string | null; sku?: string | null }> | null
}

/** Medusa names a size-less product's only variant "Default variant". */
const sizeOf = (title?: string | null) => {
  const t = String(title ?? "").trim()
  return !t || /^default( variant| title)?$/i.test(t) ? null : t
}

export const lineLabel = (productTitle: string, variantTitle?: string | null) => {
  const size = sizeOf(variantTitle)
  return size ? `${productTitle} (${size})` : productTitle
}

export const ProductLinesPicker = ({
  lines,
  onChange,
}: {
  lines: WizardProductLine[]
  onChange: (next: WizardProductLine[]) => void
}) => {
  const [q, setQ] = useState("")
  const [debounced, setDebounced] = useState("")
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 300)
    return () => clearTimeout(t)
  }, [q])

  // A search box's results, not page data: it only runs once something is typed.
  const { data, isFetching } = useQuery({
    queryKey: ["design-order-product-search", debounced],
    queryFn: () =>
      sdk.admin.product.list({
        q: debounced,
        limit: 8,
        fields: "id,title,thumbnail,variants.id,variants.title,variants.sku",
      } as any),
    enabled: debounced.length >= 2,
    placeholderData: keepPreviousData,
  })
  const hits: ProductHit[] = debounced.length >= 2 ? ((data as any)?.products ?? []) : []

  const onOrder = new Set(lines.map((l) => l.variant_id))
  const add = (p: ProductHit, v: { id: string; title?: string | null }) => {
    if (onOrder.has(v.id)) return
    onChange([
      ...lines,
      { variant_id: v.id, label: lineLabel(p.title, v.title), price: "", quantity: 1, fulfil: "stock" },
    ])
  }
  const update = (variantId: string, patch: Partial<WizardProductLine>) =>
    onChange(lines.map((l) => (l.variant_id === variantId ? { ...l, ...patch } : l)))
  const remove = (variantId: string) => onChange(lines.filter((l) => l.variant_id !== variantId))

  return (
    <div className="flex flex-col gap-y-3 border-t border-ui-border-base pt-4">
      <div className="flex flex-col gap-y-1">
        <Heading level="h2">Shop products</Heading>
        <Text size="small" leading="compact" className="max-w-prose text-ui-fg-subtle">
          Something we already sell? Add it here instead of making a design for it. The buyer
          sees the shop name and size. Prices are in the order's currency (chosen next).
        </Text>
      </div>

      <Input
        size="small"
        type="search"
        placeholder="Search shop products…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />

      {debounced.length >= 2 && (
        <div className="flex flex-col divide-y divide-ui-border-base rounded-md border border-ui-border-base">
          {isFetching && !hits.length ? (
            <Text size="small" className="px-3 py-2 text-ui-fg-subtle">
              Searching…
            </Text>
          ) : !hits.length ? (
            <Text size="small" className="px-3 py-2 text-ui-fg-subtle">
              No shop products match "{debounced}".
            </Text>
          ) : (
            hits.map((p) => (
              <div key={p.id} className="flex flex-col gap-y-2 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-x-2">
                  {p.thumbnail ? (
                    <img src={p.thumbnail} alt="" className="h-8 w-8 shrink-0 rounded object-cover" />
                  ) : null}
                  <Text size="small" weight="plus" className="truncate">
                    {p.title}
                  </Text>
                </div>
                <div className="flex flex-wrap gap-1">
                  {(p.variants ?? []).map((v) => (
                    <Button
                      key={v.id}
                      size="small"
                      variant="secondary"
                      type="button"
                      disabled={onOrder.has(v.id)}
                      onClick={() => add(p, v)}
                    >
                      {onOrder.has(v.id) ? "Added" : `Add ${sizeOf(v.title) ?? ""}`.trim()}
                    </Button>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {lines.length > 0 && (
        <div className="flex flex-col gap-y-2">
          {lines.map((l) => (
            <div
              key={l.variant_id}
              className="flex flex-col gap-2 rounded-md border border-ui-border-base bg-ui-bg-subtle px-3 py-2 md:flex-row md:items-center"
            >
              <div className="flex min-w-0 flex-1 items-center gap-x-2">
                <Badge size="2xsmall" color="blue">
                  Shop
                </Badge>
                <Text size="small" weight="plus" className="truncate">
                  {l.label}
                </Text>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  size="small"
                  type="number"
                  min={0}
                  step="any"
                  placeholder="Price"
                  aria-label={`Price for ${l.label}`}
                  className="w-28"
                  value={l.price}
                  onChange={(e) => update(l.variant_id, { price: e.target.value })}
                />
                <Input
                  size="small"
                  type="number"
                  min={1}
                  aria-label={`Quantity of ${l.label}`}
                  className="w-16"
                  value={String(l.quantity)}
                  onChange={(e) =>
                    update(l.variant_id, { quantity: Math.max(1, Math.floor(Number(e.target.value) || 1)) })
                  }
                />
                <Select
                  size="small"
                  value={l.fulfil}
                  onValueChange={(v) => update(l.variant_id, { fulfil: v as "stock" | "make" })}
                >
                  <Select.Trigger className="w-40" aria-label={`How ${l.label} is supplied`}>
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value="stock">From stock</Select.Item>
                    <Select.Item value="make">Make to order</Select.Item>
                  </Select.Content>
                </Select>
                <Button size="small" variant="transparent" type="button" onClick={() => remove(l.variant_id)}>
                  Remove
                </Button>
              </div>
            </div>
          ))}
          <Text size="xsmall" leading="compact" className="max-w-prose text-ui-fg-muted">
            From stock sets the piece aside when the order is placed. Make to order gets a
            production run when you produce the order.
          </Text>
        </div>
      )}
    </div>
  )
}
