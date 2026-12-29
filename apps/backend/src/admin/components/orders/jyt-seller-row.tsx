import { Button, Drawer, Label, StatusBadge, Text, Textarea, toast, usePrompt } from "@medusajs/ui"
import { useState } from "react"

import { useJytSeller, useMarkJytSeller } from "../../hooks/api/gst-marks"

/**
 * Who sells an order placed on a partner's store. The partner does, unless
 * staff say JYT does. Shows nothing on our own store's orders.
 */
export const JytSellerRow = ({ orderId }: { orderId: string }) => {
  const { data } = useJytSeller(orderId)
  const mark = useMarkJytSeller(orderId)
  const prompt = usePrompt()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")

  const seller = data?.jyt_seller
  if (!seller || seller.own_store) return null

  const save = async () => {
    try {
      await mark.mutateAsync({ jyt_is_seller: true, reason: reason.trim() })
      setOpen(false)
      setReason("")
      toast.success("JYT is marked as the seller")
    } catch (e: any) {
      toast.error("Could not save", { description: e?.message })
    }
  }

  const remove = async () => {
    const ok = await prompt({
      title: "The partner is the seller?",
      description: "JYT will not be able to issue a tax invoice for this order.",
      confirmText: "Yes, the partner",
    })
    if (!ok) return
    try {
      await mark.mutateAsync({ jyt_is_seller: false })
      toast.success("The partner is the seller")
    } catch (e: any) {
      toast.error("Could not save", { description: e?.message })
    }
  }

  return (
    <div className="flex flex-col gap-y-2 px-6 py-4">
      <div className="flex items-center justify-between gap-x-3">
        <div className="flex items-center gap-x-2">
          <Text size="small" leading="compact" weight="plus">
            Seller
          </Text>
          <StatusBadge color={seller.marked ? "blue" : "grey"}>{seller.marked ? "JYT" : "The partner"}</StatusBadge>
        </div>
        {seller.marked ? (
          <Button size="small" variant="transparent" onClick={remove} disabled={mark.isPending}>
            Undo
          </Button>
        ) : (
          <Button size="small" variant="transparent" onClick={() => setOpen(true)}>
            JYT is the seller
          </Button>
        )}
      </div>
      {seller.marked && seller.reason && (
        <Text size="small" leading="compact" className="text-ui-fg-subtle">
          {seller.reason}
        </Text>
      )}
      {seller.marked &&
        seller.blockers.map((b) => (
          <Text key={b} size="small" leading="compact" className="text-ui-fg-error">
            {b}
          </Text>
        ))}

      <Drawer open={open} onOpenChange={setOpen}>
        <Drawer.Content>
          <Drawer.Header>
            <Drawer.Title>JYT is the seller of this order</Drawer.Title>
            <Drawer.Description>
              Then JYT can issue its GST tax invoice, under JYT's own GST number. Check with the accountant first. This
              sends nothing to the buyer or the partner.
            </Drawer.Description>
          </Drawer.Header>
          <Drawer.Body className="flex flex-col gap-y-4">
            {seller.blockers.length > 0 && (
              <div className="flex flex-col gap-y-1">
                <Text size="small" weight="plus">
                  Still in the way of an invoice
                </Text>
                {seller.blockers.map((b) => (
                  <Text key={b} size="small" className="text-ui-fg-subtle">
                    {b}
                  </Text>
                ))}
              </div>
            )}
            <div className="flex flex-col gap-y-2">
              <Label size="small" weight="plus" htmlFor="jyt-seller-reason">
                Why is JYT the seller?
              </Label>
              <Textarea id="jyt-seller-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
          </Drawer.Body>
          <Drawer.Footer>
            <Drawer.Close asChild>
              <Button size="small" variant="secondary">
                Cancel
              </Button>
            </Drawer.Close>
            <Button size="small" onClick={save} disabled={reason.trim().length < 3} isLoading={mark.isPending}>
              Save
            </Button>
          </Drawer.Footer>
        </Drawer.Content>
      </Drawer>
    </div>
  )
}
