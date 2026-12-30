import { replaceTextInContent } from "../replace-text"

const doc = () => ({
  title: "Our story",
  body: {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "We weave at home." }] },
      { type: "youtube", attrs: { src: "https://www.youtube.com/watch?v=abc", width: 640 } },
      { type: "paragraph", content: [{ type: "text", text: "All of our products carry a certificate, always. Every piece is checked." }] },
    ],
  },
})

describe("replaceTextInContent", () => {
  it("🔴 changes one sentence and keeps the video and every other paragraph", () => {
    const before = doc()
    const after: any = replaceTextInContent(before, [
      { find: "All of our products carry a certificate, always.", replace: "Some of our products carry a certificate." },
    ])
    const expected: any = doc()
    expected.body.content[2].content[0].text = "Some of our products carry a certificate. Every piece is checked."
    expect(after).toEqual(expected)
    // The stored block is not edited in place.
    expect(before).toEqual(doc())
  })

  it("refuses words that are not there, or are there more than once", () => {
    expect(() => replaceTextInContent(doc(), [{ find: "Nowhere", replace: "x" }])).toThrow(/not in this block/)
    expect(() => replaceTextInContent({ body: "one two one" }, [{ find: "one", replace: "x" }])).toThrow(/2 times/)
  })

  it("never matches an address or a block type", () => {
    expect(() => replaceTextInContent(doc(), [{ find: "youtube", replace: "x" }])).toThrow(/not in this block/)
  })

  it("applies edits in order, all or none", () => {
    expect(replaceTextInContent({ body: "red wool" }, [{ find: "red", replace: "blue" }, { find: "blue wool", replace: "blue silk" }])).toEqual({ body: "blue silk" })
    expect(() => replaceTextInContent({ body: "red wool" }, [{ find: "red", replace: "blue" }, { find: "green", replace: "x" }])).toThrow(/replace_text\[1\]/)
  })

  it("cannot put markup into an HTML body, and types the new words as sent", () => {
    expect(replaceTextInContent({ body: "<p>Hello there</p>" }, [{ find: "there", replace: "<script>&" }])).toEqual({ body: "<p>Hello &lt;script&gt;&amp;</p>" })
    expect(replaceTextInContent({ body: "Price" }, [{ find: "Price", replace: "$& $1" }])).toEqual({ body: "$& $1" })
  })
})
