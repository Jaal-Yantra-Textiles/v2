/**
 * One line per test, `status<TAB>file<TAB>name`, written to RESULTS_FILE.
 * The same test gives the same line whether its file ran alone or inside
 * group.spec.ts, so two runs can be compared with `diff`.
 */
const fs = require("fs")
const path = require("path")

const ROOT = path.resolve(__dirname, "../..")

module.exports = class ResultsReporter {
  constructor() {
    this.lines = []
  }
  onTestResult(_test, result) {
    for (const t of result.testResults) {
      const inGroup = t.ancestorTitles.find((a) => a.endsWith(".spec.ts"))
      const file = inGroup || path.relative(ROOT, result.testFilePath)
      const name = [...t.ancestorTitles, t.title]
        .filter((a) => a && a !== inGroup)
        .join(" > ")
      this.lines.push(`${t.status}\t${file}\t${name}`)
    }
    if (!result.testResults.length) {
      this.lines.push(`no-tests\t${path.relative(ROOT, result.testFilePath)}\t`)
    }
  }
  onRunComplete() {
    if (!process.env.RESULTS_FILE) return
    fs.appendFileSync(process.env.RESULTS_FILE, this.lines.map((l) => `${l}\n`).join(""))
  }
}
