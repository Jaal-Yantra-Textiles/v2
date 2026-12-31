import { spawnSync } from "node:child_process"
import path from "node:path"

const SCRIPT = path.resolve(__dirname, "../../../scripts/check-personal-details.mjs")

const run = (diff: string, args = ["--stdin"]) => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { input: diff, encoding: "utf8" })
  return { status: r.status, text: `${r.stdout}${r.stderr}` }
}

const diffOf = (added: string[], removed: string[] = [], file = "a/x.ts") =>
  [
    `diff --git a/${file} b/${file}`,
    `--- a/${file}`,
    `+++ b/${file}`,
    `@@ -10,${removed.length} +20,${added.length} @@`,
    ...removed.map((l) => `-${l}`),
    ...added.map((l) => `+${l}`),
    "",
  ].join("\n")

// Joined at run time, so this file passes the check it tests.
const PHONE = ["98111", "22233"].join("")
const GSTIN = ["27", "AAAPL", "1234", "C1ZV"].join("")
const PAN = ["AAAPL", "1234", "C"].join("")

describe("check-personal-details", () => {
  it.each([
    ["a bare mobile", `phone: "${PHONE}"`, "mobile number"],
    ["a mobile with +91", `+91 ${PHONE}`, "mobile number"],
    ["a mobile with 91 and no plus", `wa.me/91${PHONE}`, "mobile number"],
    ["a mobile split in two", `${PHONE.slice(0, 5)} ${PHONE.slice(5)}`, "mobile number"],
    ["a mobile split in three", `${PHONE.slice(0, 3)}-${PHONE.slice(3, 6)}-${PHONE.slice(6)}`, "mobile number"],
    ["a GSTIN", `gstin: "${GSTIN}"`, "GSTIN"],
    ["a PAN", `pan: "${PAN}"`, "PAN"],
  ])("fails on %s, names the line and hides the value", (_n, line, kind) => {
    const r = run(diffOf(["ok", line]))
    expect(r.status).toBe(1)
    expect(r.text).toContain(`a/x.ts:21 looks like a real ${kind}`)
    expect(r.text).not.toContain(PHONE)
    expect(r.text).not.toContain(PAN)
  })

  it.each([
    "9000012345", "+91 90000 00001", "919000000101", "98765 43210", "+919876543210",
    "29ABCDE1234F1Z5", "ABCDE1234F",
    "1786657200000", "01FAKE00750000000000000075", "0.9811122233", "41712510000114",
  ])("passes %s", (value) => {
    expect(run(diffOf([`v: "${value}"`]))).toMatchObject({ status: 0 })
  })

  it("a real value beside a fake one still fails", () => {
    expect(run(diffOf([`["9000000001", "${PHONE}"]`])).status).toBe(1)
  })

  it("ignores removed lines and generated files", () => {
    expect(run(diffOf(["clean"], [PHONE])).status).toBe(0)
    expect(run(diffOf([PHONE], [], "apps/backend/workflow-schemas.json")).status).toBe(0)
  })

  it("takes an allow comment with a reason, on the line or the one above, and no further", () => {
    const allow = "// personal-details: allow courier sample"
    expect(run(diffOf([`"${PHONE}" ${allow}`])).status).toBe(0)
    expect(run(diffOf([allow, PHONE])).status).toBe(0)
    expect(run(diffOf([allow, "x", PHONE])).status).toBe(1)
    expect(run(diffOf([`${PHONE} // personal-details: allow`])).status).toBe(1)
  })

  it("an added line that looks like a file header cannot hide what follows", () => {
    expect(run(diffOf(["++ b/CHANGELOG.md", PHONE])).text).toContain("a/x.ts:21")
  })

  it("does not pass when the diff could not be read", () => {
    expect(run("", ["no-such-ref"]).status).toBe(2)
  })
})
