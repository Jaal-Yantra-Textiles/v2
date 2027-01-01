import { ExclamationCircleSolid } from "@medusajs/icons"
import { Container, Heading, Text } from "@medusajs/ui"

/**
 * The supplier's side of "buy now, choose the drop place later": the buyer
 * has paid but not said where the order goes. Keep it ready; every ship action
 * is refused by the server until they choose. Then the place shows here.
 */
export const InventoryOrderDropBanner = ({
  inventoryOrder,
}: {
  inventoryOrder: { hold_shipping?: boolean; ship_to?: { name: string | null; city: string | null } | null; status?: string }
}) => {
  if (inventoryOrder?.hold_shipping) {
    return (
      <Container className="flex items-start gap-x-3 px-6 py-4">
        <ExclamationCircleSolid className="text-ui-tag-orange-icon mt-0.5 shrink-0" />
        <div className="flex flex-col gap-y-1">
          <Heading level="h3">Do not ship yet</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            The buyer has not chosen where this goes. Keep it ready. We will tell you as soon as they do.
          </Text>
        </div>
      </Container>
    )
  }
  const to = inventoryOrder?.ship_to
  if (!to || ["Shipped", "Delivered", "Cancelled"].includes(String(inventoryOrder?.status))) return null
  return (
    <Container className="px-6 py-4">
      <Text size="small">
        Ship to <span className="font-medium">{[to.name, to.city].filter(Boolean).join(", ") || "the maker"}</span>
      </Text>
    </Container>
  )
}
