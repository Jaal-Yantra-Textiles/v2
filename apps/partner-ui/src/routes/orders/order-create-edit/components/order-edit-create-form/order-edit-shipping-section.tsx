import { PencilSquare, Trash } from "@medusajs/icons"
import { AdminOrder, AdminOrderPreview } from "@medusajs/types"
import { Badge, Button, Heading, Text, toast } from "@medusajs/ui"
import { useState } from "react"

import { ActionMenu } from "../../../../../components/common/action-menu"
import { StackedDrawer, useStackedModal } from "../../../../../components/modals"
import {
  chargeAmount,
  ShippingCharge,
  ShippingChargeFields,
} from "../../../../../components/orders/shipping-charge-fields"
import {
  useAddOrderEditShipping,
  useRemoveOrderEditShipping,
  useUpdateOrderEditShipping,
} from "../../../../../hooks/api/order-edits"
import { getStylizedAmount } from "../../../../../lib/money-amount-helpers"

const DRAWER = "order-edit-shipping"
const EMPTY: ShippingCharge = { optionId: "", amount: "" }

/**
 * Shipping on the order being edited. What was already on it is shown and left
 * alone; what this edit adds can be re-priced or taken off again.
 */
export const OrderEditShippingSection = ({
  order,
  preview,
}: {
  order: AdminOrder
  preview: AdminOrderPreview
}) => {
  const { setIsOpen } = useStackedModal()
  const [charge, setCharge] = useState<ShippingCharge>(EMPTY)
  const [actionId, setActionId] = useState<string | null>(null)

  const add = useAddOrderEditShipping(order.id)
  const update = useUpdateOrderEditShipping(order.id)
  const remove = useRemoveOrderEditShipping(order.id)

  const open = (next: ShippingCharge, action: string | null) => {
    setCharge(next)
    setActionId(action)
    setIsOpen(DRAWER, true)
  }

  const amount = chargeAmount(charge.amount)
  const ready = actionId ? amount !== undefined : !!charge.optionId

  const save = async () => {
    try {
      if (actionId) {
        await update.mutateAsync({ actionId, custom_amount: amount! })
      } else {
        await add.mutateAsync({
          shipping_option_id: charge.optionId,
          ...(amount !== undefined ? { custom_amount: amount } : {}),
        })
      }
      setIsOpen(DRAWER, false)
    } catch (e: any) {
      toast.error(e?.message ?? "Couldn't change the shipping.")
    }
  }

  return (
    <div className="mt-8">
      <div className="mb-3 flex items-center justify-between">
        <Heading level="h2">Shipping</Heading>
        <Button type="button" variant="secondary" size="small" onClick={() => open(EMPTY, null)}>
          Add shipping
        </Button>
      </div>

      {preview.shipping_methods.length ? (
        <div className="flex flex-col gap-y-2">
          {preview.shipping_methods.map((method) => {
            const added = method.actions?.find((a) => a.action === "SHIPPING_ADD")
            return (
              <div
                key={method.id}
                className="bg-ui-bg-subtle shadow-elevation-card-rest flex items-center gap-x-3 rounded-xl p-3"
              >
                <Text size="small" weight="plus" className="min-w-0 flex-1 truncate">
                  {method.name}
                </Text>
                {added && (
                  <Badge size="2xsmall" rounded="full" color="blue">
                    New
                  </Badge>
                )}
                <Text size="small" className="shrink-0">
                  {getStylizedAmount(Number(method.amount), order.currency_code)}
                </Text>
                {added && (
                  <ActionMenu
                    groups={[
                      {
                        actions: [
                          {
                            icon: <PencilSquare />,
                            label: "Change charge",
                            onClick: () =>
                              open({ optionId: "", amount: String(method.amount) }, added.id),
                          },
                          {
                            icon: <Trash />,
                            label: "Remove",
                            onClick: () =>
                              remove.mutate(added.id, {
                                onError: (e) => toast.error(e.message),
                              }),
                          },
                        ],
                      },
                    ]}
                  />
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <Text size="small" className="text-ui-fg-subtle">
          No shipping on this order.
        </Text>
      )}

      <StackedDrawer id={DRAWER}>
        <StackedDrawer.Content aria-describedby={undefined}>
          <StackedDrawer.Header>
            <StackedDrawer.Title>{actionId ? "Change charge" : "Add shipping"}</StackedDrawer.Title>
          </StackedDrawer.Header>
          <StackedDrawer.Body>
            <ShippingChargeFields
              value={charge}
              onChange={setCharge}
              currencyCode={order.currency_code}
              optionLocked={!!actionId}
            />
          </StackedDrawer.Body>
          <StackedDrawer.Footer>
            <StackedDrawer.Close asChild>
              <Button type="button" size="small" variant="secondary">
                Cancel
              </Button>
            </StackedDrawer.Close>
            <Button
              type="button"
              size="small"
              onClick={save}
              disabled={!ready}
              isLoading={add.isPending || update.isPending}
            >
              Save
            </Button>
          </StackedDrawer.Footer>
        </StackedDrawer.Content>
      </StackedDrawer>
    </div>
  )
}
