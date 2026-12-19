import { Label, Switch, Text } from "@medusajs/ui"
import { useSearchParams } from "react-router-dom"

/**
 * #2935 — Inventory shows what a partner makes things FROM: raw materials,
 * their own stock rows, and products they opened to other partners ("Sell to
 * other partners" on the product). Other products are hidden unless switched
 * on, so a producer's materials are not buried under their catalogue.
 */
export const SHOW_PRODUCTS_PARAM = "show_products"

export const useShowFinishedProducts = () => {
  const [params] = useSearchParams()
  return params.get(SHOW_PRODUCTS_PARAM) === "1"
}

export const InventoryKindToggle = () => {
  const [params, setParams] = useSearchParams()
  const on = params.get(SHOW_PRODUCTS_PARAM) === "1"
  const toggle = (next: boolean) => {
    const p = new URLSearchParams(params)
    if (next) p.set(SHOW_PRODUCTS_PARAM, "1")
    else p.delete(SHOW_PRODUCTS_PARAM)
    setParams(p, { replace: true })
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-3">
      <Text size="small" className="text-ui-fg-subtle">
        {on
          ? "Showing everything in your warehouse, including finished products."
          : "Showing materials and products you sell to other partners. Other products are hidden."}
      </Text>
      <div className="flex items-center gap-x-2">
        <Switch id="show-finished-products" checked={on} onCheckedChange={toggle} />
        <Label htmlFor="show-finished-products" size="small">
          Show finished products
        </Label>
      </div>
    </div>
  )
}
