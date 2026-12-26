import { HttpTypes } from "@medusajs/types"
import { Badge, Button, Container, Heading, Select, Text, toast } from "@medusajs/ui"
import { useState } from "react"

import { type MakerAgreement, useProductMakerItem, useSetProductMakerItem } from "../../../../../hooks/api/maker-fulfilment"
import { useInstanceState } from "../../../../../lib/client/instance"

const rupees = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n)

/** PURE: one agreement as the seller reads it in the list. */
export const agreementLabel = (a: MakerAgreement) =>
  `${a.title} · ${rupees(a.unit_price)} a piece · ${a.paid_by === "jyt" ? "JYT pays the maker" : "you pay the maker"}`

/**
 * #3062 — "Made and shipped by a JYT maker", for a shop on its own server.
 * The seller picks one of the agreements JYT set up for them. From then on an
 * order for this product goes to that maker, who ships it to the buyer.
 */
export const ProductMakerItemSection = ({ product }: { product: HttpTypes.AdminProduct }) => {
  const onOwnServer = useInstanceState().status === "connected"
  const { data, isPending, isError } = useProductMakerItem(product.id, onOwnServer)
  const save = useSetProductMakerItem(product.id)
  const [picked, setPicked] = useState<string | undefined>(undefined)

  // Shops on JYT use drop-ship (the section above); this one is for dedicated servers only.
  if (!onOwnServer || isPending || isError || !data) return null
  const { maker_item: current, available } = data
  if (!current && available.length === 0) return null

  const agreement = current ? available.find((a) => a.id === current.item_id) : undefined

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <Heading level="h2">Shipped by a JYT maker</Heading>
        {current && <Badge color="green" size="2xsmall">On</Badge>}
      </div>
      {current ? (
        <div className="flex flex-col gap-y-3 px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">
            {agreement ? agreementLabel(agreement) : current.title || "A JYT maker"}
          </Text>
          <Text size="small" className="text-ui-fg-subtle">
            New orders for this product go to the maker, who ships straight to your buyer.
          </Text>
          <Button
            size="small"
            variant="secondary"
            className="w-full sm:w-auto sm:self-start"
            isLoading={save.isPending}
            onClick={() =>
              save.mutate(null, {
                onSuccess: () => toast.success("New orders for this product are yours to ship again."),
                onError: (e) => toast.error(e.message),
              })
            }
          >
            Ship it myself
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-y-3 px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">
            Choose the maker agreement for this product. Orders then go to the maker to pack and ship.
          </Text>
          <Select value={picked} onValueChange={setPicked}>
            <Select.Trigger aria-label="Maker agreement">
              <Select.Value placeholder="Choose an agreement" />
            </Select.Trigger>
            <Select.Content>
              {available.map((a) => (
                <Select.Item key={a.id} value={a.id}>
                  {agreementLabel(a)}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
          <Button
            size="small"
            className="w-full sm:w-auto sm:self-start"
            disabled={!picked}
            isLoading={save.isPending}
            onClick={() =>
              picked &&
              save.mutate(picked, {
                onSuccess: () => toast.success("Orders for this product now go to the maker."),
                onError: (e) => toast.error(e.message),
              })
            }
          >
            Use this maker
          </Button>
        </div>
      )}
    </Container>
  )
}
