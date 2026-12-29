import { DocumentText, Photo, PlaySolid } from "@medusajs/icons"
import { Text, clx } from "@medusajs/ui"
import { useState } from "react"

import type { MediaFile } from "../../../hooks/api/partner-media"

export const mediaName = (file: Pick<MediaFile, "title" | "original_name">) => file.title || file.original_name

/**
 * A file as a picture: the photo itself, a video's first frame, or an icon
 * with the kind of file. A photo the browser cannot show (HEIC outside
 * Safari) falls back to the icon instead of a broken image.
 */
export const MediaPreview = ({ file, large }: { file: MediaFile; large?: boolean }) => {
  const [failed, setFailed] = useState(false)
  const fit = large ? "object-contain" : "object-cover"

  if (file.file_type === "image" && !failed) {
    return (
      <img
        src={file.file_path}
        alt={file.alt_text || ""}
        loading="lazy"
        onError={() => setFailed(true)}
        className={clx("size-full", fit)}
      />
    )
  }
  if (file.file_type === "video" && !failed) {
    return large ? (
      <video src={file.file_path} controls playsInline onError={() => setFailed(true)} className="size-full bg-black object-contain" />
    ) : (
      <div className="relative size-full">
        <video
          src={file.file_path}
          muted
          playsInline
          preload="metadata"
          tabIndex={-1}
          onError={() => setFailed(true)}
          className="size-full bg-black object-cover"
        />
        <span className="absolute inset-0 flex items-center justify-center text-white drop-shadow-md">
          <PlaySolid />
        </span>
      </div>
    )
  }
  const Icon = file.file_type === "image" ? Photo : DocumentText
  return (
    <div className="text-ui-fg-muted flex size-full flex-col items-center justify-center gap-y-1.5">
      <Icon />
      <Text size="xsmall" weight="plus" className="uppercase">
        {file.extension || file.file_type}
      </Text>
    </div>
  )
}
