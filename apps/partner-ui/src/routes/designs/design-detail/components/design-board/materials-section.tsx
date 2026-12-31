import { Button, Container, Heading, StatusBadge } from "@medusajs/ui"
import { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { Skeleton } from "../../../../../components/common/skeleton"
import type { MaterialTile } from "../../../../../lib/design-board"
import { money } from "../../../../../lib/payment-submission-money"
import { BoardPhoto } from "./board-photo"

type Props = {
  designId: string
  onView?: (photo: { url: string; name: string }) => void
  /** One more line at the foot of a card, when there is more to say about that material. */
  extra?: (material: MaterialTile) => ReactNode
  /** What ties a card to its activity. */
  marks?: (material: MaterialTile) => Record<string, string | undefined>
} & ({ materials: MaterialTile[]; loading?: undefined } | { loading: number; materials?: undefined })

/** The design's materials, apart from its photos: a card each. */
export const MaterialsSection = ({ designId, materials, loading, onView, extra, marks }: Props) => {
  const { t } = useTranslation()
  const count = materials?.length ?? loading ?? 0

  return (
    <section className="flex flex-col gap-y-3" aria-labelledby="jyt-materials-heading" data-testid="design-materials">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1 pt-3">
        <div className="min-w-0 flex-[1_1_220px]">
          <Heading level="h2" id="jyt-materials-heading">
            {t("partner.designs.board.materials.heading")}
          </Heading>
          {/* Several fabrics are often alternatives: say so before they are read as a list of what goes in. */}
          {count > 1 && (
            <div className="txt-small text-ui-fg-subtle">{t("partner.designs.board.materials.choices")}</div>
          )}
        </div>
        <Button size="small" variant="secondary" className="jyt-nbtn whitespace-nowrap" asChild>
          <Link to={`/designs/${designId}/add-inventory`}>{t("partner.designs.board.materials.add")}</Link>
        </Button>
      </div>

      {count === 0 ? (
        <Container className="txt-small text-ui-fg-subtle">{t("partner.designs.board.materials.empty")}</Container>
      ) : (
        <div className="jyt-materials">
          {materials
            ? materials.map((m) => <MaterialCard key={m.key} material={m} onView={onView} extra={extra?.(m)} marks={marks?.(m)} />)
            : Array.from({ length: count }, (_, i) => <Skeleton key={i} className="h-full w-full rounded-lg" />)}
        </div>
      )}
    </section>
  )
}

const MaterialCard = ({
  material: m,
  onView,
  extra,
  marks,
}: {
  material: MaterialTile
  onView?: Props["onView"]
  extra?: ReactNode
  marks?: Record<string, string | undefined>
}) => {
  const { t } = useTranslation()
  const stock = m.fromJyt
    ? { color: "blue" as const, text: t("partner.designs.board.materials.taken") }
    : m.stock?.state === "in_stock"
    ? { color: "green" as const, text: t("partner.designs.board.materials.inStock", { amount: m.stock.amount }) }
    : m.stock?.state === "no_stock"
    ? { color: "orange" as const, text: t("partner.designs.board.materials.noStock") }
    : m.stock?.state === "no_price"
    ? { color: "grey" as const, text: t("partner.designs.board.materials.noPrice") }
    : null

  return (
    <div className="jyt-tile jyt-material bg-ui-bg-base shadow-elevation-card-rest overflow-hidden rounded-lg" {...marks}>
      {m.photoUrl ? (
        <button
          type="button"
          className="focus-visible:shadow-borders-focus flex min-h-0 flex-1 outline-none"
          aria-label={t("partner.designs.board.tiles.openMaterial", { name: m.name })}
          onClick={() => onView?.({ url: m.photoUrl!, name: m.name })}
        >
          <BoardPhoto key={m.photoUrl} url={m.photoUrl} alt="" whole />
        </button>
      ) : (
        <div aria-hidden="true" className={"jyt-pic jyt-weave-n"} />
      )}
      <div className="jyt-material-words flex min-w-0 flex-col gap-y-0.5 px-3 pb-3 pt-1">
        <div className="txt-compact-small-plus text-ui-fg-base line-clamp-4 break-words" title={m.name}>
          {m.name}
        </div>
        {m.price && (
          <div className="txt-small text-ui-fg-subtle">
            {t("partner.designs.board.tiles.price", {
              price: money(m.price.amount, m.price.currency),
              unit: m.price.unit,
            })}
          </div>
        )}
        <div className="txt-small text-ui-fg-subtle">
          {m.quantity
            ? t("partner.designs.board.materials.perPiece", { quantity: m.quantity })
            : t("partner.designs.board.materials.perPieceMissing")}
        </div>
        {stock && (
          <StatusBadge color={stock.color} className="mt-1 self-start">
            {stock.text}
          </StatusBadge>
        )}
        {extra}
      </div>
    </div>
  )
}
