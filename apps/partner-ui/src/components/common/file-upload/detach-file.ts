/**
 * Copy a picked file's bytes into memory, so the copy no longer depends on the
 * `<input type="file">` it came from.
 *
 * Safari ties a picked file to its input: once the input's value is cleared
 * (we clear it so the same file can be picked again), reading the file later
 * yields nothing, and an upload goes out with an empty body. The server then
 * answers "No files provided for upload". Chrome keeps the file readable, so
 * the bug only showed in Safari.
 *
 * If the bytes cannot be read now, the original file is returned: the upload
 * is then no worse off than before. A very large file is also returned as it
 * is, so a big video is never held in memory twice.
 */
export const DETACH_MAX_BYTES = 64 * 1024 * 1024

export const detachFile = async (file: File): Promise<File> => {
  if (file.size > DETACH_MAX_BYTES) {
    return file
  }
  try {
    const bytes = await file.arrayBuffer()
    return new File([bytes], file.name, {
      type: file.type,
      lastModified: file.lastModified,
    })
  } catch {
    return file
  }
}
