import { Photo } from "@medusajs/icons"
import { FocusModal, Heading, clx } from "@medusajs/ui"
import { useCallback, useState } from "react"
import { useTranslation } from "react-i18next"

import { smallPhoto } from "../../../../../lib/small-photo"

type Step = "small" | "original" | "failed"

/**
 * One photo in a frame whose size does not depend on it. It fades in once,
 * when it can be drawn whole, and stays. Key it by its URL.
 */
export const BoardPhoto = ({
  url,
  alt,
  big,
  whole,
}: {
  url: string
  alt: string
  big?: boolean
  /** Show all of it, never cut. */
  whole?: boolean
}) => {
  const [step, setStep] = useState<Step>("small")
  const [shown, setShown] = useState(false)
  const show = (img: HTMLImageElement) => {
    // `complete` alone is also true for a picture that failed.
    if (img.naturalWidth) img.decode().then(() => setShown(true), () => setShown(true))
  }
  // Already in the browser's cache: its load event may be over before React listens.
  const ref = useCallback((img: HTMLImageElement | null) => {
    if (img?.complete) show(img)
  }, [])
  const small = smallPhoto(url, big ? 960 : 480)
  const sharper = smallPhoto(url, big ? 1600 : 960)

  return (
    <span className={clx("jyt-pic bg-ui-bg-component", whole && "jyt-pic--whole")}>
      {step === "failed" ? (
        <span className="text-ui-fg-muted absolute inset-0 flex items-center justify-center" role="img" aria-label={alt}>
          <Photo />
        </span>
      ) : (
        <img
          ref={ref}
          src={step === "small" ? small : url}
          srcSet={step === "small" && sharper !== small ? `${small} 1x, ${sharper} 2x` : undefined}
          alt={alt}
          loading={big ? "eager" : "lazy"}
          decoding="async"
          data-shown={shown}
          onLoad={(e) => show(e.currentTarget)}
          // No small copy to be had: the photo itself, then the empty frame.
          onError={() => setStep((s) => (s === "small" && small !== url ? "original" : "failed"))}
        />
      )}
    </span>
  )
}

/** A material's photo in full. */
export const PhotoViewer = ({ photo, onClose }: { photo: { url: string; name: string }; onClose: () => void }) => {
  const { t } = useTranslation()
  const [original, setOriginal] = useState(false)
  return (
    <FocusModal open onOpenChange={(open) => !open && onClose()}>
      <FocusModal.Content>
        <FocusModal.Header>
          <FocusModal.Title asChild>
            <Heading className="min-w-0 break-words">{photo.name}</Heading>
          </FocusModal.Title>
          <FocusModal.Description className="sr-only">
            {t("partner.designs.board.tiles.openMaterial", { name: photo.name })}
          </FocusModal.Description>
        </FocusModal.Header>
        <FocusModal.Body className="bg-ui-bg-subtle flex min-h-0 items-center justify-center p-4">
          <img
            src={original ? photo.url : smallPhoto(photo.url, 1600)}
            alt={photo.name}
            className="max-h-full max-w-full object-contain"
            onError={() => setOriginal(true)}
          />
        </FocusModal.Body>
      </FocusModal.Content>
    </FocusModal>
  )
}
