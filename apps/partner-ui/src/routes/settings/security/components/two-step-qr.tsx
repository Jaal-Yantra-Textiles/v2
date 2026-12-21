import { Text } from "@medusajs/ui"
import QRCode from "qrcode"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

/**
 * The QR code an authenticator app scans. Drawn in the browser from the
 * `otpauth://` address: the secret inside it never goes to a third party.
 */
export const TwoStepQr = ({ value }: { value: string }) => {
  const { t } = useTranslation()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    setFailed(false)
    QRCode.toCanvas(canvas, value, { margin: 2, width: 208, errorCorrectionLevel: "M" }).catch(() =>
      setFailed(true)
    )
  }, [value])

  if (failed) {
    return (
      <div className="border-ui-border-base bg-ui-bg-subtle flex size-[208px] items-center justify-center rounded-md border p-4">
        <Text size="small" className="text-ui-fg-subtle text-center">
          {t(
            "partner.twoStep.setup.scan.qrError",
            "The code picture could not be drawn. Type the key below into your app instead."
          )}
        </Text>
      </div>
    )
  }

  return (
    <canvas
      ref={canvasRef}
      width={208}
      height={208}
      className="border-ui-border-base rounded-md border bg-white"
      data-testid="two-step-qr"
      aria-label={t("partner.twoStep.setup.scan.qrLabel", "QR code for your authenticator app")}
      role="img"
    />
  )
}
