import { Button, FocusModal, Heading, Hint, Input, OtpInput, Text } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { isFetchError } from "../../../../lib/is-fetch-error"
import { isCodeReady, type TwoStepMethod } from "../../../../lib/two-step"

type Props = {
  title: string
  /** Shown above the 6-digit boxes. */
  appBody: string
  /** Shown above the recovery-code field. */
  recoveryBody: string
  confirmLabel: string
  danger?: boolean
  /** Do the thing with this code. Throw to show "that code did not match". */
  onSubmit: (method: TwoStepMethod, code: string) => Promise<void>
  onClose: () => void
}

/**
 * Asks for a current code before something sensitive (turning two-step
 * sign-in off). An authenticator code, or a recovery code when the phone is
 * lost. The server checks the code; this only collects it.
 */
export const TwoStepCodeModal = ({
  title,
  appBody,
  recoveryBody,
  confirmLabel,
  danger,
  onSubmit,
  onClose,
}: Props) => {
  const { t } = useTranslation()
  const [method, setMethod] = useState<TwoStepMethod>("totp")
  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const isRecovery = method === "recovery_code"

  const submit = async (value = code) => {
    if (busy || !isCodeReady(method, value)) return
    setError(null)
    setBusy(true)
    try {
      await onSubmit(method, value)
    } catch (e) {
      setCode("")
      const message = isFetchError(e) ? e.message || "" : ""
      setError(
        /invalid|required/i.test(message)
          ? t("partner.twoStep.turnOff.wrong", "That code did not match.")
          : t("partner.twoStep.turnOff.failed", "That did not work. Please try again.")
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <FocusModal open onOpenChange={(open) => !open && !busy && onClose()}>
      <FocusModal.Content
        className="inset-auto left-1/2 top-1/2 flex max-h-[calc(100dvh-32px)] w-[calc(100vw-32px)] max-w-[440px] -translate-x-1/2 -translate-y-1/2 flex-col"
        data-testid="two-step-code-modal"
      >
        <FocusModal.Header>
          <FocusModal.Title asChild>
            <Text size="small" weight="plus">
              {title}
            </Text>
          </FocusModal.Title>
        </FocusModal.Header>
        <FocusModal.Body className="min-h-0 flex-1 overflow-y-auto p-6" data-lenis-prevent>
          <div className="flex flex-col items-center gap-y-5">
            <div className="flex flex-col gap-y-1 text-center">
              <Heading level="h2">{title}</Heading>
              <Text size="small" className="text-ui-fg-subtle">
                {isRecovery ? recoveryBody : appBody}
              </Text>
            </div>
            {isRecovery ? (
              <Input
                autoFocus
                autoComplete="one-time-code"
                autoCapitalize="none"
                spellCheck={false}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                disabled={busy}
                className="font-mono"
                placeholder={t("partner.twoStep.login.recoveryPlaceholder", "Recovery code")}
                aria-label={t("partner.twoStep.login.recoveryPlaceholder", "Recovery code")}
                data-testid="two-step-code-modal-recovery"
              />
            ) : (
              <OtpInput
                autoFocus
                value={code}
                onChange={setCode}
                disabled={busy}
                data-testid="two-step-code-modal-code"
              />
            )}
            {error && (
              <Hint className="inline-flex" variant="error">
                {error}
              </Hint>
            )}
            <button
              type="button"
              className="txt-small text-ui-fg-interactive transition-fg hover:text-ui-fg-interactive-hover font-medium outline-none"
              onClick={() => {
                setMethod(isRecovery ? "totp" : "recovery_code")
                setCode("")
                setError(null)
              }}
              data-testid="two-step-code-modal-switch"
            >
              {isRecovery
                ? t("partner.twoStep.login.useApp", "Use a code from the app")
                : t("partner.twoStep.turnOff.useRecovery", "Lost your phone? Use a recovery code")}
            </button>
          </div>
        </FocusModal.Body>
        <FocusModal.Footer>
          <Button variant="secondary" type="button" disabled={busy} onClick={onClose}>
            {t("actions.cancel")}
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            type="button"
            isLoading={busy}
            disabled={!isCodeReady(method, code)}
            onClick={() => void submit()}
            data-testid="two-step-code-modal-confirm"
          >
            {confirmLabel}
          </Button>
        </FocusModal.Footer>
      </FocusModal.Content>
    </FocusModal>
  )
}
