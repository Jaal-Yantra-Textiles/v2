/**
 * #343 — file storage scoped to one partner's folder of the bucket.
 *
 * A dedicated instance runs on an access key that may only touch
 * `tenants/<slug>/*`. If the prefix were dropped, or glued onto the file name
 * without a slash, every upload would land outside that folder and S3 would
 * answer 403: uploads broken on the partner's instance. If a blank prefix
 * were sent, JYT prod's keys would change shape.
 */
import fs from "fs"
import path from "path"

import {
  normalizeS3Prefix,
  s3FileProviderOptions,
} from "../file-storage-config"

const BACKEND = path.join(__dirname, "..", "..", "..")

describe("normalizeS3Prefix", () => {
  it.each([
    [undefined, ""],
    [null, ""],
    ["", ""],
    ["   ", ""],
    ["/", ""],
    ["tenants/sila/", "tenants/sila/"],
    ["tenants/sila", "tenants/sila/"],
    ["/tenants/sila", "tenants/sila/"],
    ["  tenants//sila// ", "tenants/sila/"],
    ["sila", "sila/"],
  ])("%p -> %p", (raw, expected) => {
    expect(normalizeS3Prefix(raw as any)).toBe(expected)
  })

  it.each(["../other", "tenants/../jyt", "./tenants/sila"])(
    "refuses dot segments in %p (would step outside the tenant folder)",
    (raw) => {
      expect(() => normalizeS3Prefix(raw)).toThrow(/S3_PREFIX/)
    }
  )
})

describe("s3FileProviderOptions", () => {
  const base = {
    S3_FILE_URL: "https://files.example.com",
    S3_ACCESS_KEY_ID: "AKIA_TEST",
    S3_SECRET_ACCESS_KEY: "secret",
    S3_REGION: "ap-south-1",
    S3_BUCKET: "jyt-uploads",
    S3_ENDPOINT: "https://s3.ap-south-1.amazonaws.com",
  }

  it("without S3_PREFIX: exactly today's options, no prefix key at all", () => {
    expect(s3FileProviderOptions(base)).toEqual({
      file_url: "https://files.example.com",
      access_key_id: "AKIA_TEST",
      secret_access_key: "secret",
      region: "ap-south-1",
      bucket: "jyt-uploads",
      endpoint: "https://s3.ap-south-1.amazonaws.com",
    })
    expect(
      Object.prototype.hasOwnProperty.call(
        s3FileProviderOptions({ ...base, S3_PREFIX: "  " }),
        "prefix"
      )
    ).toBe(false)
  })

  it("with S3_PREFIX: passes the normalised prefix to file-s3", () => {
    expect(
      s3FileProviderOptions({ ...base, S3_PREFIX: "tenants/sila" }).prefix
    ).toBe("tenants/sila/")
  })

  it("reads process.env by default", () => {
    const before = process.env.S3_PREFIX
    process.env.S3_PREFIX = "tenants/demo"
    try {
      expect(s3FileProviderOptions().prefix).toBe("tenants/demo/")
    } finally {
      if (before === undefined) delete process.env.S3_PREFIX
      else process.env.S3_PREFIX = before
    }
  })
})

describe("config wiring", () => {
  // Only code lines: the configs carry explanatory comments.
  const code = (file: string) =>
    fs
      .readFileSync(path.join(BACKEND, file), "utf8")
      .split("\n")
      .filter((l) => !l.trim().startsWith("//"))
      .join("\n")

  it("medusa-config.prod.ts (what the image runs) builds file-s3 options from the helper", () => {
    const prod = code("medusa-config.prod.ts")
    expect(prod).toMatch(
      /import \{ s3FileProviderOptions \} from "\.\/src\/lib\/file-storage-config"/
    )
    const block = prod.slice(prod.indexOf('"@medusajs/medusa/file-s3"'))
    expect(block.slice(0, 300)).toMatch(/options:\s*s3FileProviderOptions\(\)/)
    // No second, hand-written copy of the S3 env that could skip the prefix.
    expect(prod).not.toMatch(/process\.env\.S3_BUCKET/)
  })

  it("medusa-config.ts's (commented) file-s3 block points at the same helper", () => {
    const dev = fs.readFileSync(path.join(BACKEND, "medusa-config.ts"), "utf8")
    expect(dev).toMatch(/\/\/\s*options: s3FileProviderOptions\(\),/)
    expect(dev).not.toMatch(/process\.env\.S3_BUCKET/)
  })
})
