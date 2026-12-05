import { HttpTypes } from "@medusajs/types"
import { Badge, Button, Container, Heading, Select, Text, toast } from "@medusajs/ui"
import { useState } from "react"

import { usePurchaseSuppliers } from "../../../../../hooks/api/partner-purchases"
import {
  useDisableDropship,
  useEnableDropship,
  useProductDropship,
} from "../../../../../hooks/api/product-dropship"

/**
 * #2745 — "Ships from the maker". When on, checkout quotes the courier from
 * the supplier's pincode and the label is booked for collection at their
 * workshop, so they ship straight to your buyer.
 */
export const ProductDropshipSection = ({ product }: { product: HttpTypes.AdminProduct }) => {
  const { dropship, isLoading } = useProductDropship(product.id)
  const { producer, suppliers } = usePurchaseSuppliers()
  const suggested = (product.metadata as any)?.supplier_partner_id as string | undefined
  const [supplierId, setSupplierId] = useState<string | undefined>(undefined)
  const enable = useEnableDropship(product.id)
  const disable = useDisableDropship(product.id)

  if (isLoading) return null
  // Only producers sell other makers' work; keep the section for anyone already on it.
  if (!dropship && !producer) return null

  const chosen = supplierId ?? (suppliers.some((s) => s.id === suggested) ? suggested : undefined)

  const onEnable = () => {
    if (!chosen) return
    enable.mutate(chosen, {
      onSuccess: (res) => {
        toast.success(`Now ships from ${res.dropship.supplier_name}`)
        if (res.pickup.error) {
          toast.warning(
            `Courier pickup at ${res.dropship.supplier_name} is not registered yet: ${res.pickup.error}`
          )
        }
      },
      onError: (e) => toast.error(e.message),
    })
  }

  const onDisable = () =>
    disable.mutate(undefined, {
      onSuccess: () => toast.success("Ships from your own warehouse again"),
      onError: (e) => toast.error(e.message),
    })

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <Heading level="h2">Ships from the maker</Heading>
        {dropship ? <Badge color="green" size="2xsmall">On</Badge> : <Badge size="2xsmall">Off</Badge>}
      </div>
      <div className="flex flex-col gap-y-3 px-6 py-4">
        {dropship ? (
          <>
            <Text size="small" className="text-ui-fg-subtle">
              {dropship.supplier_name} ships this straight to your buyer. Checkout quotes the courier from their
              workshop, and the label is booked for collection there.
            </Text>
            <Button size="small" variant="secondary" isLoading={disable.isPending} onClick={onDisable}>
              Ship from my warehouse instead
            </Button>
          </>
        ) : (
          <>
            <Text size="small" className="text-ui-fg-subtle">
              Selling a maker's work? Let them ship it straight to your buyer. Checkout will quote the courier from
              their workshop.
            </Text>
            <Select value={chosen} onValueChange={setSupplierId}>
              <Select.Trigger>
                <Select.Value placeholder="Choose the maker" />
              </Select.Trigger>
              <Select.Content>
                {suppliers.map((s) => (
                  <Select.Item key={s.id} value={s.id}>
                    {s.name}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
            <Button size="small" disabled={!chosen} isLoading={enable.isPending} onClick={onEnable}>
              Ship from this maker
            </Button>
          </>
        )}
      </div>
    </Container>
  )
}
