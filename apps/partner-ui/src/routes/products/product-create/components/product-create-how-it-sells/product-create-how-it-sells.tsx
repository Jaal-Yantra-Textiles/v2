import { ExclamationCircle, InformationCircleSolid } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import { Badge, Button, Heading, Text, clx } from "@medusajs/ui"
import { useQuery } from "@tanstack/react-query"
import { useEffect, useMemo, useState } from "react"
import { UseFormReturn, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { useNewProductShippingProfile } from "../../../../../hooks/api/shipping-profiles"
import {
  describeVariantSale,
  productSaleWarnings,
  type HowItSellsStep,
  type ItemStock,
  type Msg,
  type VariantSale,
} from "../../../../../lib/how-it-will-sell"
import { sdk } from "../../../../../lib/client"
import { ProductCreateSchemaType } from "../../types"

type Props = {
  form: UseFormReturn<ProductCreateSchemaType>
  store: HttpTypes.AdminStore
  onGoTo: (step: HowItSellsStep) => void
}

const K = "products.create.howItSells"

/** The partner's stock (held minus reserved), for the kit "you can sell N" line. */
const usePartnerItemStock = (enabled: boolean) => {
  const { data } = useQuery({
    queryKey: ["how-it-sells", "inventory_items"],
    queryFn: () =>
      sdk.client.fetch<{ inventory_items: any[] }>("/partners/inventory-items", {
        method: "GET",
        // Products included: a kit item can be another product's stock.
        query: { limit: 1000, include_products: true },
      }),
    enabled,
  })
  return useMemo(() => {
    const out: ItemStock = {}
    for (const item of data?.inventory_items ?? []) {
      out[item.id] = {
        title: item.title ?? item.sku ?? item.id,
        available:
          (Number(item.stocked_quantity) || 0) - (Number(item.reserved_quantity) || 0),
      }
    }
    return out
  }, [data])
}

/**
 * Last step of the create form: read-only. Shows, from the form as it stands,
 * how each variant will behave for a buyer, what will bite, and a plain shop
 * preview. Wording comes from `lib/how-it-will-sell`, which was checked
 * against the store API in a real run.
 */
export const ProductCreateHowItSells = ({ form, store, onGoTo }: Props) => {
  const { t } = useTranslation()
  const values = useWatch({ control: form.control }) as ProductCreateSchemaType

  const currency =
    store.supported_currencies?.find((c) => c.is_default)?.currency_code ??
    store.supported_currencies?.[0]?.currency_code ??
    "inr"

  const variants = (values.variants ?? []).filter((v) => v.should_create)
  const usesKits = variants.some((v) => v.manage_inventory && v.inventory_kit)
  const items = usePartnerItemStock(usesKits)

  const sales = variants.map((v) => describeVariantSale(v as any, { currency, items }))
  const media = values.media ?? []
  const photo = (media.find((m) => m.isThumbnail) ?? media[0])?.url ?? null
  const warnings = productSaleWarnings({
    variants: variants as any,
    currency,
    items,
    hasPhoto: !!photo,
  })

  const money = (amount: number | null) =>
    amount === null
      ? t(`${K}.noPriceShort`)
      : new Intl.NumberFormat(undefined, {
          style: "currency",
          currency: currency.toUpperCase(),
        }).format(amount)

  const say = (m: Msg, prefix: string) => t(`${K}.${prefix}.${m.key}` as any, m.params as any) as string

  return (
    <div className="flex flex-col items-center p-16" data-testid="create-how-it-sells">
      <div className="flex w-full max-w-[960px] flex-col gap-y-8">
        <div>
          <Heading>{t(`${K}.header`)}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {t(`${K}.intro`)}
          </Text>
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[320px_1fr]">
          <ShopPreview
            title={values.title}
            photo={photo}
            options={(values.options ?? []).filter((o) => o.title)}
            sales={sales}
            enableVariants={!!values.enable_variants}
            money={money}
          />

          <div className="flex flex-col gap-y-6">
            <Section title={t(`${K}.warningsHeader`)}>
              {warnings.length ? (
                <ul className="flex flex-col gap-y-2">
                  {warnings.map((w) => (
                    <li
                      key={w.key}
                      className="bg-ui-bg-component shadow-elevation-card-rest flex items-start justify-between gap-x-3 rounded-lg px-3 py-2.5"
                    >
                      <div className="flex items-start gap-x-2">
                        <ExclamationCircle className="text-ui-fg-error mt-0.5 shrink-0" />
                        <Text size="small">{say(w, "warnings")}</Text>
                      </div>
                      {w.step && (
                        <Button
                          type="button"
                          size="small"
                          variant="transparent"
                          className="shrink-0"
                          onClick={() => onGoTo(w.step!)}
                        >
                          {t(`${K}.fixIt`, { step: t(`${K}.steps.${w.step}` as any) })}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <Text size="small" className="text-ui-fg-subtle">
                  {t(`${K}.allGood`)}
                </Text>
              )}
            </Section>

            <Section title={t(`${K}.variantsHeader`)}>
              <ul className="flex flex-col gap-y-2">
                {sales.map((s, i) => (
                  <li
                    key={`${s.title}-${i}`}
                    className="bg-ui-bg-component shadow-elevation-card-rest flex flex-col gap-y-1 rounded-lg px-3 py-2.5"
                  >
                    <div className="flex items-center justify-between gap-x-3">
                      <Text size="small" weight="plus">
                        {variantLabel(s, !!values.enable_variants, values.title)}
                      </Text>
                      <div className="flex items-center gap-x-2">
                        <Text size="small">{money(s.price)}</Text>
                        <BuyBadge sale={s} />
                      </div>
                    </div>
                    <Text size="small" className="text-ui-fg-subtle">
                      {say(s.stock, "stock")}
                    </Text>
                  </li>
                ))}
              </ul>
            </Section>

            <WhereItSells channels={(values.sales_channels ?? []).map((c) => c.name)} />
          </div>
        </div>
      </div>
    </div>
  )
}

const variantLabel = (s: VariantSale, enableVariants: boolean, title: string) =>
  enableVariants ? Object.values(s.options).join(" / ") || s.title : title || s.title

const BuyBadge = ({ sale }: { sale: VariantSale }) => {
  const { t } = useTranslation()
  const buyable = sale.price !== null && sale.canBuy !== false
  return (
    <Badge size="2xsmall" color={buyable ? "green" : "red"}>
      {buyable ? t(`${K}.addToCart`) : sale.price === null ? t(`${K}.noPriceShort`) : t(`${K}.soldOut`)}
    </Badge>
  )
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="flex flex-col gap-y-2">
    <Heading level="h3">{title}</Heading>
    {children}
  </div>
)

const WhereItSells = ({ channels }: { channels: string[] }) => {
  const { t } = useTranslation()
  const { profile } = useNewProductShippingProfile()
  const shipping =
    profile?.side === "house"
      ? t(`${K}.shipping`, { profile: "Jaal Yantra" })
      : profile?.id
        ? t(`${K}.shipping`, { profile: profile.name ?? "Partner Shipping Profile" })
        : t(`${K}.shippingPending`)
  return (
    <Section title={t(`${K}.whereHeader`)}>
      <div className="flex flex-col gap-y-1">
        <Text size="small">
          {channels.length
            ? t(`${K}.channels`, { channels: channels.join(", ") })
            : t(`${K}.noChannels`)}
        </Text>
        <Text size="small">{shipping}</Text>
        <div className="text-ui-fg-subtle flex items-start gap-x-2">
          <InformationCircleSolid className="mt-0.5 shrink-0" />
          <Text size="small">{t(`${K}.draftOrPublish`)}</Text>
        </div>
      </div>
    </Section>
  )
}

type PreviewProps = {
  title: string
  photo: string | null
  options: Array<{ title: string; values: string[] }>
  sales: VariantSale[]
  enableVariants: boolean
  money: (n: number | null) => string
}

/** A plain shop-style card. Not the storefront: it only mirrors the choices. */
const ShopPreview = ({ title, photo, options, sales, enableVariants, money }: PreviewProps) => {
  const { t } = useTranslation()
  const [picked, setPicked] = useState<Record<string, string>>({})

  // Start on the first variant that will be created.
  useEffect(() => {
    if (sales[0]) {
      setPicked((p) => (Object.keys(p).length ? p : { ...sales[0].options }))
    }
  }, [sales])

  const selected =
    sales.find((s) =>
      Object.entries(s.options).every(([k, v]) => !picked[k] || picked[k] === v)
    ) ?? sales[0]

  const buyable = !!selected && selected.price !== null && selected.canBuy !== false

  return (
    <div className="flex flex-col gap-y-2" data-testid="how-it-sells-preview">
      <Heading level="h3">{t(`${K}.previewHeader`)}</Heading>
      <div className="bg-ui-bg-base shadow-elevation-card-rest overflow-hidden rounded-xl">
        <div className="bg-ui-bg-component flex aspect-[4/5] items-center justify-center">
          {photo ? (
            <img src={photo} alt="" className="size-full object-cover" />
          ) : (
            <Text size="small" className="text-ui-fg-muted">
              {t(`${K}.noPhoto`)}
            </Text>
          )}
        </div>
        <div className="flex flex-col gap-y-3 p-4">
          <div>
            <Text weight="plus">{title || "—"}</Text>
            <Text size="small">{money(selected?.price ?? null)}</Text>
          </div>
          {enableVariants &&
            options.map((o) => (
              <div key={o.title} className="flex flex-col gap-y-1">
                <Text size="xsmall" className="text-ui-fg-subtle">
                  {o.title}
                </Text>
                <div className="flex flex-wrap gap-1">
                  {o.values.map((v) => {
                    const on = (picked[o.title] ?? selected?.options[o.title]) === v
                    return (
                      <button
                        key={v}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setPicked((p) => ({ ...p, [o.title]: v }))}
                        className={clx(
                          "txt-compact-xsmall-plus rounded-md border px-2 py-1",
                          on
                            ? "border-ui-fg-base text-ui-fg-base"
                            : "border-ui-border-base text-ui-fg-subtle"
                        )}
                      >
                        {v}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          <Button type="button" size="small" disabled={!buyable} className="w-full">
            {buyable
              ? t(`${K}.addToCart`)
              : selected?.price === null
                ? t(`${K}.noPriceShort`)
                : t(`${K}.soldOut`)}
          </Button>
          {selected && (
            <Text size="xsmall" className="text-ui-fg-subtle">
              {t(`${K}.stock.${selected.stock.key}` as any, selected.stock.params as any) as string}
            </Text>
          )}
        </div>
      </div>
      <Text size="xsmall" className="text-ui-fg-muted">
        {t(`${K}.previewNote`)}
      </Text>
    </div>
  )
}
