import { Badge, Button, Drawer, Text, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"

import { Skeleton } from "../common/skeleton"
import { Purchase, usePurchaseDrop, useSetPurchaseDrop } from "../../hooks/api/partner-purchases"
import { DropPicker, DropValue, dropPayload, dropProblem, makerKey } from "./drop-picker"

/**
 * "Where should this go?" on a purchase (and, for undecided ones, on the
 * design). One line while decided; a plain call to action while the supplier
 * is holding the fabric. The picker opens on top, so the page stays short.
 */
export const PurchaseDropSection = ({ purchase, designName }: { purchase: Purchase; designName?: string | null }) => {
  const [open, setOpen] = useState(false)
  const { drop, warehouses, makers, isPending } = usePurchaseDrop(purchase.id, { enabled: purchase.status !== "Cancelled" })
  if (purchase.status === "Cancelled") return null

  const undecided = !!purchase.drop?.undecided
  const warehouse = warehouses.find((w) => w.id === drop?.warehouse_id)
  const going = purchase.deliver_to
    ? `Going to ${purchase.deliver_to.maker_name || "the maker"}${designName ? ` for ${designName}` : ""}`
    : `Going to your warehouse${warehouse ? ` ${[warehouse.name, warehouse.city].filter(Boolean).join(", ")}` : ""}`

  return (
    <div className="flex flex-col gap-y-2 px-6 py-4">
      <div className="flex items-center justify-between gap-x-4">
        <div className="flex min-w-0 flex-col gap-y-1">
          <div className="flex items-center gap-x-2">
            <Text size="small" weight="plus">Where should this go?</Text>
            {undecided ? <Badge color="orange" size="2xsmall">Not chosen</Badge> : null}
          </div>
          {isPending ? (
            <Skeleton className="h-4 w-56" />
          ) : (
            <Text size="small" className="text-ui-fg-subtle">
              {undecided ? "The supplier is holding this fabric until you choose." : going}
            </Text>
          )}
          {!isPending && drop && !drop.can_change && drop.locked_reason ? (
            <Text size="xsmall" className="text-ui-fg-muted">{drop.locked_reason}</Text>
          ) : null}
        </div>
        {drop?.can_change ? (
          <Button size="small" variant={undecided ? "primary" : "secondary"} className="shrink-0" onClick={() => setOpen(true)}>
            {undecided ? "Choose where it goes" : "Change"}
          </Button>
        ) : null}
      </div>
      {open && drop ? (
        <DropDrawer purchaseId={purchase.id} onClose={() => setOpen(false)} current={drop} warehouses={warehouses} makers={makers} />
      ) : null}
    </div>
  )
}

const DropDrawer = ({
  purchaseId,
  onClose,
  current,
  warehouses,
  makers,
}: {
  purchaseId: string
  onClose: () => void
  current: NonNullable<ReturnType<typeof usePurchaseDrop>["drop"]>
  warehouses: ReturnType<typeof usePurchaseDrop>["warehouses"]
  makers: ReturnType<typeof usePurchaseDrop>["makers"]
}) => {
  const { mutateAsync, isPending } = useSetPurchaseDrop(purchaseId)
  const [value, setValue] = useState<DropValue>({ to: "own_warehouse", warehouse_id: "", maker: "" })
  useEffect(() => {
    const maker = makers.find((m) => m.maker_partner_id === current.maker_partner_id && (m.run_id ?? null) === (current.run_id ?? null))
    setValue({
      to: current.choice === "later" ? (makers.length ? "maker" : "own_warehouse") : current.choice,
      warehouse_id: current.warehouse_id ?? "",
      maker: maker ? makerKey(maker) : makers.length === 1 ? makerKey(makers[0]) : "",
    })
    // Set once, from what the server says now.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const hasDesign = !!current.design_id
  const problem = dropProblem(value, warehouses, hasDesign)

  const save = async () => {
    if (problem) {
      toast.error(problem)
      return
    }
    await mutateAsync(dropPayload(value, warehouses), {
      onSuccess: () => {
        toast.success(value.to === "later" ? "The supplier will hold it until you choose." : "Saved. The supplier has the place now.")
        onClose()
      },
      onError: (e) => toast.error(e.message),
    })
  }

  return (
    <Drawer open onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>Where should this go?</Drawer.Title>
          <Drawer.Description className="sr-only">Choose where the supplier sends this purchase</Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-auto">
          <DropPicker value={value} onChange={setValue} warehouses={warehouses} makers={makers} hasDesign={hasDesign} />
          <Text size="xsmall" className="text-ui-fg-subtle">
            You can change this until the supplier ships.
          </Text>
        </Drawer.Body>
        <Drawer.Footer>
          <Button size="small" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button size="small" isLoading={isPending} onClick={save}>Save</Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}
