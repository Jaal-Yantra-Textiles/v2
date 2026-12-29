import { useParams } from "react-router-dom"
import { FocusModalSkeleton } from "../../../components/common/skeleton"
import { RouteFocusModal } from "../../../components/modals"
import { usePriceList } from "../../../hooks/api/price-lists"
import { usePriceListCurrencyData } from "../common/hooks/use-price-list-currency-data"
import { PriceListPricesAddForm } from "./components/price-list-prices-add-form"

export const PriceListProductsAdd = () => {
  const { id } = useParams<{ id: string }>()

  const { price_list, isPending, isError, error } = usePriceList(id!)
  const { currencies, regions, pricePreferences, isReady } =
    usePriceListCurrencyData()

  const ready = isReady && !isPending && !!price_list

  if (isError) {
    throw error
  }

  return (
    <RouteFocusModal>
      {(isPending || !isReady) && <FocusModalSkeleton body="table" />}
      {ready && (
        <PriceListPricesAddForm
          priceList={price_list}
          currencies={currencies}
          regions={regions}
          pricePreferences={pricePreferences}
        />
      )}
    </RouteFocusModal>
  )
}
