import { isOwnStorageUrl, ownStorageBases } from "../own-storage-url"

describe("own storage URL (#3131)", () => {
  const bases = ownStorageBases({
    S3_FILE_URL: "https://media.example.com/",
    S3_BUCKET: "jyt-media",
    S3_REGION: "ap-south-1",
    MEDUSA_BACKEND_URL: "https://api.example.com",
  })

  it("collects the CDN base, the AWS bucket host and the backend's /static", () => {
    expect(bases).toEqual(
      expect.arrayContaining([
        "https://media.example.com/",
        "https://jyt-media.s3.ap-south-1.amazonaws.com/",
        "https://api.example.com/static/",
      ])
    )
  })

  it.each([
    ["https://media.example.com/partners/a.jpg", true],
    ["https://jyt-media.s3.ap-south-1.amazonaws.com/x/b.png", true],
    ["https://api.example.com/static/c.jpg", true],
    ["https://media.example.com/", false],
    ["http://media.example.com/partners/a.jpg", false],
    ["https://media.example.com.evil.test/a.jpg", false],
    ["https://api.example.com/admin/users", false],
    ["https://api.example.com/static/../admin/users", false],
    ["javascript:alert(1)", false],
    ["data:image/png;base64,AAAA", false],
    ["/etc/passwd", false],
    ["", false],
  ])("%s → %s", (url, want) => {
    expect(isOwnStorageUrl(url, bases)).toBe(want)
  })

  it("allows plain http only on localhost (local file provider)", () => {
    const local = ownStorageBases({})
    expect(isOwnStorageUrl("http://localhost:9000/static/a.jpg", local)).toBe(true)
    expect(isOwnStorageUrl("http://example.com/static/a.jpg", local)).toBe(false)
  })

  it("takes Cloudflare's resize form of one of our files, nothing else behind /cdn-cgi/", () => {
    const prod = ownStorageBases({ S3_FILE_URL: "https://cdn.example.com/bucket" })
    expect(isOwnStorageUrl("https://cdn.example.com/cdn-cgi/image/format=auto,width=400/bucket/logo.png", prod)).toBe(true)
    expect(isOwnStorageUrl("https://cdn.example.com/cdn-cgi/image/width=1/other/logo.png", prod)).toBe(false)
    expect(isOwnStorageUrl("https://cdn.example.com/cdn-cgi/image/width=1/bucket/", prod)).toBe(false)
    expect(isOwnStorageUrl("https://evil.test/cdn-cgi/image/width=1/bucket/logo.png", prod)).toBe(false)
    expect(isOwnStorageUrl("https://cdn.example.com/cdn-cgi/image/width=1/https://evil.test/bucket/x.png", prod)).toBe(false)
  })
})
