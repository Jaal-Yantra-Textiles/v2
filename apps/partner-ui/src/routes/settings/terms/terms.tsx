import { Badge, Button, Checkbox, Container, Heading, Label, Text, toast } from "@medusajs/ui"
import { useState } from "react"

import { SingleColumnPage } from "../../../components/layout/pages"
import {
  useAcceptPartnerSupplyTerms,
  useAcceptPartnerTerms,
  usePartnerSupplyTerms,
  usePartnerTerms,
  type PartnerTermsStatus,
} from "../../../hooks/api/partner-terms"
import { SELLER_TERMS_VERSION, SellerTermsSummary } from "../../register/seller-terms-summary"
import { SUPPLY_TERMS_VERSION, SupplyTermsSummary } from "../../register/supply-terms-summary"

/**
 * #2732 — Settings → Terms: the terms this partner works under, the same
 * summaries the sign-up and re-accept screens show, whether and when they
 * accepted, and an Accept button where one is owed. The terms email links
 * here (partner.jaalyantra.com/settings/terms).
 */

const acceptedOn = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : null

type DocProps = {
  testId: string
  title: string
  intro: string
  linkLabel: string
  status: PartnerTermsStatus
  summaryVersion: string
  summary: JSX.Element
  accepting: boolean
  onAccept: (version: string) => Promise<unknown>
}

export const TermsDoc = ({ testId, title, intro, linkLabel, status, summaryVersion, summary, accepting, onAccept }: DocProps) => {
  const [ticked, setTicked] = useState(false)
  const stale = status.current_version !== summaryVersion
  const on = acceptedOn(status.accepted_at)

  const accept = async () => {
    try {
      await onAccept(status.current_version)
      toast.success("Thank you. The terms are accepted.")
    } catch (e: any) {
      toast.error(e?.message || "Could not save. Please try again.")
    }
  }

  return (
    <Container className="divide-y p-0" data-testid={testId}>
      <div className="flex items-center justify-between gap-x-3 px-6 py-4">
        <div>
          <Heading level="h2">{title}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {intro}
          </Text>
        </div>
        {status.needs_acceptance ? (
          <Badge color="orange" size="2xsmall">To accept</Badge>
        ) : (
          <Badge color="green" size="2xsmall">Accepted</Badge>
        )}
      </div>
      <div className="flex flex-col gap-y-3 px-6 py-4">
        {stale ? (
          <Text size="small" className="text-ui-fg-error">
            A newer version of these terms is out. Reload the page to read it.
          </Text>
        ) : (
          summary
        )}
        {!status.needs_acceptance && (
          <Text size="small" className="text-ui-fg-subtle">
            You accepted version {status.accepted_version}
            {on ? ` on ${on}` : ""}.
          </Text>
        )}
        {status.needs_acceptance && !stale && (
          <>
            <div className="flex items-start gap-x-2">
              <Checkbox id={`${testId}-tick`} checked={ticked} onCheckedChange={(v) => setTicked(v === true)} />
              <Label htmlFor={`${testId}-tick`} size="small" className="text-ui-fg-subtle cursor-pointer">
                I have read and accept the{" "}
                <a href={status.url} target="_blank" rel="noopener noreferrer" className="text-ui-fg-interactive underline">
                  {linkLabel}
                </a>
                .
              </Label>
            </div>
            <div>
              <Button size="small" disabled={!ticked} isLoading={accepting} onClick={accept}>
                Accept
              </Button>
            </div>
          </>
        )}
      </div>
    </Container>
  )
}

export const SettingsTerms = () => {
  const { data: seller, isPending: sellerLoading } = usePartnerTerms()
  const { data: supply } = usePartnerSupplyTerms()
  const acceptSeller = useAcceptPartnerTerms()
  const acceptSupply = useAcceptPartnerSupplyTerms()
  // Supply terms are shown to partners JYT sends work to, and to anyone who
  // has already accepted them.
  const showSupply = !!supply && (supply.applies || !!supply.accepted_version)

  return (
    <SingleColumnPage widgets={{ before: [], after: [] }} hasOutlet={false}>
      <Container className="px-6 py-4">
        <Heading>Terms</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          The terms you work with JYT under. The full text of each is on our website.
        </Text>
      </Container>
      {sellerLoading && (
        <Container className="px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">Loading…</Text>
        </Container>
      )}
      {seller && (
        <TermsDoc
          testId="terms-seller"
          title="Seller and maker terms"
          intro="Selling through JYT: payments, charges, returns and verification."
          linkLabel="seller and maker terms"
          status={seller}
          summaryVersion={SELLER_TERMS_VERSION}
          summary={<SellerTermsSummary />}
          accepting={acceptSeller.isPending}
          onAccept={(v) => acceptSeller.mutateAsync(v)}
        />
      )}
      {showSupply && supply && (
        <TermsDoc
          testId="terms-supply"
          title="Making and supplying for JYT"
          intro="Work JYT sends you: quality checks, when you are paid, our designs and materials."
          linkLabel="terms for making and supplying for JYT"
          status={supply}
          summaryVersion={SUPPLY_TERMS_VERSION}
          summary={<SupplyTermsSummary />}
          accepting={acceptSupply.isPending}
          onAccept={(v) => acceptSupply.mutateAsync(v)}
        />
      )}
    </SingleColumnPage>
  )
}
