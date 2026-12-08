import { Button, Checkbox, Heading, Label, Text, toast } from "@medusajs/ui"
import { useState } from "react"

import { useAcceptPartnerTerms, usePartnerTerms } from "../../../hooks/api/partner-terms"
import { SELLER_TERMS_VERSION, SellerTermsSummary } from "../../../routes/register/seller-terms-summary"

/**
 * Partners who joined before the seller and maker terms (or accepted an older
 * version) are asked to accept the current ones on their next visit. Shown
 * over the portal until they do; nothing is recorded without the tick.
 * Absent or unreadable status shows nothing — never a wall in front of work
 * because the check failed.
 */
export const TermsReacceptGate = () => {
  const { data: terms } = usePartnerTerms()
  const accept = useAcceptPartnerTerms()
  const [ticked, setTicked] = useState(false)

  if (!terms?.needs_acceptance) return null
  // The summary on this screen describes SELLER_TERMS_VERSION. If the server
  // has moved on, this build cannot show the right text: send them to reload.
  const stale = terms.current_version !== SELLER_TERMS_VERSION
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
      data-testid="terms-reaccept-gate"
    >
      <div className="bg-ui-bg-base shadow-elevation-modal flex max-h-[90vh] w-full max-w-lg flex-col gap-y-3 overflow-y-auto rounded-xl p-6">
        <Heading level="h2">{first ? "Our terms for sellers and makers" : "Our terms have changed"}</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          {first
            ? "Before you carry on, please read and accept the terms that cover payments, charges and returns."
            : "Please read and accept the updated terms to carry on."}
        </Text>
        {stale ? (
          <Text size="small" className="text-ui-fg-error">
            A newer version of the terms is out. Reload the page to read it.
          </Text>
        ) : (
          <>
            <SellerTermsSummary />
            <div className="flex items-start gap-x-2 text-left">
              <Checkbox
                id="reaccept_terms"
                checked={ticked}
                onCheckedChange={(v) => setTicked(v === true)}
                data-testid="reaccept-seller-terms"
              />
              <Label htmlFor="reaccept_terms" size="small" className="text-ui-fg-subtle cursor-pointer">
                I have read and accept the{" "}
                <a
                  href={terms.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-ui-fg-interactive underline"
                  onClick={(e) => e.stopPropagation()}
                >
                  seller and maker terms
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
          data-testid="reaccept-seller-terms-submit"
        >
          {stale ? "Reload" : "Accept and continue"}
        </Button>
      </div>
    </div>
  )
}
