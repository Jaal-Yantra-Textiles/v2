import { Button, Heading, Input, Select, Text, Textarea, toast } from "@medusajs/ui"
import { useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"

import { RouteFocusModal, useRouteModal } from "../../../components/modals"
import { WorkOrderLineCard } from "../../../components/work-orders/work-order-line-card"
import {
  useCreatePartnerPurchase,
  usePurchaseSuppliers,
  useSupplierMaterials,
} from "../../../hooks/api/partner-purchases"
import { formatMoney } from "../common/purchase-format"

/**
 * New purchase (#2732).
 *
 * Pick a supplier, then the materials they stock, with the quantity and the
 * per-unit price you agreed with them. Nothing is sent to the supplier yet:
 * the order goes to them once you have paid.
 */
export const PurchaseCreate = () => (
  <RouteFocusModal>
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

type Line = { quantity: number; price: number }

const PurchaseForm = () => {
  const navigate = useNavigate()
  const { handleSuccess } = useRouteModal()
  const { suppliers, producer, has_warehouse, isPending: suppliersPending } = usePurchaseSuppliers()
  const [supplierId, setSupplierId] = useState<string | undefined>()
  const { materials, isPending: materialsPending } = useSupplierMaterials(supplierId)
  const [lines, setLines] = useState<Record<string, Line>>({})
  const [expected, setExpected] = useState("")
  const [notes, setNotes] = useState("")
  const { mutateAsync, isPending: isSaving } = useCreatePartnerPurchase()

  const chosen = useMemo(
    () => Object.entries(lines).filter(([, l]) => l.quantity > 0),
    [lines]
  )
  const total = chosen.reduce((s, [, l]) => s + l.quantity * l.price, 0)

  const pickSupplier = (id: string) => {
    setSupplierId(id)
    setLines({})
  }

  const setLine = (id: string, patch: Partial<Line>) =>
    setLines((p) => {
      const cur = p[id] ?? { quantity: 0, price: 0 }
      return { ...p, [id]: { ...cur, ...patch } }
    })

  const submit = async () => {
    if (!supplierId) {
      toast.error("Choose a supplier.")
      return
    }
    if (!chosen.length) {
      toast.error("Enter a quantity for at least one material.")
      return
    }
    await mutateAsync(
      {
        supplier_partner_id: supplierId,
        order_lines: chosen.map(([inventory_item_id, l]) => ({
          inventory_item_id,
          quantity: l.quantity,
          price: l.price,
        })),
        expected_delivery_date: expected ? new Date(expected).toISOString() : undefined,
        notes: notes.trim() || undefined,
      },
      {
        onSuccess: ({ purchase }) => {
          toast.success("Purchase created. Pay for it to send it to the supplier.")
          handleSuccess()
          navigate(`/orders/purchases/${purchase.id}`)
        },
        onError: (e) => toast.error(e.message),
      }
    )
  }

  const blocked = !suppliersPending && (!producer || !has_warehouse)

  return (
    <>
      <RouteFocusModal.Body className="overflow-auto">
        <div className="mx-auto flex max-w-[720px] flex-col gap-y-4 px-6 py-6">
          {suppliersPending ? (
            <Text size="small" className="text-ui-fg-subtle">Loading…</Text>
          ) : !producer ? (
            <Text size="small" className="text-ui-fg-subtle">
              Buying from other partners is part of the Growth plan.
            </Text>
          ) : !has_warehouse ? (
            <Text size="small" className="text-ui-fg-subtle">
              Set up your warehouse first, so we know where to deliver. Please contact JYT.
            </Text>
          ) : (
            <>
              <div className="flex flex-col gap-y-2">
                <Text size="small" weight="plus">Supplier</Text>
                <Select value={supplierId} onValueChange={pickSupplier}>
                  <Select.Trigger>
                    <Select.Value placeholder="Choose who you are buying from" />
                  </Select.Trigger>
                  <Select.Content>
                    {suppliers.map((s) => (
                      <Select.Item key={s.id} value={s.id}>
                        {s.name}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select>
                {!suppliers.length && (
                  <Text size="xsmall" className="text-ui-fg-subtle">No suppliers are available yet.</Text>
                )}
              </div>

              {supplierId && (
                <div className="flex flex-col gap-y-2">
                  <Text size="small" weight="plus">Materials</Text>
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    Enter the quantity and the price per unit you agreed with the supplier. Leave a material at 0 to skip it.
                  </Text>
                  {materialsPending ? (
                    <Text size="small" className="text-ui-fg-subtle">Loading materials…</Text>
                  ) : !materials.length ? (
                    <Text size="small" className="text-ui-fg-subtle">This supplier has no materials listed yet.</Text>
                  ) : (
                    materials.map((m) => {
                      const l = lines[m.id] ?? { quantity: 0, price: 0 }
                      return (
                        <WorkOrderLineCard
                          key={m.id}
                          title={m.title}
                          subtitle={[m.color, m.unit].filter(Boolean).join(" · ") || undefined}
                        >
                          <div className="flex items-center gap-x-2">
                            <Input
                              type="number"
                              min={0}
                              step="any"
                              aria-label={`Quantity of ${m.title}`}
                              className="bg-ui-bg-base txt-small w-[80px] rounded-lg text-right"
                              value={l.quantity || ""}
                              placeholder="Qty"
                              onChange={(e) => setLine(m.id, { quantity: Math.max(0, Number(e.target.value || 0)) })}
                            />
                            <span className="text-ui-fg-subtle">×</span>
                            <Input
                              type="number"
                              min={0}
                              step="any"
                              aria-label={`Price per unit of ${m.title}`}
                              className="bg-ui-bg-base txt-small w-[96px] rounded-lg text-right"
                              value={l.price || ""}
                              placeholder="₹ / unit"
                              onChange={(e) => setLine(m.id, { price: Math.max(0, Number(e.target.value || 0)) })}
                            />
                          </div>
                        </WorkOrderLineCard>
                      )
                    })
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="flex flex-col gap-y-2">
                  <Text size="small" weight="plus">Expected delivery (optional)</Text>
                  <Input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />
                </div>
              </div>
              <div className="flex flex-col gap-y-2">
                <Text size="small" weight="plus">Notes for the supplier (optional)</Text>
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. natural ecru, 44 inch width" />
              </div>

              <div className="flex items-center justify-between border-t pt-4">
                <Text size="small" className="text-ui-fg-subtle">
                  Total for materials. You pay this through JYT; the supplier is paid after we check the quality.
                </Text>
                <Text size="small" weight="plus">{formatMoney(total, "inr")}</Text>
              </div>
            </>
          )}
        </div>
      </RouteFocusModal.Body>
      <RouteFocusModal.Footer>
        <div className="flex items-center justify-end gap-x-2">
          <RouteFocusModal.Close asChild>
            <Button size="small" variant="secondary">Cancel</Button>
          </RouteFocusModal.Close>
          <Button size="small" isLoading={isSaving} disabled={blocked || !chosen.length} onClick={submit}>
            Create purchase
          </Button>
        </div>
      </RouteFocusModal.Footer>
    </>
  )
}
