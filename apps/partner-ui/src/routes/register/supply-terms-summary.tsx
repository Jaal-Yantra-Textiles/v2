import { Text } from "@medusajs/ui"

/** #2732 — the published supply terms (jaalyantra.com/supply-terms) and the version this summary describes. */
export const SUPPLY_TERMS_URL = "https://www.jaalyantra.com/supply-terms"
export const SUPPLY_TERMS_VERSION = "2026-12-09"

/**
 * "Making and supplying for JYT" in plain words: for partners JYT sends work
 * to (inventory orders, production runs on our designs), not for selling to
 * buyers. The full text is on the website.
 */
export const SUPPLY_POINTS: Array<{ title: string; body: string }> = [
  {
    title: "Every job in writing",
    body:
      "Each order or production run shows what to make, how many, the price and the date. Accepting it in the portal or app is your agreement. Changes go through the portal too.",
  },
  {
    title: "Quality check on arrival",
    body:
      "We check goods when they reach us. If pieces fail, you remake or repair them at your cost within the time we agree. If that can't be done, we don't pay for those pieces, and you collect them or we send them back at your cost.",
  },
  {
    title: "When you get paid",
    body:
      "Within 15 days of the goods reaching us and passing the quality check, for the pieces that passed. Any advance already paid counts towards it.",
  },
  {
    title: "Our designs stay ours",
    body:
      "Designs, patterns, samples and photos we give you belong to JYT (or our customer). Keep them private, and don't make or sell them for anyone else unless we agree in writing. Your own designs and skills stay yours.",
  },
  {
    title: "Our materials stay ours",
    body: "Yarn, fabric or other material we give you is ours until it's made up. Use it only for our job and return what's left.",
  },
  {
    title: "Fair work",
    body:
      "Pay the people who work with you fairly and on time. No child or forced labour, ever. Tell us before you hand any part of our job to another workshop.",
  },
]

/** `plain`: no box of its own, for inside a dialog that already frames it. */
export const SupplyTermsSummary = ({ plain = false }: { plain?: boolean } = {}) => (
  <div
    className={
      plain
        ? "flex flex-col gap-y-2 text-left"
        : "border-ui-border-base bg-ui-bg-subtle flex flex-col gap-y-2 rounded-lg border p-3 text-left"
    }
    data-testid="supply-terms-summary"
  >
    <Text size="small" weight="plus">
      Making for JYT: our terms in short
    </Text>
    <ul className="flex flex-col gap-y-1.5">
      {SUPPLY_POINTS.map((p) => (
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
        href={SUPPLY_TERMS_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="text-ui-fg-interactive hover:text-ui-fg-interactive-hover underline"
      >
        full terms for making and supplying for JYT
      </a>
      .
    </Text>
  </div>
)
