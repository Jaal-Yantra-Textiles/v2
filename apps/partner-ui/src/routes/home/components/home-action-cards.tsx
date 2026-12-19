import { Button, Heading, Text, clx } from "@medusajs/ui"
import { ReactNode } from "react"
import { Link } from "react-router-dom"

/**
 * The top of Home: the three things a partner comes to do, as big cards —
 * a small drawn preview on top, then what it is, one line, and the button.
 *
 * The previews are plain shapes, not screenshots, so they never go stale when
 * a screen changes and they read the same in light and dark themes.
 */
export type ActionCardProps = {
  preview: ReactNode
  eyebrow: string
  title: string
  body: string
  meta?: string
  /** The button. Leave out when `footer` gives the actions, or nothing is left to do. */
  cta?: { label: string; to?: string; onClick?: () => void; primary?: boolean }
  /** Replaces the meta + button row (e.g. several choice buttons). */
  footer?: ReactNode
  /** Shown next to the eyebrow, e.g. a "Done" badge. */
  badge?: ReactNode
  /** The smaller card used for checklist steps and settings. */
  compact?: boolean
  /** Greyed and not clickable (e.g. a store setting before there is a store). */
  disabled?: boolean
}

export const ActionCard = ({
  preview,
  eyebrow,
  title,
  body,
  meta,
  cta,
  footer,
  badge,
  compact,
  disabled,
}: ActionCardProps) => (
  <div
    className={clx(
      "bg-ui-bg-base shadow-elevation-card-rest flex flex-col overflow-hidden rounded-xl",
      disabled && "pointer-events-none opacity-50"
    )}
    aria-disabled={disabled || undefined}
  >
    <div
      className={clx(
        "bg-ui-bg-subtle flex items-center justify-center overflow-hidden border-b",
        compact ? "h-[120px] px-4" : "h-[168px] px-6"
      )}
    >
      {preview}
    </div>
    <div className={clx("flex flex-1 flex-col gap-y-2", compact ? "p-4" : "p-6")}>
      <div className="flex items-center justify-between gap-x-2">
        <Text size="small" className="text-ui-fg-subtle">
          {eyebrow}
        </Text>
        {badge}
      </div>
      <Heading level={compact ? "h3" : "h2"}>{title}</Heading>
      <Text size="small" className="text-ui-fg-subtle">
        {body}
      </Text>
      {footer ? (
        <div className="mt-auto pt-3">{footer}</div>
      ) : (
        <div className={clx("mt-auto flex items-center justify-between gap-x-3", compact ? "pt-3" : "pt-4")}>
          <Text size="small" className="text-ui-fg-muted">
            {meta ?? ""}
          </Text>
          {cta &&
            (cta.to ? (
              <Button size="small" variant={cta.primary ? "primary" : "secondary"} asChild>
                <Link to={cta.to}>{cta.label}</Link>
              </Button>
            ) : (
              <Button size="small" variant={cta.primary ? "primary" : "secondary"} onClick={cta.onClick}>
                {cta.label}
              </Button>
            ))}
        </div>
      )}
    </div>
  </div>
)

/** A storefront: header bar and a grid of product tiles. */
const StorePreview = () => (
  <div className="bg-ui-bg-base shadow-elevation-card-rest w-full max-w-[260px] rounded-lg p-3">
    <div className="mb-3 flex items-center gap-x-2">
      <div className="bg-ui-fg-base h-2 w-10 rounded-full" />
      <div className="bg-ui-bg-component h-2 w-6 rounded-full" />
      <div className="bg-ui-bg-component h-2 w-6 rounded-full" />
    </div>
    <div className="grid grid-cols-3 gap-2">
      {["#E7E1D6", "#5B6E2E", "#2F3A4A", "#C9B8A3", "#8C5A3C", "#D9D4CC"].map((c) => (
        <div key={c} className="flex flex-col gap-y-1">
          <div className="h-10 rounded-md" style={{ backgroundColor: c }} />
          <div className="bg-ui-bg-component h-1.5 w-3/4 rounded-full" />
        </div>
      ))}
    </div>
  </div>
)

/** A design: a pattern swatch, its colours, and a size row. */
const DesignPreview = () => (
  <div className="bg-ui-bg-base shadow-elevation-card-rest flex w-full max-w-[260px] gap-x-3 rounded-lg p-3">
    <div
      className="h-[104px] w-[88px] shrink-0 rounded-md"
      style={{
        backgroundColor: "#F2F0EA",
        backgroundImage:
          "repeating-linear-gradient(45deg, rgba(91,110,46,0.35) 0 2px, transparent 2px 10px), repeating-linear-gradient(-45deg, rgba(91,110,46,0.35) 0 2px, transparent 2px 10px)",
      }}
    />
    <div className="flex flex-1 flex-col gap-y-2">
      <div className="bg-ui-fg-base h-2 w-20 rounded-full" />
      <div className="flex gap-x-1.5">
        {["#F2F0EA", "#5B6E2E", "#8C5A3C"].map((c) => (
          <div key={c} className="h-5 w-5 rounded-full border" style={{ backgroundColor: c }} />
        ))}
      </div>
      <div className="mt-auto flex gap-x-1">
        {["S", "M", "L"].map((s) => (
          <div key={s} className="txt-compact-xsmall text-ui-fg-subtle rounded border px-1.5">
            {s}
          </div>
        ))}
      </div>
    </div>
  </div>
)

/** Materials: a short list of suppliers, one chosen. */
const MaterialsPreview = () => (
  <div className="bg-ui-bg-base shadow-elevation-card-rest w-full max-w-[260px] overflow-hidden rounded-lg">
    {[
      { name: "Kala cotton", meta: "12 m", on: true },
      { name: "Eri silk", meta: "6 m", on: false },
      { name: "Natural indigo", meta: "2 kg", on: false },
    ].map((r) => (
      <div
        key={r.name}
        className={`flex items-center gap-x-2 border-b px-3 py-2 last:border-b-0 ${r.on ? "bg-ui-bg-highlight" : ""}`}
      >
        <div
          className={`h-3.5 w-3.5 rounded-full border ${r.on ? "border-ui-fg-interactive border-4" : ""}`}
        />
        <Text size="xsmall" className="flex-1 font-mono">
          {r.name}
        </Text>
        <Text size="xsmall" className="text-ui-fg-muted">
          {r.meta}
        </Text>
      </div>
    ))}
  </div>
)

export const HomeActionCards = ({ name, hasStore }: { name?: string | null; hasStore: boolean }) => (
  <div className="flex flex-col gap-y-6">
    <div>
      <Heading level="h1">{name ? `Welcome, ${name}` : "Welcome"}</Heading>
      <Text className="text-ui-fg-subtle">Sell your work, have it made with other makers, and get paid through JYT.</Text>
    </div>
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
      <ActionCard
        preview={<StorePreview />}
        eyebrow={hasStore ? "Your store" : "Start selling"}
        title={hasStore ? "Edit your store" : "Set up your store"}
        body={
          hasStore
            ? "Change how your storefront looks, and see how it is doing."
            : "Your own storefront with payments and shipping set up, ready in a few minutes."
        }
        meta={hasStore ? "Theme and analytics" : "Payments and shipping included"}
        cta={hasStore ? { label: "Open store settings", to: "/webstore/theme" } : { label: "Create store", to: "/create-store", primary: true }}
      />
      <ActionCard
        preview={<DesignPreview />}
        eyebrow="Make something new"
        title="Start a design"
        body="Add a name and a reference photo; then choose materials and who will make it."
        meta="Designs become products"
        cta={{ label: "New design", to: "/designs/create", primary: hasStore }}
      />
      <ActionCard
        preview={<MaterialsPreview />}
        eyebrow="Need materials?"
        title="Buy handwoven material"
        body="Order fabric and materials from weavers on JYT. We check the quality before the supplier is paid."
        meta="Growth plan"
        cta={{ label: "Buy material", to: "/orders/purchases" }}
      />
    </div>
  </div>
)
