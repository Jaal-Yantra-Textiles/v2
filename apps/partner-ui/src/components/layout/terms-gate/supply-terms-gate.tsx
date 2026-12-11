import { Checkbox, Label, Text, toast } from "@medusajs/ui"
import { TermsGateShell } from "./terms-gate-shell"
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
    <TermsGateShell
      testId="supply-terms-gate"
      title={first ? "Our terms for making for JYT" : "Our terms for making for JYT have changed"}
      intro={"You make or supply goods for JYT. These terms cover quality checks, when you are paid, and our designs."}
      body={
        stale ? (
          <Text size="small" className="text-ui-fg-error">
            A newer version of the terms is out. Reload the page to read it.
          </Text>
        ) : (
          <SupplyTermsSummary plain />
        )
      }
      consent={
        stale ? null : (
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
        )
      }
      buttonLabel={stale ? "Reload" : "Accept and continue"}
      buttonTestId="accept-supply-terms-submit"
      disabled={!stale && !ticked}
      loading={accept.isPending}
      onButton={stale ? () => window.location.reload() : onAccept}
    />
  )
}
