import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { MemoryRouter } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"

const eligibility = vi.fn()
const prev = vi.fn()

vi.mock("../../../../hooks/api/partner-purchases", () => ({
  usePurchaseSuppliers: () => eligibility(),
  usePurchaseCatalog: () => ({ materials: [], isPending: false }),
  useCreatePartnerPurchase: () => ({ mutateAsync: vi.fn(), isPending: false }),
  usePartnerPurchases: () => ({ purchases: [], isPending: false, isError: false }),
  usePurchaseDropOptions: () => ({ warehouses: [], makers: [], isPending: false }),
}))
vi.mock("../../../../hooks/api/partner-designs", () => ({ usePartnerDesigns: () => ({ designs: [] }) }))
vi.mock("../../../../providers/extension-provider", () => ({ useExtension: () => ({ getWidgets: () => [] }) }))
vi.mock("../../../../components/layout/pages", () => ({
  SingleColumnPage: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock("../jyt-materials-section", () => ({ JytMaterialsSection: () => <div>JYT-FABRIC</div> }))
vi.mock("../../common/delivery-address-form", () => ({ DeliveryAddressForm: () => <div>ADDRESS-FORM</div> }))
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock("../../../../components/modals", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  const Root = ({ children, prev: to }: { children?: ReactNode; prev?: string }) => {
    prev(to)
    return <>{children}</>
  }
  return {
    RouteFocusModal: Object.assign(Root, { Header: Pass, Title: Pass, Description: Pass, Body: Pass, Footer: Pass, Close: Pass }),
    useRouteModal: () => ({ handleSuccess: vi.fn() }),
  }
})

import { PurchaseList } from "../../purchase-list/purchase-list"
import { PurchaseCreate } from "../purchase-create"

const render = (node: ReactNode, url = "/orders/purchases/create") =>
  renderToStaticMarkup(<MemoryRouter initialEntries={[url]}>{node}</MemoryRouter>)

describe("a producer with no delivery address yet", () => {
  beforeEach(() => {
    prev.mockClear()
    eligibility.mockReturnValue({ producer: true, has_warehouse: false, isPending: false })
  })

  it("the page behind the pop-up does not show the address form a second time", () => {
    const html = render(<PurchaseList />, "/orders/purchases")
    expect(html).not.toContain("ADDRESS-FORM")
    expect(html).toContain("Add your delivery address")
    expect(html).toContain("create")
  })

  // Fabric can go straight to a maker or be placed later, so the address is asked for
  // only when "My warehouse" is chosen for a purchase, not before browsing.
  it("can still take JYT's fabric and browse, and is not asked for an address before choosing anything", () => {
    const html = render(<PurchaseCreate />)
    expect(html).toContain("JYT-FABRIC")
    expect(html).not.toContain("ADDRESS-FORM")
    expect(html).not.toContain("add your delivery address first")
  })

  it("closing goes back to the design it was opened from, else to the list", () => {
    render(<PurchaseCreate />, "/orders/purchases/create?design=des_1")
    expect(prev).toHaveBeenLastCalledWith("/designs/des_1")
    render(<PurchaseCreate />)
    expect(prev).toHaveBeenLastCalledWith("..")
  })

  it("with an address, neither page asks for one", () => {
    eligibility.mockReturnValue({ producer: true, has_warehouse: true, isPending: false })
    expect(render(<PurchaseCreate />)).not.toContain("ADDRESS-FORM")
    expect(render(<PurchaseList />)).not.toContain("Add your delivery address")
  })
})
