import SwiftUI
import UIKit

/// #3041 slice 4 — the warm textile brand (founder 2026-12-28: indigo-dye
/// blue). The twin of Android's `ui/theme/Color.kt`: keep the two in step.
///
/// Cream page, white cards, warm ink, and ONE brand colour, indigo #2B3A67,
/// only for primary buttons, links and the unread dot. No patterns, no extra
/// badges. Contrast (WCAG AA ≥ 4.5): ink on cream 15.9, subtle 7.0, muted
/// 5.0, indigo on cream 10.2, white on indigo 11.0; dark: link 7.6, white on
/// the dark button 8.2, muted 4.6.
enum JYTColor {
  /// The page behind the cards.
  static let page = Color(uiPage)
  /// Cards, fields, sheets.
  static let card = Color(uiCard)
  /// The brand: primary buttons, links, the unread dot.
  static let brand = Color(uiBrand)
  /// Text on a brand fill.
  static let onBrand = Color.white
  static let ink = Color(dynamic(light: 0x1F1B16, dark: 0xF2EEE6))
  static let subtle = Color(dynamic(light: 0x5B5348, dark: 0xB3ACA1))
  static let muted = Color(dynamic(light: 0x71695D, dark: 0x8E877C))
  static let hairline = Color(dynamic(light: 0xE7E1D6, dark: 0x333336))

  static let uiPage = dynamic(light: 0xFAF6EF, dark: 0x17171B)
  /// Dark: the system's own grouped-row colour, so a hand-drawn card and a
  /// List row are the same surface (and lift correctly inside sheets).
  static let uiCard = UIColor { t in
    t.userInterfaceStyle == .dark ? UIColor.secondarySystemGroupedBackground.resolvedColor(with: t) : rgb(0xFFFFFF)
  }
  /// A quiet warm fill for chips, thumbnails' empty state and input wells.
  static let fill = Color(UIColor { t in
    t.userInterfaceStyle == .dark ? UIColor.tertiarySystemFill.resolvedColor(with: t) : rgb(0xF1EADD)
  })
  /// Light: indigo #2B3A67. Dark: the button is #3A4C85 (white text 8.2);
  /// links read the lighter #9FB0E3 through `uiLink`.
  static let uiBrand = dynamic(light: 0x2B3A67, dark: 0x3A4C85)
  static let uiLink = dynamic(light: 0x2B3A67, dark: 0x9FB0E3)
  /// The app-wide tint: links, toggles, the selected tab, and the stock
  /// prominent buttons that don't set their own colour. Dark #7A8DCB keeps
  /// both jobs readable: as a link on the dark card 5.0, white button text
  /// on it 3.2 (AA for the large, semibold button label).
  static let tint = Color(dynamic(light: 0x2B3A67, dark: 0x7A8DCB))
  /// Links and the unread dot.
  static let link = Color(uiLink)

  static func dynamic(light: UInt32, dark: UInt32) -> UIColor {
    UIColor { $0.userInterfaceStyle == .dark ? rgb(dark) : rgb(light) }
  }

  static func rgb(_ hex: UInt32) -> UIColor {
    UIColor(
      red: CGFloat((hex >> 16) & 0xFF) / 255,
      green: CGFloat((hex >> 8) & 0xFF) / 255,
      blue: CGFloat(hex & 0xFF) / 255,
      alpha: 1)
  }

  /// PURE — the WCAG contrast ratio of two sRGB colours (tests keep AA).
  static func contrast(_ a: UInt32, _ b: UInt32) -> Double {
    func lum(_ hex: UInt32) -> Double {
      func ch(_ v: UInt32) -> Double {
        let c = Double(v) / 255
        return c <= 0.03928 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
      }
      return 0.2126 * ch((hex >> 16) & 0xFF) + 0.7152 * ch((hex >> 8) & 0xFF) + 0.0722 * ch(hex & 0xFF)
    }
    let (x, y) = (lum(a), lum(b))
    return (max(x, y) + 0.05) / (min(x, y) + 0.05)
  }
}

/// Headings one step larger than the stock list headers.
enum JYTFont {
  /// A section's heading ("Waiting on you", "Your products").
  static let heading = Font.title3.weight(.semibold)
  /// A card's title.
  static let cardTitle = Font.headline
  static let body = Font.subheadline
}

/// A white card with 12pt corners and a soft, warm shadow on the cream page.
struct JYTCard: ViewModifier {
  func body(content: Content) -> some View {
    content
      .background(JYTColor.card, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
      .shadow(color: Color(red: 0.23, green: 0.18, blue: 0.12).opacity(0.08), radius: 6, y: 2)
  }
}

extension View {
  func jytCard() -> some View { modifier(JYTCard()) }

  /// A List or Form on the cream page: rows stay the white card colour,
  /// section headings read one step larger and in ink, not grey capitals.
  func jytListPage() -> some View {
    scrollContentBackground(.hidden)
      .background(JYTColor.page.ignoresSafeArea())
      .headerProminence(.increased)
  }

  /// A plain scrolling screen (no List) on the cream page.
  func jytPage() -> some View {
    background(JYTColor.page.ignoresSafeArea())
  }

  /// A section heading in the brand's size, not shouting in capitals.
  func jytSectionHeading() -> some View {
    font(JYTFont.heading).foregroundStyle(JYTColor.ink).textCase(nil)
  }
}

/// A Form on the cream page. Use in place of `Form` (#3041 slice 4).
struct JYTForm<Content: View>: View {
  @ViewBuilder let content: Content
  var body: some View { Form { content }.jytListPage() }
}

/// A List on the cream page. Use in place of a plain `List` (#3041 slice 4).
struct JYTList<Content: View>: View {
  @ViewBuilder let content: Content
  var body: some View { List { content }.jytListPage() }
}

/// A filled button in the brand indigo. The stock `.borderedProminent` takes
/// the app tint, which in dark mode is the lighter link indigo: white on it
/// is only 3.2. This keeps the fill deep (#2B3A67 light, #3A4C85 dark) so
/// the white label is 11.0 / 8.2 in both. A destructive role stays red.
struct JYTProminentButtonStyle: PrimitiveButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    if configuration.role == .destructive {
      Button(configuration).buttonStyle(.borderedProminent)
    } else {
      Button(configuration).buttonStyle(.borderedProminent).tint(JYTColor.brand)
    }
  }
}

extension PrimitiveButtonStyle where Self == JYTProminentButtonStyle {
  static var jytProminent: JYTProminentButtonStyle { JYTProminentButtonStyle() }
}
