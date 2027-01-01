import { MagnifyingGlass, Photo } from "@medusajs/icons"
import { Badge, Button, Heading, Input, Select, Text, Textarea, clx, toast } from "@medusajs/ui"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useNavigate, useSearchParams } from "react-router-dom"

import { CardGridSkeleton } from "../../../components/common/skeleton"
import { RouteFocusModal, useRouteModal } from "../../../components/modals"
import { usePartnerDesigns } from "../../../hooks/api/partner-designs"
import {
  CatalogMaterial,
  useCreatePartnerPurchase,
  usePurchaseCatalog,
  usePurchaseDropOptions,
  usePurchaseSuppliers,
} from "../../../hooks/api/partner-purchases"
import { DropPicker, DropValue, dropPayload, dropProblem } from "../../../components/purchase-drop/drop-picker"
import { DeliveryAddressForm } from "../common/delivery-address-form"
import { feeLine, formatMoney } from "../common/purchase-format"
import { JytMaterialsSection } from "./jyt-materials-section"

/**
 * New purchase (#2732).
 *
 * Browse what every supplier sells, with photos, the listed price per unit and
 * who sells it. Pick materials from ONE supplier per purchase (each purchase is
 * one order to one supplier), set the quantity, and check the price: it starts
 * at the listed price and stays editable, because the purchase carries the
 * price agreed with the supplier. Nothing reaches the supplier until you pay.
 */
export const PurchaseCreate = () => {
  // Opened from a design (?design=<id>): closing goes back to that design, not
  // to the purchases list the partner never opened.
  const [searchParams] = useSearchParams()
  const designId = searchParams.get("design")

  return (
    <RouteFocusModal prev={designId ? `/designs/${encodeURIComponent(designId)}` : ".."}>
      <RouteFocusModal.Header>
        <RouteFocusModal.Title asChild>
          <Heading>Buy handwoven material</Heading>
        </RouteFocusModal.Title>
        <RouteFocusModal.Description className="sr-only">
          Order materials from another partner
        </RouteFocusModal.Description>
      </RouteFocusModal.Header>
      <PurchaseForm />
    </RouteFocusModal>
  )
}

type Line = { quantity: number; price: number }

const UNIT_LABEL: Record<string, string> = {
  Meter: "metre",
  Yard: "yard",
  Kilogram: "kg",
  Gram: "g",
  Piece: "piece",
  Roll: "roll",
}

const unitLabel = (unit: string | null) => (unit && UNIT_LABEL[unit]) || "unit"

/** A listed price in rupees we can prefill; other currencies are shown, not prefilled. */
const inrPrice = (m: CatalogMaterial) =>
  m.unit_price != null && (!m.currency_code || m.currency_code === "inr") ? m.unit_price : null

const PurchaseForm = () => {
  const navigate = useNavigate()
  const { handleSuccess } = useRouteModal()
  const { producer, has_warehouse, jyt_fee_percent, isPending: eligibilityPending } = usePurchaseSuppliers()
  // A buyer with no address of their own can still buy: the fabric can go to a maker, or be decided later.
  const { materials, isPending: catalogPending } = usePurchaseCatalog({ enabled: producer })
  const [supplierId, setSupplierId] = useState<string | null>(null)
  const [lines, setLines] = useState<Record<string, Line>>({})
  const [search, setSearch] = useState("")
  const [sellerFilter, setSellerFilter] = useState("all")
  const [expected, setExpected] = useState("")
  const [notes, setNotes] = useState("")
  const { t } = useTranslation()
  // Opened from a design with ?design=<id>: that design is already chosen.
  const [searchParams] = useSearchParams()
  const [designId, setDesignId] = useState(searchParams.get("design") ?? "")
  const { designs } = usePartnerDesigns({ bucket: "yours", limit: 100 })
  const forDesign = designs.some((d) => d.id === designId) ? designId : ""
  const { mutateAsync, isPending: isSaving } = useCreatePartnerPurchase()
  const [drop, setDrop] = useState<DropValue>({ to: "own_warehouse", warehouse_id: "", maker: "" })
  const dropOptions = usePurchaseDropOptions(forDesign || null, { enabled: producer })
  // An address kept on the store, not as a linked warehouse, is still "my warehouse".
  const ownWarehouses =
    dropOptions.warehouses.length || !has_warehouse ? dropOptions.warehouses : [{ id: "", name: "Your delivery address", city: null }]
  const dropIssue = dropProblem(drop, ownWarehouses, !!forDesign)

  const sellers = useMemo(() => {
    const m = new Map<string, string>()
    materials.forEach((x) => m.set(x.supplier.id, x.supplier.name))
    return Array.from(m, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
  }, [materials])

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return materials.filter((m) => {
      if (sellerFilter !== "all" && m.supplier.id !== sellerFilter) return false
      if (!q) return true
      return [m.title, m.color, m.composition, m.supplier.name, m.supplier.place]
        .filter(Boolean)
        .some((t) => String(t).toLowerCase().includes(q))
    })
  }, [materials, search, sellerFilter])

  const key = (m: CatalogMaterial) => `${m.supplier.id}:${m.id}`
  const supplierName = materials.find((m) => m.supplier.id === supplierId)?.supplier.name
  const chosen = useMemo(
    () =>
      materials
        .filter((m) => m.supplier.id === supplierId && (lines[key(m)]?.quantity ?? 0) > 0)
        .map((m) => ({ m, l: lines[key(m)] })),
    [materials, lines, supplierId]
  )
  const total = chosen.reduce((s, { l }) => s + l.quantity * l.price, 0)
  // Shown before buying; the server works the real figure out again.
  const fee = Math.round(total * (jyt_fee_percent ?? 0)) / 100

  const add = (m: CatalogMaterial) => {
    if (supplierId && supplierId !== m.supplier.id) return
    setSupplierId(m.supplier.id)
    setLines((p) => ({
      ...p,
      [key(m)]: { quantity: m.minimum_order_quantity || 1, price: inrPrice(m) ?? 0 },
    }))
  }

  const setLine = (m: CatalogMaterial, patch: Partial<Line>) => {
    const next = { ...lines, [key(m)]: { ...(lines[key(m)] ?? { quantity: 0, price: 0 }), ...patch } }
    setLines(next)
    // Removing the last material frees the purchase for another seller.
    if (!Object.entries(next).some(([k, l]) => k.startsWith(`${supplierId}:`) && l.quantity > 0)) {
      setSupplierId(null)
    }
  }

  const changeSeller = () => {
    setSupplierId(null)
    setLines({})
  }

  const submit = async () => {
    if (!supplierId || !chosen.length) {
      toast.error("Add at least one material.")
      return
    }
    const unpriced = chosen.find(({ l }) => !(l.price > 0))
    if (unpriced) {
      toast.error(`Enter the price per ${unitLabel(unpriced.m.unit)} for ${unpriced.m.title}.`)
      return
    }
    if (dropIssue) {
      toast.error(dropIssue)
      return
    }
    await mutateAsync(
      {
        drop: dropPayload(drop, ownWarehouses),
        supplier_partner_id: supplierId,
        order_lines: chosen.map(({ m, l }) => ({
          inventory_item_id: m.id,
          quantity: l.quantity,
          price: l.price,
        })),
        expected_delivery_date: expected ? new Date(expected).toISOString() : undefined,
        notes: notes.trim() || undefined,
        design_id: forDesign || undefined,
      },
      {
        onSuccess: ({ purchase }) => {
          toast.success(
            drop.to === "later"
              ? "Purchase created. Pay for it, and choose where it goes before the supplier ships."
              : "Purchase created. Pay for it to send it to the supplier."
          )
          handleSuccess()
          navigate(`/orders/purchases/${purchase.id}`)
        },
        onError: (e) => toast.error(e.message),
      }
    )
  }

  const blocked = !eligibilityPending && !producer

  return (
    <>
      <RouteFocusModal.Body className="overflow-auto">
        <div className="mx-auto flex max-w-[1080px] flex-col gap-y-5 px-6 py-6">
          {eligibilityPending ? (
            <CardGridSkeleton picture />
          ) : !producer ? (
            <div className="flex flex-col items-start gap-y-3">
              <Text size="small" className="text-ui-fg-subtle">
                Buying from other partners is part of the Growth plan.
              </Text>
              <Button size="small" variant="secondary" asChild>
                <Link to="/settings/plan?for=producer">See the Growth plan</Link>
              </Button>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-3 md:flex-row md:items-center">
                <div className="relative flex-1">
                  <MagnifyingGlass className="text-ui-fg-muted absolute left-2 top-1/2 z-10 -translate-y-1/2" />
                  <Input
                    size="small"
                    className="pl-8"
                    placeholder="Search fabric, colour, seller or town"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <div className="md:w-[260px]">
                  <Select size="small" value={sellerFilter} onValueChange={setSellerFilter}>
                    <Select.Trigger>
                      <Select.Value />
                    </Select.Trigger>
                    <Select.Content>
                      <Select.Item value="all">All sellers</Select.Item>
                      {sellers.map((s) => (
                        <Select.Item key={s.id} value={s.id}>
                          {s.name}
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select>
                </div>
              </div>

              {/* #2990 — JYT's own material: attached to a design, not bought in a purchase. */}
              <JytMaterialsSection />

              {supplierId ? (
                <div className="bg-ui-bg-subtle flex items-center justify-between gap-x-4 rounded-lg px-4 py-2">
                  <Text size="small">
                    Buying from <span className="font-medium">{supplierName}</span>. One seller per purchase:
                    make another purchase for a different seller.
                  </Text>
                  <Button size="small" variant="transparent" className="shrink-0" onClick={changeSeller}>
                    Change seller
                  </Button>
                </div>
              ) : null}

              {catalogPending ? (
                <CardGridSkeleton picture />
              ) : !shown.length ? (
                <Text size="small" className="text-ui-fg-subtle">
                  {materials.length ? "Nothing matches your search." : "No materials are listed yet."}
                </Text>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {shown.map((m) => (
                    <MaterialCard
                      key={key(m)}
                      m={m}
                      line={lines[key(m)]}
                      locked={!!supplierId && supplierId !== m.supplier.id}
                      onAdd={() => add(m)}
                      onChange={(patch) => setLine(m, patch)}
                    />
                  ))}
                </div>
              )}

              {chosen.length ? (
                <div className="grid grid-cols-1 gap-4 border-t pt-4 md:grid-cols-2">
                  {designs.length ? (
                    <div className="flex flex-col gap-y-2 md:col-span-2">
                      <Text size="small" weight="plus">{t("partner.purchaseCreate.design")}</Text>
                      <Select value={forDesign || "none"} onValueChange={(v) => setDesignId(v === "none" ? "" : v)}>
                        <Select.Trigger aria-label={t("partner.purchaseCreate.design")}>
                          <Select.Value />
                        </Select.Trigger>
                        <Select.Content>
                          <Select.Item value="none">{t("partner.purchaseCreate.noDesign")}</Select.Item>
                          {designs.map((d) => (
                            <Select.Item key={d.id} value={d.id}>{d.name || "Untitled design"}</Select.Item>
                          ))}
                        </Select.Content>
                      </Select>
                      <Text size="small" className="text-ui-fg-subtle">{t("partner.purchaseCreate.designText")}</Text>
                    </div>
                  ) : null}
                  <div className="flex flex-col gap-y-2 md:col-span-2">
                    <Text size="small" weight="plus">Where should this go?</Text>
                    <DropPicker
                      value={drop}
                      onChange={setDrop}
                      warehouses={ownWarehouses}
                      makers={dropOptions.makers}
                      hasDesign={!!forDesign}
                      isPending={dropOptions.isPending}
                    />
                    {drop.to === "own_warehouse" && !ownWarehouses.length ? (
                      <div className="flex max-w-[560px] flex-col gap-y-3">
                        <Text size="small" className="text-ui-fg-subtle">
                          To have it sent to you, add your delivery address first.
                        </Text>
                        <DeliveryAddressForm />
                      </div>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-y-2">
                    <Text size="small" weight="plus">Expected delivery (optional)</Text>
                    <Input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />
                  </div>
                  <div className="flex flex-col gap-y-2">
                    <Text size="small" weight="plus">Notes for the supplier (optional)</Text>
                    <Textarea
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="e.g. natural ecru, 44 inch width"
                    />
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>
      </RouteFocusModal.Body>
      <RouteFocusModal.Footer>
        <div className="flex w-full items-center justify-between gap-x-4">
          <Text size="small" className="text-ui-fg-subtle hidden md:block">
            {chosen.length
              ? `${chosen.length} material${chosen.length > 1 ? "s" : ""} from ${supplierName}. You pay through JYT; the supplier is paid after we check the quality.`
              : "Add materials from one seller."}
          </Text>
          <div className="ml-auto flex items-center gap-x-3">
            <div className="flex flex-col items-end">
              <Text size="small" weight="plus">{formatMoney(total + fee, "inr")}</Text>
              {fee > 0 ? (
                <Text size="xsmall" className="text-ui-fg-muted">
                  {feeLine(total, { percent: jyt_fee_percent ?? 0, amount: fee }, "inr")}
                </Text>
              ) : null}
            </div>
            <RouteFocusModal.Close asChild>
              <Button size="small" variant="secondary">Cancel</Button>
            </RouteFocusModal.Close>
            <Button size="small" isLoading={isSaving} disabled={blocked || !chosen.length} onClick={submit}>
              Create purchase
            </Button>
          </div>
        </div>
      </RouteFocusModal.Footer>
    </>
  )
}

const MaterialCard = ({
  m,
  line,
  locked,
  onAdd,
  onChange,
}: {
  m: CatalogMaterial
  line?: Line
  locked: boolean
  onAdd: () => void
  onChange: (patch: Partial<Line>) => void
}) => {
  const [photo, setPhoto] = useState(0)
  const unit = unitLabel(m.unit)
  const picked = (line?.quantity ?? 0) > 0
  const details = [m.color, m.composition, m.width ? `${m.width}" wide` : null].filter(Boolean).join(" · ")
  const terms = [
    m.minimum_order_quantity ? `Min ${m.minimum_order_quantity} ${unit}` : null,
    m.lead_time_days ? `Ready in ${m.lead_time_days} days` : null,
  ]
    .filter(Boolean)
    .join(" · ")

  return (
    <div
      className={clx(
        "bg-ui-bg-base shadow-elevation-card-rest flex flex-col overflow-hidden rounded-lg",
        picked && "ring-ui-border-interactive ring-2",
        locked && "opacity-50"
      )}
    >
      <div className="bg-ui-bg-subtle relative aspect-[4/3] w-full">
        {m.photos.length ? (
          <img src={m.photos[photo]} alt={m.title} loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="text-ui-fg-muted flex h-full w-full flex-col items-center justify-center gap-y-1">
            <Photo />
            <Text size="xsmall">No photo yet</Text>
          </div>
        )}
        {m.photos.length > 1 ? (
          <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-x-1.5">
            {m.photos.map((_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Photo ${i + 1} of ${m.title}`}
                onClick={() => setPhoto(i)}
                className={clx("h-2 w-2 rounded-full shadow", i === photo ? "bg-white" : "bg-white/50")}
              />
            ))}
          </div>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-y-2 p-3">
        <div>
          <Text size="small" weight="plus" className="line-clamp-2">{m.title}</Text>
          {details ? <Text size="xsmall" className="text-ui-fg-subtle">{details}</Text> : null}
        </div>

        {m.unit_price != null ? (
          <Text size="small" weight="plus">
            {formatMoney(m.unit_price, m.currency_code || "inr")}
            <span className="text-ui-fg-subtle font-normal"> / {unit}</span>
          </Text>
        ) : (
          <Text size="xsmall" className="text-ui-fg-subtle">No price listed. Agree one with the seller.</Text>
        )}

        <Text size="xsmall" className="text-ui-fg-subtle truncate">
          Sold by <span className="text-ui-fg-base font-medium">{m.supplier.name}</span>
          {m.supplier.place ? `, ${m.supplier.place}` : ""}
        </Text>
        {terms ? <Badge size="2xsmall" className="w-fit">{terms}</Badge> : null}

        <div className="mt-auto pt-1">
          {picked ? (
            <div className="flex items-center gap-x-2">
              <Input
                type="number"
                min={0}
                step="any"
                size="small"
                aria-label={`Quantity of ${m.title} in ${unit}`}
                className="w-[76px] text-right"
                value={line?.quantity || ""}
                onChange={(e) => onChange({ quantity: Math.max(0, Number(e.target.value || 0)) })}
              />
              <Text size="xsmall" className="text-ui-fg-subtle whitespace-nowrap">{unit} ×</Text>
              <Input
                type="number"
                min={0}
                step="any"
                size="small"
                aria-label={`Price per ${unit} of ${m.title}`}
                className="w-[84px] text-right"
                placeholder="₹"
                value={line?.price || ""}
                onChange={(e) => onChange({ price: Math.max(0, Number(e.target.value || 0)) })}
              />
              <Button size="small" variant="transparent" onClick={() => onChange({ quantity: 0 })}>
                Remove
              </Button>
            </div>
          ) : (
            <Button size="small" variant="secondary" className="w-full" disabled={locked} onClick={onAdd}>
              {locked ? "Another seller is in this purchase" : "Add to purchase"}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
