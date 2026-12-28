import XCTest
@testable import JYTPartner

/// #3041 slice 4 — the brand palette stays readable (WCAG AA: 4.5 for
/// text, 3.0 for large/bold button labels). Keep in step with Android's
/// ThemeContrastTest.
final class ThemeTests: XCTestCase {
  /// Every filled button goes through `.jytProminent`: the stock style
  /// would take the lighter dark-mode tint (white on it is 3.2).
  func testNoStockProminentButtonsOutsideTheTheme() throws {
    let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
      .deletingLastPathComponent().appendingPathComponent("JYTPartner")
    let files = FileManager.default.enumerator(at: views, includingPropertiesForKeys: nil)!
      .compactMap { $0 as? URL }.filter { $0.pathExtension == "swift" && $0.lastPathComponent != "Theme.swift" }
    XCTAssertGreaterThan(files.count, 40)
    for f in files {
      let text = try String(contentsOf: f, encoding: .utf8)
      let stock = text.components(separatedBy: ".borderedProminent").count - 1
      let branded = text.components(separatedBy: ".tint(JYTColor.brand)").count - 1
      XCTAssertLessThanOrEqual(stock, branded, "\(f.lastPathComponent) has a stock filled button; use .buttonStyle(.jytProminent)")
    }
  }

  private func aa(_ fg: UInt32, _ bg: UInt32, _ min: Double = 4.5, file: StaticString = #filePath, line: UInt = #line) {
    let r = JYTColor.contrast(fg, bg)
    XCTAssertGreaterThanOrEqual(r, min, String(format: "%06X on %06X is %.2f", fg, bg, r), file: file, line: line)
  }

  func testContrastFormulaMatchesKnownPairs() {
    XCTAssertEqual(JYTColor.contrast(0x000000, 0xFFFFFF), 21, accuracy: 0.01)
    XCTAssertEqual(JYTColor.contrast(0xFFFFFF, 0xFFFFFF), 1, accuracy: 0.001)
  }

  func testLightPaletteIsReadable() {
    for bg: UInt32 in [0xFAF6EF, 0xFFFFFF] {
      aa(0x1F1B16, bg); aa(0x5B5348, bg); aa(0x71695D, bg); aa(0x2B3A67, bg)
    }
    aa(0xFFFFFF, 0x2B3A67)
  }

  func testDarkPaletteIsReadable() {
    for bg: UInt32 in [0x17171B, 0x202024] {
      aa(0xF2EEE6, bg); aa(0xB3ACA1, bg); aa(0x8E877C, bg); aa(0x9FB0E3, bg); aa(0x7A8DCB, bg)
    }
    // Filled buttons (.jytProminent) use the deep indigo, never the tint.
    aa(0xFFFFFF, 0x3A4C85)
  }
}
