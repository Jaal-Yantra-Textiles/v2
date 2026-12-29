import { Badge, Button, Container, Heading, Input, Select, Text } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useNavigate } from "react-router-dom"

import { CardGridSkeleton } from "../../../components/common/skeleton"
import { SingleColumnPage } from "../../../components/layout/pages"
import { useDebouncedSearch } from "../../../hooks/use-debounced-search"
import { DropshipMaker, makerPlace, makerRecordLine, useDropshipMakers } from "../../../hooks/api/dropship-makers"
import { useProducts } from "../../../hooks/api/products"

/**
 * Products → Find drop-ship makers: makers who can ship your products straight
 * to your buyers from their own workshop. Pick one, choose which of your
 * products they make, and set their pay on the product.
 */
export const DropshipMakers = () => {
  const { t } = useTranslation()
  const { searchValue, onSearchValueChange, query } = useDebouncedSearch()
  const { makers, producer, isPending, isError, error } = useDropshipMakers(query ?? "")
  const { products } = useProducts({ limit: 100, fields: "id,title" } as any, { enabled: producer })
  if (isError) throw error

  return (
    <SingleColumnPage widgets={{ before: [], after: [] }}>
      <Container className="divide-y p-0">
        <div className="flex flex-col gap-y-3 px-6 py-4">
          <div>
            <div className="flex items-center justify-between gap-x-4">
              <Heading>Find drop-ship makers</Heading>
              <Button size="small" variant="secondary" className="shrink-0" asChild>
                <Link to="/products/maker-stock">{t("partner.makerStock.link")}</Link>
              </Button>
            </div>
            <Text size="small" className="text-ui-fg-subtle">
              Makers who can ship your products straight to your buyers from their workshop. You set what they are
              paid on each product, and JYT pays them once the courier has the parcel.
            </Text>
          </div>
          <Input
            type="search"
            size="small"
            placeholder="Search by name, place or craft (e.g. kantha, Bolpur)"
            value={searchValue}
            onChange={(e) => onSearchValueChange(e.target.value)}
          />
        </div>
        {isPending ? (
          <CardGridSkeleton cards={4} className="grid grid-cols-1 gap-4 p-6 md:grid-cols-2" cardClassName="h-56" />
        ) : !producer ? (
          <Empty text="Selling a maker's work shipped from their workshop is part of the producer plan. Upgrade to Growth to use it." />
        ) : !makers.length ? (
          <Empty text={query ? "No maker matches that search." : "No makers are available for drop-ship yet."} />
        ) : (
          <div className="grid grid-cols-1 gap-4 p-6 md:grid-cols-2">
            {makers.map((m) => (
              <MakerCard key={m.id} maker={m} products={products ?? []} />
            ))}
          </div>
        )}
      </Container>
    </SingleColumnPage>
  )
}

const Empty = ({ text }: { text: string }) => (
  <div className="px-6 py-4">
    <Text size="small" className="text-ui-fg-subtle">{text}</Text>
  </div>
)

const MakerCard = ({ maker, products }: { maker: DropshipMaker; products: { id: string; title: string }[] }) => {
  const navigate = useNavigate()
  const [productId, setProductId] = useState<string | undefined>(undefined)
  const place = makerPlace(maker)

  return (
    <div className="flex flex-col gap-y-3 rounded-lg border p-4" data-testid="dropship-maker-card">
      <div className="flex items-center gap-x-3">
        {maker.logo ? (
          <img src={maker.logo} alt="" className="h-10 w-10 shrink-0 rounded-full border object-cover" />
        ) : (
          <div className="bg-ui-bg-component flex h-10 w-10 shrink-0 items-center justify-center rounded-full border">
            <Text size="small" weight="plus">{maker.name.slice(0, 1).toUpperCase()}</Text>
          </div>
        )}
        <div className="min-w-0">
          <Text size="small" weight="plus" className="truncate">{maker.name}</Text>
          {place && (
            <Text size="small" className="text-ui-fg-subtle truncate">Ships from {place}</Text>
          )}
        </div>
      </div>

      {maker.photos.length > 0 && (
        <div className="flex gap-x-2">
          {maker.photos.map((p) => (
            <img key={p.id} src={p.url} alt="" className="h-16 w-16 rounded-md border object-cover" />
          ))}
        </div>
      )}

      {maker.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {maker.tags.map((t) => (
            <Badge key={t} size="2xsmall" color="grey">{t}</Badge>
          ))}
        </div>
      )}

      <Text size="small" className={maker.record.shipped ? "text-ui-fg-base" : "text-ui-fg-subtle"}>
        {makerRecordLine(maker)}
      </Text>

      <div className="flex items-center gap-x-2">
        <div className="min-w-0 flex-1">
          <Select value={productId} onValueChange={setProductId}>
            <Select.Trigger>
              <Select.Value placeholder="Which of your products?" />
            </Select.Trigger>
            <Select.Content>
              {products.map((p) => (
                <Select.Item key={p.id} value={p.id}>{p.title}</Select.Item>
              ))}
            </Select.Content>
          </Select>
        </div>
        <Button
          size="small"
          variant="secondary"
          disabled={!productId}
          onClick={() => navigate(`/products/${productId}?dropship_maker=${maker.id}`)}
        >
          Set up
        </Button>
      </div>
    </div>
  )
}
