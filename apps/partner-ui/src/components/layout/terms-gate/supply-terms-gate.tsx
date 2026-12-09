import { Button, Checkbox, Heading, Label, Text, toast } from "@medusajs/ui"
import { useState } from "react"

import {
  useAcceptPartnerSupplyTerms,
  usePartnerSupplyTerms,
  usePartnerTerms,
} from "../../../hooks/api/partner-terms"
import { SUPPLY_TERMS_VERSION, SupplyTermsSummary } from "../../../routes/register/supply-terms-summary"

/**
 * #2732 — partners JYT sends work to (inventory orders, production runs)
 * accept "Making and supplying for JYT". Shown after the seller terms gate,
 * never on top of it. Absent or unreadable status shows nothing.
 */
export const SupplyTermsGate = () => {
  const { data: seller } = usePartnerTerms()
  const { data: terms } = usePartnerSupplyTerms()
  const accept = useAcceptPartnerSupplyTerms()
  const [ticked, setTicked] = useState(false)

  if (seller?.needs_acceptance) return null
  if (!terms?.needs_acceptance) return null
  const stale = terms.current_version !== SUPPLY_TERMS_VERSION
  const first = !terms.accepted_version

  const onAccept = async () => {
    try {
      await accept.mutateAsync(terms.current_version)
      toast.success("Thank you. The terms are accepted.")
    } catch (e: any) {
      toast.error(e?.message || "Could not save. Please try again.")
    }
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-ui-bg-overlay p-4"
      role="dialog"
      aria-modal="true"
      data-testid="supply-terms-gate"
    >
      <div className="bg-ui-bg-base shadow-elevation-modal flex max-h-[90vh] w-full max-w-lg flex-col gap-y-3 overflow-y-auto rounded-xl p-6">
        <Heading level="h2">{first ? "Our terms for making for JYT" : "Our terms for making for JYT have changed"}</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          You make or supply goods for JYT. These terms cover quality checks, when you are paid, and our designs.
        </Text>
        {stale ? (
          <Text size="small" className="text-ui-fg-error">
            A newer version of the terms is out. Reload the page to read it.
          </Text>
        ) : (
          <>
            <SupplyTermsSummary />
            <div className="flex items-start gap-x-2 text-left">
              <Checkbox
                id="accept_supply_terms"
                checked={ticked}
                onCheckedChange={(v) => setTicked(v === true)}
                data-testid="accept-supply-terms"
              />
              <Label htmlFor="accept_supply_terms" size="small" className="text-ui-fg-subtle cursor-pointer">
                I have read and accept the{" "}
                <a
                  href={terms.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-ui-fg-interactive underline"
                  onClick={(e) => e.stopPropagation()}
                >
                  terms for making and supplying for JYT
                </a>
                .
              </Label>
            </div>
          </>
        )}
        <Button
          onClick={stale ? () => window.location.reload() : onAccept}
          disabled={!stale && !ticked}
          isLoading={accept.isPending}
          data-testid="accept-supply-terms-submit"
        >
          {stale ? "Reload" : "Accept and continue"}
        </Button>
      </div>
    </div>
  )
}
