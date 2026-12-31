import { HttpTypes } from "@medusajs/types"
import { Container, Heading, Label, StatusBadge, Switch, Text, toast } from "@medusajs/ui"

import {
  useProductHandmadeShawl,
  useSayProductIsHandmade,
} from "../../../../../hooks/api/product-handmade-shawl"

/**
 * "This shawl is handmade": the seller tells JYT, JYT checks it, and only then
 * is GST 5% at any price. Shown on shawls only.
 */
export const ProductHandmadeShawlSection = ({ product }: { product: HttpTypes.AdminProduct }) => {
  const { shawl } = useProductHandmadeShawl(product.id)
  const say = useSayProductIsHandmade(product.id)

  if (!shawl?.shawl) return null

  const says = shawl.partner_says === true

  return (
    <Container className="flex flex-col gap-y-2 px-6 py-4">
      <div className="flex items-center justify-between gap-x-4">
        <Heading level="h2">Handmade shawl</Heading>
        {shawl.confirmed ? (
          <StatusBadge color="green">Checked by JYT</StatusBadge>
        ) : (
          <div className="flex items-center gap-x-2">
            <Switch
              id="handmade-shawl"
              checked={says}
              disabled={say.isPending}
              onCheckedChange={(next) =>
                say.mutate(next, {
                  onSuccess: () => toast.success(next ? "JYT will check this" : "Saved"),
                  onError: (e) => toast.error(e.message),
                })
              }
            />
            <Label htmlFor="handmade-shawl" size="small">
              {says ? "Yes" : "No"}
            </Label>
          </div>
        )}
      </div>
      <Text size="small" className="text-ui-fg-subtle">
        {shawl.confirmed
          ? "GST on this shawl is 5% at any price."
          : says
            ? "You told us it is made by hand. GST stays 18% above ₹2,500 until JYT has checked."
            : "Is it woven or embroidered by hand? Tell us. A handmade shawl has 5% GST at any price once JYT has checked."}
      </Text>
    </Container>
  )
}
