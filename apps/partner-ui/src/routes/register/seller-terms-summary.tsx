import { Text } from "@medusajs/ui"

/** The published terms (jaalyantra.com/seller-terms) and the version this summary describes. */
export const SELLER_TERMS_URL = "https://www.jaalyantra.com/seller-terms"
export const SELLER_TERMS_VERSION = "2026-12-11"

/**
 * The seller and maker terms in plain words, shown above the "I accept" tick
 * at sign-up. The full text is on the website; this is what someone should
 * know before they tick.
 */
const POINTS: Array<{ title: string; body: string }> = [
  {
    title: "We check you first",
    body:
      "For handwoven and handmade products, we send someone to your location to see your workshop, your looms and the people who make the work. For everyone, a person on our team checks your details and your products by hand before they go live.",
  },
  {
    title: "Be honest, be fair",
    body:
      "Describe every product truthfully (handloom or power loom, natural or synthetic dye). Pay the people who work with you fairly and on time. No child or forced labour, ever.",
  },
  {
    title: "Who holds the money",
    body:
      "If the buyer pays through JYT, we hold it, handle refunds and tax, and pay you. If you use your own payment account, refunds, tax and paying any maker are yours to handle.",
  },
  {
    title: "What we charge",
    body:
      "Sales we collect: 2% for payments and 15% commission, taken from your payout; when a maker ships for you, the 15% is only on your share. Your own payment account: ₹1,000 a month (or your dedicated instance's fee), plus 15% on buyers we bring and on work by makers we onboarded. Shipping through JYT: the courier cost per parcel; the ₹1,000 plan includes 5 parcels a month up to 1 kg each (from 1 January 2027).",
  },
  {
    title: "When you get paid",
    body:
      "Sellers: 7 days after the buyer has everything. Makers: once the courier has the parcel.",
  },
  {
    title: "Returns",
    body: "The seller carries returns. A maker who shipped as asked keeps their pay.",
  },
]

/** `plain`: no box of its own, for inside a dialog that already frames it. */
export const SellerTermsSummary = ({ plain = false }: { plain?: boolean } = {}) => (
  <div
    className={
      plain
        ? "flex flex-col gap-y-2 text-left"
        : "border-ui-border-base bg-ui-bg-subtle flex flex-col gap-y-2 rounded-lg border p-3 text-left"
    }
    data-testid="seller-terms-summary"
  >
    <Text size="small" weight="plus">
      Before you join: our terms in short
    </Text>
    <ul className="flex flex-col gap-y-1.5">
      {POINTS.map((p) => (
        <li key={p.title}>
          <Text size="xsmall" className="text-ui-fg-subtle">
            <span className="text-ui-fg-base font-medium">{p.title}.</span> {p.body}
          </Text>
        </li>
      ))}
    </ul>
    <Text size="xsmall" className="text-ui-fg-subtle">
      Read the{" "}
      <a
        href={SELLER_TERMS_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="text-ui-fg-interactive hover:text-ui-fg-interactive-hover underline"
      >
        full seller and maker terms
      </a>
      .
    </Text>
  </div>
)
