import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { DetailWidgetProps } from "@medusajs/framework/types"
import { Button, Container, Drawer, Heading, Label, StatusBadge, Text, Textarea, toast, usePrompt } from "@medusajs/ui"
import { useState } from "react"

import { useHandmadeShawl, useSetHandmadeShawl } from "../hooks/api/gst-marks"

/**
 * Handmade shawl: 5% GST at any price. Only staff set it here; the partner's
 * own answer is shown beside it. Hidden on products that are not shawls.
 */
const ProductHandmadeShawlWidget = ({ data: product }: DetailWidgetProps<{ id: string }>) => {
  const { data } = useHandmadeShawl(product.id)
  const set = useSetHandmadeShawl(product.id)
  const prompt = usePrompt()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState("")

  const mark = data?.handmade_shawl
  if (!mark || (!mark.shawl && !mark.confirmed && mark.partner_says === null)) return null

  const confirm = async () => {
    try {
      await set.mutateAsync({ handmade: true, note: note.trim() || undefined })
      setOpen(false)
      setNote("")
      toast.success("Marked as a handmade shawl")
    } catch (e: any) {
      toast.error("Could not mark it", { description: e?.message })
    }
  }

  const remove = async () => {
    const ok = await prompt({
      title: "Remove the mark?",
      description: "New sales over ₹2,500 a piece are charged 18% GST again.",
      confirmText: "Remove",
    })
    if (!ok) return
    try {
      await set.mutateAsync({ handmade: false })
      toast.success("Mark removed")
    } catch (e: any) {
      toast.error("Could not remove it", { description: e?.message })
    }
  }

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between gap-x-3 px-6 py-4">
        <div>
          <Heading level="h2">Handmade shawl</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            GST is 5% at any price
          </Text>
        </div>
        {mark.confirmed ? (
          <Button size="small" variant="secondary" onClick={remove} disabled={set.isPending}>
            Remove
          </Button>
        ) : (
          <Button size="small" variant="secondary" onClick={() => setOpen(true)}>
            Mark as handmade
          </Button>
        )}
      </div>
      <div className="flex flex-col gap-y-2 px-6 py-4">
        <StatusBadge className="w-fit" color={mark.gst_5_at_any_price ? "green" : mark.confirmed ? "orange" : "grey"}>
          {mark.gst_5_at_any_price ? "Marked: 5%" : mark.confirmed ? "Marked, but the HSN is not 6117 or 6214" : "Not marked"}
        </StatusBadge>
        {mark.partner_says !== null && (
          <Text size="small" className="text-ui-fg-subtle">
            The partner says it is {mark.partner_says ? "handmade" : "not handmade"}.
          </Text>
        )}
        {mark.note && (
          <Text size="small" className="text-ui-fg-subtle">
            {mark.note}
          </Text>
        )}
      </div>

      <Drawer open={open} onOpenChange={setOpen}>
        <Drawer.Content>
          <Drawer.Header>
            <Drawer.Title>Mark as a handmade shawl</Drawer.Title>
            <Drawer.Description>
              Only for a shawl woven or embroidered by hand, HSN 6117 or 6214. A machine-made shawl over ₹2,500 stays at
              18%. Orders already placed keep their GST.
            </Drawer.Description>
          </Drawer.Header>
          <Drawer.Body className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="handmade-note">
              How do we know? (optional)
            </Label>
            <Textarea id="handmade-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </Drawer.Body>
          <Drawer.Footer>
            <Drawer.Close asChild>
              <Button size="small" variant="secondary">
                Cancel
              </Button>
            </Drawer.Close>
            <Button size="small" onClick={confirm} isLoading={set.isPending}>
              It is handmade
            </Button>
          </Drawer.Footer>
        </Drawer.Content>
      </Drawer>
    </Container>
  )
}

export const config = defineWidgetConfig({
  zone: "product.details.side.after",
})

export default ProductHandmadeShawlWidget
