import { apexAllowCandidates } from "../apex-allowed/apex-candidates"

describe("apexAllowCandidates", () => {
  it("looks up a bare domain and its www twin", () => {
    expect(apexAllowCandidates("ielocraft.in")).toEqual(["ielocraft.in", "www.ielocraft.in"])
    expect(apexAllowCandidates(" AurumKashmir.com. ")).toEqual(["aurumkashmir.com", "www.aurumkashmir.com"])
  })

  it("refuses our own zones", () => {
    expect(apexAllowCandidates("cicilabel.com")).toBeNull()
    expect(apexAllowCandidates("shop.cicilabel.com")).toBeNull()
    expect(apexAllowCandidates("jaalyantra.com")).toBeNull()
  })

  it("refuses www hosts, ports, paths and junk", () => {
    expect(apexAllowCandidates("www.ielocraft.in")).toBeNull()
    expect(apexAllowCandidates("ielocraft.in:443")).toBeNull()
    expect(apexAllowCandidates("ielocraft.in/x")).toBeNull()
    expect(apexAllowCandidates("localhost")).toBeNull()
    expect(apexAllowCandidates("")).toBeNull()
    expect(apexAllowCandidates("-bad.com")).toBeNull()
  })
})
