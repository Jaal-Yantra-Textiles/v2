import { HttpTypes } from "@medusajs/types"
import { Container, Heading, Label, Switch, Text, toast } from "@medusajs/ui"

import {
  useProductOpenToPartners,
  useSetProductOpenToPartners,
} from "../../../../../hooks/api/product-open-to-partners"

/**
 * #2935 — "Other partners can buy this". Off by default: your products are
 * yours to sell in your shop. Switch it on for things other makers can use as
 * material (fabric, yarn, trims) and it shows in their Buy materials list.
 */
export const ProductOpenToPartnersSection = ({ product }: { product: HttpTypes.AdminProduct }) => {
  const { open, isLoading } = useProductOpenToPartners(product.id)
  const set = useSetProductOpenToPartners(product.id)

  const onChange = (next: boolean) =>
    set.mutate(next, {
      onSuccess: () =>
        toast.success(next ? "Other partners can now buy this" : "Hidden from other partners"),
      onError: (e) => toast.error(e.message),
    })

  return (
    <Container className="flex flex-col gap-y-2 px-6 py-4">
      <div className="flex items-center justify-between gap-x-4">
        <Heading level="h2">Sell to other partners</Heading>
        <div className="flex items-center gap-x-2">
          <Switch
            id="open-to-partners"
            checked={open}
            disabled={isLoading || set.isPending}
            onCheckedChange={onChange}
          />
          <Label htmlFor="open-to-partners" size="small">
            {open ? "On" : "Off"}
          </Label>
        </div>
      </div>
      <Text size="small" className="text-ui-fg-subtle">
        {open
          ? "Other makers see this in Buy materials and can order it from your warehouse. You agree the price on each order."
          : "Turn on for things other makers can use as material, like fabric, yarn or trims. Finished products stay in your shop only."}
      </Text>
    </Container>
  )
}
