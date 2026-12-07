import { BuildingStorefront, CurrencyDollar, Users } from "@medusajs/icons"
import { Heading, Text } from "@medusajs/ui"
import { ReactNode } from "react"

/**
 * The frame every signed-out page shares: what JYT does for a maker on the
 * left, the form in a card on the right, a strip under the card for "already
 * have an account? / new here?". On a phone the left column is dropped and the
 * card fills the screen.
 *
 * Only the frame lives here. Each page keeps its own form, validation and
 * flows (email, phone + PIN, verify-your-email) untouched.
 */
type AuthShellProps = {
  /** The logo/avatar above the title (AvatarBox). */
  logo?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  children: ReactNode
  /** The strip at the bottom of the card, e.g. "New here? Sign up". */
  footer?: ReactNode
  /** Below the card, outside it (e.g. the language picker). */
  below?: ReactNode
  /**
   * Replaces the default left column (e.g. the producer / maker pricing panel
   * on /register?for=…). Unlike the default it also shows on a phone, under
   * the card, because it carries what the visitor is signing up for.
   */
  aside?: ReactNode
}

const POINTS = [
  {
    icon: BuildingStorefront,
    title: "Sell on your own store",
    body: "Your products, your prices and your own storefront, with payments and shipping already set up.",
  },
  {
    icon: Users,
    title: "Produce with other makers",
    body: "Buy materials from weavers and suppliers, and have your designs made by partners you choose.",
  },
  {
    icon: CurrencyDollar,
    title: "Paid safely through JYT",
    body: "We hold the payment and check the quality before anyone is paid, so both sides are protected.",
  },
]

export const AuthShell = ({ logo, title, subtitle, children, footer, below, aside }: AuthShellProps) => {
  return (
    <div className="bg-ui-bg-subtle flex min-h-dvh w-full flex-col">
      <div className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="grid w-full max-w-[920px] grid-cols-1 items-center gap-x-16 gap-y-10 lg:grid-cols-2">
          {aside ? (
            <aside className="order-2 flex flex-col gap-y-8 lg:order-1">{aside}</aside>
          ) : (
          <aside className="hidden flex-col gap-y-8 lg:flex">
            <Heading level="h2" className="text-ui-fg-base max-w-[340px]">
              JYT helps makers sell, produce and get paid, all in one place
            </Heading>
            <ul className="flex flex-col gap-y-6">
              {POINTS.map(({ icon: Icon, title: t, body }) => (
                <li key={t} className="flex flex-col gap-y-1">
                  <div className="flex items-center gap-x-2">
                    <Icon className="text-ui-fg-subtle" />
                    <Text size="small" weight="plus">
                      {t}
                    </Text>
                  </div>
                  <Text size="small" className="text-ui-fg-subtle max-w-[380px]">
                    {body}
                  </Text>
                </li>
              ))}
            </ul>
            <div className="flex items-center gap-x-3">
              <div className="h-px flex-1 border-b border-dotted" />
              <Text size="xsmall" className="text-ui-fg-muted">
                Trusted by weavers, dyers and studios across India
              </Text>
              <div className="h-px flex-1 border-b border-dotted" />
            </div>
          </aside>
          )}

          <div className="order-1 mx-auto flex w-full max-w-[400px] flex-col gap-y-4 lg:order-2">
            <div className="bg-ui-bg-base shadow-elevation-card-rest flex flex-col overflow-hidden rounded-xl">
              <div className="flex flex-col items-center px-8 pb-8 pt-10">
                {logo}
                <div className="mb-6 flex flex-col items-center gap-y-1 text-center">
                  <Heading>{title}</Heading>
                  {subtitle && (
                    <Text size="small" className="text-ui-fg-subtle">
                      {subtitle}
                    </Text>
                  )}
                </div>
                <div className="w-full">{children}</div>
              </div>
              {footer && (
                <div className="bg-ui-bg-subtle border-t px-8 py-4 text-center">
                  <Text size="small" className="text-ui-fg-subtle">
                    {footer}
                  </Text>
                </div>
              )}
            </div>
            {below}
          </div>
        </div>
      </div>
      <footer className="mx-auto flex w-full max-w-[920px] items-center justify-between px-4 pb-6">
        <Text size="xsmall" className="text-ui-fg-muted">
          © {new Date().getFullYear()} Jaal Yantra Textiles
        </Text>
        <a
          href="https://jaalyantra.com"
          target="_blank"
          rel="noreferrer"
          className="txt-compact-xsmall text-ui-fg-muted hover:text-ui-fg-subtle"
        >
          jaalyantra.com
        </a>
      </footer>
    </div>
  )
}
