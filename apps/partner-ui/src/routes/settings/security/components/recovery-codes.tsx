import { Button, Checkbox, Copy, Label, Text } from "@medusajs/ui"
import { useId } from "react"
import { useTranslation } from "react-i18next"

type Props = {
  codes: string[]
  /** Ticked "I have saved these codes". */
  saved: boolean
  onSavedChange: (saved: boolean) => void
}

/**
 * The recovery codes, shown ONCE. The server keeps only a scrambled copy, so
 * they cannot be shown again: the person must tick that they saved them before
 * the screen lets them leave.
 */
export const RecoveryCodes = ({ codes, saved, onSavedChange }: Props) => {
  const { t } = useTranslation()
  const id = useId()

  const download = () => {
    const text = [
      t("partner.twoStep.codes.fileHeading", "JYT Partner recovery codes"),
      t(
        "partner.twoStep.codes.fileHint",
        "Each code signs you in once if you lose your phone. Keep this file somewhere safe."
      ),
      "",
      ...codes,
      "",
    ].join("\n")
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }))
    const link = document.createElement("a")
    link.href = url
    link.download = "jyt-recovery-codes.txt"
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex w-full flex-col gap-y-4">
      <div
        className="border-ui-border-base bg-ui-bg-subtle grid grid-cols-1 gap-x-6 gap-y-2 rounded-lg border p-4 sm:grid-cols-2"
        data-testid="two-step-recovery-codes"
      >
        {codes.map((code) => (
          <Text key={code} size="small" className="break-all font-mono">
            {code}
          </Text>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Copy content={codes.join("\n")} asChild>
          <Button variant="secondary" size="small" type="button">
            {t("actions.copy")}
          </Button>
        </Copy>
        <Button variant="secondary" size="small" type="button" onClick={download}>
          {t("actions.download")}
        </Button>
      </div>
      <div className="flex items-start gap-x-2">
        <Checkbox
          id={id}
          checked={saved}
          onCheckedChange={(v) => onSavedChange(v === true)}
          data-testid="two-step-codes-saved"
        />
        <Label htmlFor={id} size="small" className="text-ui-fg-base">
          {t("partner.twoStep.codes.saved", "I have saved these codes somewhere safe")}
        </Label>
      </div>
    </div>
  )
}
