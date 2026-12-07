import { Heading, Text } from "@medusajs/ui"

/**
 * The left column of /register when the visitor arrives from jaalyantra.com
 * ("Have it made" → ?for=producer or ?for=maker): how it works and what JYT
 * charges, so they sign up knowing the deal.
 *
 * Prices mirror the plan rows (workflows/partner-subscription/seed-plans.ts:
 * Growth ₹1,999 / €7 launch, 2% payment fee) and the maker share (15% of each
 * job, taken from the maker's price). Change them together.
 */
export type SignupIntent = "producer" | "maker"

export const parseSignupIntent = (value: string | null): SignupIntent | null => {
  const v = value?.trim().toLowerCase()
  if (v === "producer" || v === "designer") {
    return "producer"
  }
  if (v === "maker") {
    return "maker"
  }
  return null
}

const GUIDE_URL =
  "https://www.jaalyantra.com/docs/guides/partner-portal/maker-estimates-and-deposit"

const CONTENT: Record<
  SignupIntent,
  {
    heading: string
    intro: string
    steps: { title: string; body: string }[]
    price: { label: string; amount: string; note: string }
    priceLines: string[]
  }
> = {
  producer: {
    heading: "Have your designs made, then sell them",
    intro:
      "You design and you sell. Makers on JYT do the hand work: embroidery, block printing, stitching, or more pieces than your own hands can finish.",
    steps: [
      {
        title: "Ask up to five makers",
        body: "Describe the work. Each price comes from the maker's own rate card.",
      },
      {
        title: "Compare and accept",
        body: "Every price holds for 14 days. Accept the one you want.",
      },
      {
        title: "Pay a 50% deposit",
        body: "The maker gets the job only once your deposit is confirmed.",
      },
      {
        title: "Check the work, then pay the balance",
        body: "If it fails your check, the maker redoes it up to twice. After that, your money comes back.",
      },
    ],
    price: {
      label: "Producer plan",
      amount: "₹1,999 a month",
      note: "Outside India: €7 a month (launch price, usually €18)",
    },
    priceLines: [
      "Your own store on JYT, with payments and shipping set up",
      "2% on every payment you take, in India and abroad",
      "You pay makers the price they quote. Nothing is added on top",
    ],
  },
  maker: {
    heading: "Take work from other partners",
    intro:
      "Put your rates on JYT once. When a producer needs your craft, the request arrives already priced from your own rate card.",
    steps: [
      {
        title: "Add your rates",
        body: "Per piece and per setup, for each craft you do.",
      },
      {
        title: "Check and send",
        body: "Requests come in priced from your rates. Change anything, then send.",
      },
      {
        title: "Start only once the deposit is paid",
        body: "You never begin a job without the producer's money behind it.",
      },
      {
        title: "Get paid after the check",
        body: "Once the producer checks the work, you are paid through your JYT payout.",
      },
    ],
    price: {
      label: "For makers",
      amount: "Free to join",
      note: "JYT keeps 15% of each job, taken from the price you quote",
    },
    priceLines: [
      "Example: you quote ₹10,000, you receive ₹8,500",
      "No monthly fee to take work",
      "Paid through your usual JYT payout",
    ],
  },
}

type Props = {
  intent: SignupIntent
  onChange: (intent: SignupIntent) => void
}

export const SignupIntentPanel = ({ intent, onChange }: Props) => {
  const c = CONTENT[intent]

  return (
    <div className="flex flex-col gap-y-6">
      <div className="bg-ui-bg-component flex w-fit gap-x-1 rounded-lg p-1">
        {(["producer", "maker"] as const).map((i) => (
          <button
            key={i}
            type="button"
            onClick={() => onChange(i)}
            aria-pressed={intent === i}
            className={
              intent === i
                ? "bg-ui-bg-base shadow-elevation-card-rest txt-compact-small-plus rounded-md px-3 py-1.5"
                : "txt-compact-small text-ui-fg-subtle hover:text-ui-fg-base rounded-md px-3 py-1.5"
            }
          >
            {i === "producer" ? "I'm a producer" : "I'm a maker"}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-y-2">
        <Heading level="h2" className="max-w-[380px]">
          {c.heading}
        </Heading>
        <Text size="small" className="text-ui-fg-subtle max-w-[400px]">
          {c.intro}
        </Text>
      </div>

      <ol className="flex flex-col gap-y-4">
        {c.steps.map((s, idx) => (
          <li key={s.title} className="flex gap-x-3">
            <span className="txt-compact-xsmall-plus bg-ui-bg-base text-ui-fg-subtle shadow-borders-base flex size-6 shrink-0 items-center justify-center rounded-full">
              {idx + 1}
            </span>
            <div className="flex flex-col">
              <Text size="small" weight="plus">
                {s.title}
              </Text>
              <Text size="small" className="text-ui-fg-subtle max-w-[380px]">
                {s.body}
              </Text>
            </div>
          </li>
        ))}
      </ol>

      <div className="bg-ui-bg-base shadow-elevation-card-rest flex max-w-[420px] flex-col gap-y-3 rounded-xl p-5">
        <div className="flex flex-col">
          <Text size="xsmall" className="text-ui-fg-muted uppercase tracking-wide">
            {c.price.label}
          </Text>
          <Heading level="h3">{c.price.amount}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {c.price.note}
          </Text>
        </div>
        <ul className="flex list-disc flex-col gap-y-1 pl-5">
          {c.priceLines.map((l) => (
            <li key={l}>
              <Text size="small" className="text-ui-fg-subtle">
                {l}
              </Text>
            </li>
          ))}
        </ul>
      </div>

      <a
        href={GUIDE_URL}
        target="_blank"
        rel="noreferrer"
        className="txt-compact-small text-ui-fg-interactive hover:text-ui-fg-interactive-hover w-fit"
      >
        Read the step-by-step guide
      </a>
    </div>
  )
}
