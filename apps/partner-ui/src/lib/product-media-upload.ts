/**
 * Uploading the photos added on a product's "Edit media" form.
 *
 * The form used to send every new photo full size (8 to 10 MB each off a
 * phone) in ONE request, with no sign that anything was happening. This does
 * what product create does: each photo is made smaller first, sent on its
 * own, and counted.
 *
 * PURE apart from the two functions handed in, so it is tested with no
 * browser and no server.
 */

export type MediaEntry = { url?: string; file?: File | null }

export type UploadMediaDeps = {
  /** Make the file ready to send (shrink it; refuse one that is too large). */
  prepare: (file: File) => Promise<File>
  /** Send ONE file; resolves with what the server stored. */
  send: (file: File) => Promise<Array<{ url?: string | null }>>
  /**
   * Photos already sent by an earlier try of the same form, by file. A photo
   * that went up before the one that failed is not sent a second time.
   */
  sent: WeakMap<File, string>
  onProgress?: (done: number, total: number) => void
}

/**
 * The same entries, in the same order, with every new photo's `url` replaced
 * by the address the server stored it at. Entries with no file are untouched.
 * The first failure stops the rest and rejects; nothing is returned then, so
 * a product is never saved with a photo that did not go up.
 */
export const uploadPendingMedia = async <M extends MediaEntry>(
  media: M[],
  { prepare, send, sent, onProgress }: UploadMediaDeps
): Promise<M[]> => {
  const pending = media.filter((m) => !!m.file && !sent.has(m.file))
  let done = 0
  if (pending.length) {
    onProgress?.(0, pending.length)
  }

  const out: M[] = []
  for (const entry of media) {
    const file = entry.file
    if (!file) {
      out.push(entry)
      continue
    }
    let url = sent.get(file)
    if (!url) {
      const stored = await send(await prepare(file))
      const first = stored?.[0]?.url
      // One file in, one address out. Anything else would pair photos with
      // the wrong addresses further down.
      if (stored?.length !== 1 || !first) {
        throw new Error(
          `"${file.name}" could not be uploaded. Please try again.`
        )
      }
      url = first
      sent.set(file, url)
      done += 1
      onProgress?.(done, pending.length)
    }
    out.push({ ...entry, url })
  }
  return out
}
