import { zodResolver } from "@hookform/resolvers/zod"
import { HttpTypes } from "@medusajs/types"
import { Button, toast } from "@medusajs/ui"
import { useMemo } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { z as zod } from "@medusajs/framework/zod"

import { FxPriceMetadata } from "../../../components/common/fx-auto-badge/fx-auto-badge"
import { RouteFocusModal, useRouteModal } from "../../../components/modals"
import { KeyboundForm } from "../../../components/utilities/keybound-form"
import { useUpdateProductVariantsBatch } from "../../../hooks/api/products"
import { useRegions } from "../../../hooks/api/regions"
import { usePartnerStores } from "../../../hooks/api/partner-stores"
import { sdk } from "../../../lib/client"
import { buildPriceSave, pricesByCell } from "../../../lib/variant-price-grid"
import {
  FxAutoMetadataMap,
  VariantPricingForm,
} from "../common/variant-pricing-form"

export const UpdateVariantPricesSchema = zod.object({
  variants: zod.array(
    zod.object({
      prices: zod
        .record(zod.string(), zod.string().or(zod.number()).optional())
        .optional(),
    })
  ),
})

export type UpdateVariantPricesSchemaType = zod.infer<
  typeof UpdateVariantPricesSchema
>

export const PricingEdit = ({
  product,
  variantId,
}: {
  product: HttpTypes.AdminProduct
  variantId?: string
}) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const { mutateAsync, isPending } = useUpdateProductVariantsBatch(product.id)
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  const { regions } = useRegions({ limit: 9999 })
  const regionsCurrencyMap = useMemo(() => {
    if (!regions?.length) {
      return {}
    }

    return regions.reduce<Record<string, string>>((acc, reg) => {
      acc[reg.id] = reg.currency_code
      return acc
    }, {})
  }, [regions])

  const variants = variantId
    ? product.variants?.filter((v) => v.id === variantId)
    : product.variants

  // Build variantIndex -> currency|region_id -> FxPriceMetadata so the
  // pricing grid can render the FX badge on auto-converted cells.
  // The discriminator is the presence of a linked `fx_price_meta` row
  // on a price — see apps/backend/src/links/price-fx-meta.ts. The
  // partner-side products GET route walks variants.price_set.prices
  // and re-attaches `fx_price_meta` onto the flattened variant.prices.
  const fxAutoMetadata = useMemo<FxAutoMetadataMap | undefined>(() => {
    if (!variants?.length) return undefined
    const result: FxAutoMetadataMap = {}
    variants.forEach((variant: any, idx: number) => {
      const byKey: Record<string, FxPriceMetadata> = {}
      Object.entries(pricesByCell<any>(variant.prices)).forEach(([key, price]) => {
        const meta = price.fx_price_meta as FxPriceMetadata | undefined
        if (meta) byKey[key] = meta
      })
      if (Object.keys(byKey).length) result[idx] = byKey
    })
    return Object.keys(result).length ? result : undefined
  }, [variants])

  // Snapshot price.id + amount + (optional) fx_price_meta per
  // (variantIdx, key) so the submit handler can detect which
  // auto-converted cells the partner actually edited and detach
  // their fx_price_meta marker.
  const initialPricesByKey = useMemo(() => {
    const result: Record<
      number,
      Record<
        string,
        { id: string; amount: number; hasFxMeta: boolean }
      >
    > = {}
    variants?.forEach((variant: any, idx: number) => {
      const byKey: Record<
        string,
        { id: string; amount: number; hasFxMeta: boolean }
      > = {}
      Object.entries(pricesByCell<any>(variant.prices)).forEach(([key, price]) => {
        byKey[key] = {
          id: price.id,
          amount: Number(price.amount),
          hasFxMeta: !!price.fx_price_meta,
        }
      })
      result[idx] = byKey
    })
    return result
  }, [variants])

  const form = useForm<UpdateVariantPricesSchemaType>({
    defaultValues: {
      variants: variants?.map((variant: any) => ({
        title: variant.title,
        prices: Object.fromEntries(
          Object.entries(pricesByCell<any>(variant.prices)).map(([key, price]) => [key, price.amount])
        ),
      })) as any,
    },

    resolver: zodResolver(UpdateVariantPricesSchema, {}),
  })

  const handleSubmit = form.handleSubmit(async (values) => {
    if (!variants) return

    // Collect price ids whose underlying row was auto-converted AND
    // whose amount the partner just changed — these need their
    // fx_price_meta marker detached so daily re-rate leaves them
    // alone going forward.
    const fxMetasToDetach: string[] = []

    const reqData = values.variants.map((variant, ind) => {
      const prices = buildPriceSave(
        variants[ind].prices as any,
        variant.prices,
        regionsCurrencyMap
      )
      const autoConverted = new Map(
        Object.values(initialPricesByKey[ind] ?? {})
          .filter((p) => p.hasFxMeta)
          .map((p) => [p.id, p.amount])
      )
      prices.forEach(({ id, amount }) => {
        if (id && autoConverted.has(id) && autoConverted.get(id) !== amount) {
          fxMetasToDetach.push(id)
        }
      })
      return { id: variants[ind].id, prices }
    })

    await mutateAsync(reqData, {
      onSuccess: async () => {
        // Fire-and-forget: detach the FX marker from any cell the
        // partner just took manual control of. We don't block the
        // success flow on these — if one fails, the cell stays
        // auto-converted and the next save will retry.
        if (fxMetasToDetach.length && storeId) {
          await Promise.allSettled(
            fxMetasToDetach.map((priceId) =>
              sdk.client.fetch(
                `/partners/stores/${storeId}/prices/${priceId}/fx-meta`,
                { method: "DELETE" }
              )
            )
          )
        }
        toast.success(t("products.prices.edit.successToast"))
        handleSuccess("..")
      },
      onError: (e) => {
        toast.error(e.message)
      },
    })
  })

  return (
    <RouteFocusModal.Form form={form}>
      <KeyboundForm onSubmit={handleSubmit} className="flex size-full flex-col">
        <RouteFocusModal.Header />
        <RouteFocusModal.Body className="flex flex-col overflow-hidden">
          <VariantPricingForm form={form as any} fxAutoMetadata={fxAutoMetadata} />
        </RouteFocusModal.Body>
        <RouteFocusModal.Footer>
          <div className="flex w-full items-center justify-end gap-x-2">
            <RouteFocusModal.Close asChild>
              <Button variant="secondary" size="small">
                {t("actions.cancel")}
              </Button>
            </RouteFocusModal.Close>
            <Button
              type="submit"
              variant="primary"
              size="small"
              isLoading={isPending}
            >
              {t("actions.save")}
            </Button>
          </div>
        </RouteFocusModal.Footer>
      </KeyboundForm>
    </RouteFocusModal.Form>
  )
}
