// @vitest-environment happy-dom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"

const save = vi.fn(async (_rows: any) => {})
let form: any

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock("@medusajs/ui", () => ({ Button: (p: any) => <button type={p.type}>{p.children}</button>, toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("../../../components/modals", () => {
  const Box = ({ children }: any) => <div>{children}</div>
  const RouteFocusModal: any = Object.assign(Box, { Form: Box, Header: Box, Body: Box, Footer: Box, Close: Box })
  return { RouteFocusModal, useRouteModal: () => ({ handleSuccess: vi.fn() }) }
})
vi.mock("../../../components/utilities/keybound-form", () => ({ KeyboundForm: (p: any) => <form onSubmit={p.onSubmit}>{p.children}</form> }))
vi.mock("../../../components/common/fx-auto-badge/fx-auto-badge", () => ({}))
vi.mock("../../../hooks/api/products", () => ({ useUpdateProductVariantsBatch: () => ({ mutateAsync: save, isPending: false }) }))
vi.mock("../../../hooks/api/regions", () => ({ useRegions: () => ({ regions: [] }) }))
vi.mock("../../../hooks/api/partner-stores", () => ({ usePartnerStores: () => ({ stores: [{ id: "store_1" }] }) }))
vi.mock("../../../lib/client", () => ({ sdk: { client: { fetch: vi.fn() } } }))
vi.mock("../common/variant-pricing-form", () => ({ VariantPricingForm: (p: any) => ((form = p.form), null) }))

import { PricingEdit } from "./pricing-edit"

it("🔴 changing the plain price saves the quantity price too", async () => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  const product: any = {
    id: "prod_1",
    variants: [
      {
        id: "variant_1",
        title: "One",
        prices: [
          { id: "plain", amount: 1000, currency_code: "inr", rules: {} },
          { id: "bulk", amount: 800, currency_code: "inr", min_quantity: 50, rules: {} },
        ],
      },
    ],
  }
  const host = document.createElement("div")
  document.body.append(host)
  await act(async () => createRoot(host).render(<PricingEdit product={product} />))
  expect(form.getValues("variants.0.prices")).toEqual({ inr: 1000 })

  await act(async () => form.setValue("variants.0.prices.inr", "1200"))
  await act(async () => {
    host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    await new Promise((done) => setTimeout(done, 50))
  })
  expect(save.mock.calls[0][0]).toEqual([
    {
      id: "variant_1",
      prices: [
        { id: "plain", currency_code: "inr", amount: 1200 },
        { id: "bulk", currency_code: "inr", amount: 800 },
      ],
    },
  ])
})
