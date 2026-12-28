import { beforeEach, describe, expect, it, vi } from "vitest"

const fetchMock = vi.fn()
vi.mock("../client", () => ({ sdk: { client: { fetch: (...a: unknown[]) => fetchMock(...a) } } }))

import { fetchRunSizeSheet, sizeSheetFileNameFrom } from "../size-sheet-download"

const response = (body: BlobPart[], headers: Record<string, string>) =>
  ({
    headers: new Headers(headers),
    blob: async () => new Blob(body, { type: headers["content-type"] }),
  }) as unknown as Response

describe("run size sheet download (#3008)", () => {
  beforeEach(() => fetchMock.mockReset())

  it("reads the file name the server sent", () => {
    expect(sizeSheetFileNameFrom('inline; filename="size-sheet-kurta.pdf"')).toBe(
      "size-sheet-kurta.pdf"
    )
    expect(sizeSheetFileNameFrom("attachment; filename*=UTF-8''size%20sheet.pdf")).toBe(
      "size sheet.pdf"
    )
  })

  it("falls back to a safe name, and never keeps a path", () => {
    expect(sizeSheetFileNameFrom(null)).toBe("size-sheet.pdf")
    expect(sizeSheetFileNameFrom("inline")).toBe("size-sheet.pdf")
    expect(sizeSheetFileNameFrom('inline; filename="../../etc/run"')).toBe("..-..-etc-run.pdf")
  })

  it("asks for this run's sheet as a PDF, signed in", async () => {
    fetchMock.mockResolvedValue(
      response(["%PDF-1.7"], {
        "content-type": "application/pdf",
        "content-disposition": 'inline; filename="run.pdf"',
      })
    )
    const out = await fetchRunSizeSheet("prod_run_1")
    expect(fetchMock).toHaveBeenCalledWith("/partners/production-runs/prod_run_1/size-sheet", {
      method: "GET",
      headers: { accept: "application/pdf" },
    })
    expect(out.fileName).toBe("run.pdf")
    expect(out.blob.size).toBeGreaterThan(0)
  })

  it("refuses an answer that is not a PDF, or is empty", async () => {
    fetchMock.mockResolvedValue(response(["<html>"], { "content-type": "text/html" }))
    await expect(fetchRunSizeSheet("r")).rejects.toThrow(/PDF/)
    fetchMock.mockResolvedValue(response([], { "content-type": "application/pdf" }))
    await expect(fetchRunSizeSheet("r")).rejects.toThrow(/empty/)
  })
})
