import { Button, Container, Heading, Input, Text, toast, usePrompt } from "@medusajs/ui"
import { useState } from "react"
import { useNavigate, useParams } from "react-router-dom"

import { SectionSkeleton } from "../../../components/common/skeleton"
import { SingleColumnPage } from "../../../components/layout/pages"
import {
  draftBuyerName,
  useConvertPartnerDraftOrder,
  useDeletePartnerDraftOrder,
  useEditPartnerDraftItems,
  usePartnerDraftOrder,
} from "../../../hooks/api/partner-draft-orders"
import { getStylizedAmount } from "../../../lib/money-amount-helpers"
import { AddDraftItems, DraftCoupons, DraftShipping } from "./draft-extras"

/**
 * One draft order (#2943): change its lines, shipping and coupons, then turn it
 * into a real order. Payment and shipping happen on that order's own page, the same
 * as every other order.
 */
export const DraftDetail = () => {
  const { draftId = "" } = useParams()
  const navigate = useNavigate()
  const prompt = usePrompt()
  const { draft_order: d, isPending, isError } = usePartnerDraftOrder(draftId)
  const edit = useEditPartnerDraftItems(draftId)
  const convert = useConvertPartnerDraftOrder(draftId)
  const remove = useDeletePartnerDraftOrder(draftId)
  const [qty, setQty] = useState<Record<string, string>>({})
  const [price, setPrice] = useState<Record<string, string>>({})

  if (isPending) {
    return (
      <SingleColumnPage widgets={{ before: [], after: [] }}>
        <SectionSkeleton rows={4} amount />
      </SingleColumnPage>
    )
  }
  if (isError || !d) {
    return (
      <SingleColumnPage widgets={{ before: [], after: [] }}>
        <Container>
          <Text size="small" className="text-ui-fg-error">
            This draft wasn't found. It may already be an order.
          </Text>
        </Container>
      </SingleColumnPage>
    )
  }

  const money = (n?: number | null) => (n != null ? getStylizedAmount(Number(n), d.currency_code) : "—")
  const changes = (d.items ?? [])
    .map((it) => {
      const q = qty[it.id]
      const p = price[it.id]
      const upd: { id: string; quantity?: number; unit_price?: number } = { id: it.id }
      if (q !== undefined && q !== "" && Number(q) !== it.quantity && Number(q) >= 0) {
        upd.quantity = Math.floor(Number(q))
      }
      if (p !== undefined && p !== "" && Number(p) !== Number(it.unit_price) && Number(p) >= 0) {
        upd.unit_price = Number(p)
      }
      return upd
    })
    .filter((u) => u.quantity !== undefined || u.unit_price !== undefined)

  const saveLines = async () => {
    try {
      await edit.mutateAsync({ update: changes })
      setQty({})
      setPrice({})
      toast.success("Draft updated")
    } catch (e: any) {
      toast.error(e?.message ?? "Couldn't update the draft.")
    }
  }

  const toOrder = async () => {
    const ok = await prompt({
      title: "Turn this draft into an order?",
      description:
        "Stock is reserved for tracked products. You take payment and ship from the order's page.",
      confirmText: "Turn into order",
      cancelText: "Not yet",
    })
    if (!ok) return
    try {
      const { order } = await convert.mutateAsync()
      toast.success(`Order #${order.display_id ?? ""} created`)
      navigate(`/orders/${order.id}`, { replace: true })
    } catch (e: any) {
      toast.error(e?.message ?? "Couldn't turn the draft into an order.")
    }
  }

  const discard = async () => {
    const ok = await prompt({
      title: "Delete this draft?",
      description: "The draft is thrown away. Your customer is not told.",
      confirmText: "Delete draft",
      cancelText: "Keep it",
    })
    if (!ok) return
    try {
      await remove.mutateAsync()
      toast.success("Draft deleted")
      navigate("/orders/drafts", { replace: true })
    } catch (e: any) {
      toast.error(e?.message ?? "Couldn't delete the draft.")
    }
  }

  const ship = d.shipping_address
  return (
    <SingleColumnPage widgets={{ before: [], after: [] }}>
      <Container className="divide-y p-0">
        <div className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Heading>Draft #{d.display_id ?? d.id.slice(-6)}</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              For {draftBuyerName(d)}
              {d.email ? ` · ${d.email}` : ""}
            </Text>
          </div>
          <div className="flex gap-x-2">
            <Button size="small" variant="secondary" onClick={discard} isLoading={remove.isPending}>
              Delete draft
            </Button>
            <Button
              size="small"
              onClick={toOrder}
              isLoading={convert.isPending}
              disabled={!(d.items ?? []).length || changes.length > 0}
            >
              Turn into order
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-y-2 px-6 py-4">
          <div className="flex items-center justify-between">
            <Text size="small" weight="plus">
              Items
            </Text>
            <AddDraftItems draft={d} disabled={changes.length > 0} />
          </div>
          {(d.items ?? []).map((it) => (
            <div key={it.id} className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                <Text size="small" weight="plus" className="truncate">
                  {it.title}
                </Text>
                {it.subtitle ? (
                  <Text size="xsmall" className="text-ui-fg-subtle truncate">
                    {it.subtitle}
                  </Text>
                ) : null}
              </div>
              <Input
                aria-label="Quantity"
                className="w-20"
                type="number"
                min={0}
                value={qty[it.id] ?? String(it.quantity)}
                onChange={(e) => setQty((q) => ({ ...q, [it.id]: e.target.value }))}
              />
              <Input
                aria-label="Price each"
                className="w-28"
                type="number"
                min={0}
                value={price[it.id] ?? String(it.unit_price)}
                onChange={(e) => setPrice((p) => ({ ...p, [it.id]: e.target.value }))}
              />
              <Text size="small" className="ml-auto w-24 shrink-0 text-right">
                {money(it.total)}
              </Text>
            </div>
          ))}
          {changes.length ? (
            <div className="flex items-center justify-end gap-x-2 pt-2">
              <Text size="xsmall" className="text-ui-fg-subtle">
                Quantity 0 removes the item.
              </Text>
              <Button size="small" variant="secondary" onClick={saveLines} isLoading={edit.isPending}>
                Save changes
              </Button>
            </div>
          ) : null}
        </div>

        <DraftShipping draft={d} disabled={changes.length > 0} />
        <DraftCoupons draft={d} disabled={changes.length > 0} />

        <div className="flex flex-col gap-y-1 px-6 py-4">
          {(
            [
              ["Items", d.item_subtotal ?? d.subtotal],
              ["Shipping", d.shipping_total],
              ["Tax", d.tax_total],
              ...(Number(d.discount_total) > 0 ? [["Discount", -Number(d.discount_total)] as const] : []),
            ] as const
          ).map(([label, v]) => (
            <div key={label} className="flex justify-between">
              <Text size="small" className="text-ui-fg-subtle">
                {label}
              </Text>
              <Text size="small">{money(v)}</Text>
            </div>
          ))}
          <div className="flex justify-between pt-1">
            <Text size="small" weight="plus">
              Total
            </Text>
            <Text size="small" weight="plus">
              {money(d.total)}
            </Text>
          </div>
        </div>

        {ship && (ship.address_1 || ship.city) ? (
          <div className="px-6 py-4">
            <Text size="small" weight="plus">
              Ship to
            </Text>
            <Text size="small" className="text-ui-fg-subtle">
              {[ship.address_1, ship.address_2, ship.city, ship.province, ship.postal_code, ship.country_code?.toUpperCase()]
                .filter(Boolean)
                .join(", ")}
            </Text>
          </div>
        ) : null}
        {d.metadata?.note ? (
          <div className="px-6 py-4">
            <Text size="small" weight="plus">
              Note
            </Text>
            <Text size="small" className="text-ui-fg-subtle whitespace-pre-wrap">
              {String(d.metadata.note)}
            </Text>
          </div>
        ) : null}
      </Container>
    </SingleColumnPage>
  )
}
