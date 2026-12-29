import { RequiresStore } from "../../../components/common/requires-store/requires-store"
import { FocusModalSkeleton } from "../../../components/common/skeleton"
import { RouteFocusModal } from "../../../components/modals"
import { usePriceListCurrencyData } from "../common/hooks/use-price-list-currency-data"
import { PriceListCreateForm } from "./components/price-list-create-form"

export const PriceListCreate = () => {
  const { isReady, regions, currencies, pricePreferences } =
    usePriceListCurrencyData()

  return (
    <RouteFocusModal>
      <RequiresStore loading={<FocusModalSkeleton />}>
        {!isReady && <FocusModalSkeleton />}
        {isReady && (
          <PriceListCreateForm
            regions={regions}
            currencies={currencies}
            pricePreferences={pricePreferences}
          />
        )}
      </RequiresStore>
    </RouteFocusModal>
  )
}
