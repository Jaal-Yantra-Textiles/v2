import { PencilSquare, Trash, XMarkMini } from "@medusajs/icons"
import { Badge, Button, Drawer, FocusModal, IconButton, Input, Label, Text, toast } from "@medusajs/ui"
import { FormEvent, ReactNode, useState } from "react"

import { ActionMenu } from "../../../components/common/action-menu"
import {
  chargeAmount,
  ShippingCharge,
  ShippingChargeFields,
} from "../../../components/orders/shipping-charge-fields"
import {
  DraftEditChange,
  PartnerDraftOrder,
  useChangePartnerDraft,
} from "../../../hooks/api/partner-draft-orders"
import { getStylizedAmount } from "../../../lib/money-amount-helpers"
import { AddOrderEditItemsTable } from "../order-create-edit/components/add-order-edit-items-table"

/** Apply one change to the draft and say how it went. True when it was saved. */
const useApply = (draftId: string) => {
  const change = useChangePartnerDraft(draftId)
  const apply = async (c: DraftEditChange, done: string): Promise<boolean> => {
    try {
      await change.mutateAsync(c)
      toast.success(done)
      return true
    } catch (e: any) {
      toast.error(e?.message ?? "Couldn't update the draft.")
      return false
    }
  }
  return { apply, saving: change.isPending }
}

const SideForm = ({
  open,
  onClose,
  title,
  onSave,
  ready,
  saving,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  onSave: () => void
  ready: boolean
  saving: boolean
  children: ReactNode
}) => (
  <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
    <Drawer.Content aria-describedby={undefined}>
      <form
        className="flex size-full flex-col overflow-hidden"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          if (ready && !saving) onSave()
        }}
      >
        <Drawer.Header>
          <Drawer.Title>{title}</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex-1 overflow-y-auto">{children}</Drawer.Body>
        <Drawer.Footer>
          <Button type="button" size="small" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="small" disabled={!ready} isLoading={saving}>
            Save
          </Button>
        </Drawer.Footer>
      </form>
    </Drawer.Content>
  </Drawer>
)

/** Pick more products from the store's catalogue. */
export const AddDraftItems = ({ draft, disabled }: { draft: PartnerDraftOrder; disabled: boolean }) => {
  const { apply, saving } = useApply(draft.id)
  const [open, setOpen] = useState(false)
  const [variants, setVariants] = useState<string[]>([])

  const save = async () => {
    const items = variants.map((variant_id) => ({ variant_id, quantity: 1 }))
    if (await apply({ path: "/items", body: { items } }, "Items added")) setOpen(false)
  }

  return (
    <FocusModal
      open={open}
      onOpenChange={(o) => {
        setVariants([])
        setOpen(o)
      }}
    >
      <FocusModal.Trigger asChild>
        <Button size="small" variant="secondary" disabled={disabled}>
          Add items
        </Button>
      </FocusModal.Trigger>
      <FocusModal.Content aria-describedby={undefined}>
        <FocusModal.Header>
          <FocusModal.Title className="sr-only">Add items</FocusModal.Title>
        </FocusModal.Header>
        <FocusModal.Body className="flex size-full flex-col overflow-hidden">
          <AddOrderEditItemsTable currencyCode={draft.currency_code} onSelectionChange={setVariants} />
        </FocusModal.Body>
        <FocusModal.Footer>
          <FocusModal.Close asChild>
            <Button size="small" variant="secondary">
              Cancel
            </Button>
          </FocusModal.Close>
          <Button size="small" onClick={save} disabled={!variants.length} isLoading={saving}>
            Add
          </Button>
        </FocusModal.Footer>
      </FocusModal.Content>
    </FocusModal>
  )
}

/** The shipping methods on a draft, each one changeable. */
export const DraftShipping = ({ draft, disabled }: { draft: PartnerDraftOrder; disabled: boolean }) => {
  const { apply, saving } = useApply(draft.id)
  const [open, setOpen] = useState(false)
  const [methodId, setMethodId] = useState<string | null>(null)
  const [charge, setCharge] = useState<ShippingCharge>({ optionId: "", amount: "" })
  const methods = draft.shipping_methods ?? []

  const show = (id: string | null, next: ShippingCharge) => {
    setMethodId(id)
    setCharge(next)
    setOpen(true)
  }

  const save = async () => {
    const amount = chargeAmount(charge.amount)
    const body = {
      ...(charge.optionId ? { shipping_option_id: charge.optionId } : {}),
      ...(amount !== undefined ? { custom_amount: amount } : {}),
    }
    const path = methodId ? `/shipping-methods/method/${methodId}` : "/shipping-methods"
    if (await apply({ path, body }, methodId ? "Shipping changed" : "Shipping added")) setOpen(false)
  }

  return (
    <div className="flex flex-col gap-y-2 px-6 py-4">
      <div className="flex items-center justify-between">
        <Text size="small" weight="plus">
          Shipping
        </Text>
        <Button
          size="small"
          variant="secondary"
          disabled={disabled}
          onClick={() => show(null, { optionId: "", amount: "" })}
        >
          Add shipping
        </Button>
      </div>
      {methods.map((m) => (
        <div key={m.id} className="flex items-center gap-x-3">
          <Text size="small" className="text-ui-fg-subtle min-w-0 flex-1 truncate">
            {m.name}
          </Text>
          <Text size="small" className="shrink-0">
            {getStylizedAmount(Number(m.amount), draft.currency_code)}
          </Text>
          <ActionMenu
            groups={[
              {
                actions: [
                  {
                    icon: <PencilSquare />,
                    label: "Edit",
                    disabled: disabled || saving,
                    onClick: () =>
                      show(m.id, { optionId: m.shipping_option_id ?? "", amount: String(m.amount) }),
                  },
                  {
                    icon: <Trash />,
                    label: "Remove",
                    disabled: disabled || saving,
                    onClick: () =>
                      apply({ path: `/shipping-methods/method/${m.id}`, method: "DELETE" }, "Shipping removed"),
                  },
                ],
              },
            ]}
          />
        </div>
      ))}
      <SideForm
        open={open}
        onClose={() => setOpen(false)}
        title={methodId ? "Edit shipping" : "Add shipping"}
        onSave={save}
        ready={!!charge.optionId}
        saving={saving}
      >
        <ShippingChargeFields value={charge} onChange={setCharge} currencyCode={draft.currency_code} />
      </SideForm>
    </div>
  )
}

/** The store's own coupons on a draft. */
export const DraftCoupons = ({ draft, disabled }: { draft: PartnerDraftOrder; disabled: boolean }) => {
  const { apply, saving } = useApply(draft.id)
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState("")
  const coupons = draft.promotions ?? []

  const save = async () => {
    if (await apply({ path: "/promotions", body: { promo_codes: [code.trim()] } }, "Coupon added")) setOpen(false)
  }

  return (
    <div className="flex flex-col gap-y-2 px-6 py-4">
      <div className="flex items-center justify-between">
        <Text size="small" weight="plus">
          Coupons
        </Text>
        <Button
          size="small"
          variant="secondary"
          disabled={disabled}
          onClick={() => {
            setCode("")
            setOpen(true)
          }}
        >
          Add coupon
        </Button>
      </div>
      {coupons.length ? (
        <div className="flex flex-wrap gap-2">
          {coupons.map((c) => (
            <Badge key={c.id} size="small" className="gap-x-1 pr-0.5">
              {c.code}
              <IconButton
                size="2xsmall"
                variant="transparent"
                aria-label={`Remove ${c.code}`}
                disabled={disabled || saving}
                onClick={() =>
                  apply({ path: "/promotions", method: "DELETE", body: { promo_codes: [c.code] } }, "Coupon removed")
                }
              >
                <XMarkMini />
              </IconButton>
            </Badge>
          ))}
        </div>
      ) : null}
      <SideForm
        open={open}
        onClose={() => setOpen(false)}
        title="Add coupon"
        onSave={save}
        ready={!!code.trim()}
        saving={saving}
      >
        <div className="flex flex-col gap-y-2">
          <Label size="small" weight="plus" htmlFor="coupon-code">
            Coupon code
          </Label>
          <Input id="coupon-code" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
        </div>
      </SideForm>
    </div>
  )
}
