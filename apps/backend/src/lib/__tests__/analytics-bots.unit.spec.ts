import { botFamily, isDeclaredBot } from "../analytics-bots"

const CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36"

describe("isDeclaredBot", () => {
  it.each([
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/116.0.1938.76 Safari/537.36",
    "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/156.0.8071.0 Safari/537.36",
    "Mozilla/5.0 (compatible; Baiduspider-render/2.0; +http://www.baidu.com/search/spider.html)",
    "Mozilla/5.0 (X11; Linux x86_64; Storebot-Google/1.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36",
    `${CHROME} some-crawler/1.0`,
    "GenericWebCrawler/1.0",
    "pc",
    "android",
    "",
  ])("a declared program: %s", (ua) => {
    expect(isDeclaredBot(ua)).toBe(true)
  })

  it("no user agent at all", () => {
    expect(isDeclaredBot(null)).toBe(true)
    expect(isDeclaredBot(undefined)).toBe(true)
  })

  it.each([
    CHROME,
    "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/159.0.0.0 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Linux; Android 13; CUBOT KINGKONG 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0",
    // A script calling the endpoint is short, and is not a crawler.
    "axios/1.7.2",
    "node",
  ])("a browser: %s", (ua) => {
    expect(isDeclaredBot(ua)).toBe(false)
  })
})

describe("botFamily", () => {
  it("names the crawler", () => {
    expect(botFamily("Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)")).toBe("ahrefsbot")
    expect(botFamily("Mozilla/5.0 (X11) HeadlessChrome/156.0 Safari/537.36")).toBe("headless")
    expect(botFamily("pc")).toBe("junk: pc")
    expect(botFamily("")).toBe("empty")
  })
})
