/**
 * Bytes are copied when the files are picked: Safari empties a picked file once
 * its input is cleared (#3075). Files that came out empty are dropped.
 */
export const copyPickedFiles = async (list: FileList | File[] | null): Promise<File[]> => {
  const copies = await Promise.all(
    Array.from(list ?? []).map(async (f) => new File([await f.arrayBuffer()], f.name, { type: f.type }))
  )
  return copies.filter((f) => f.size > 0)
}
