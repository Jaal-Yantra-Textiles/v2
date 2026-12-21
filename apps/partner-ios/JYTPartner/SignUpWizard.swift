import Foundation

// Sign-up as a short wizard, the web portal's /register (#2939) and the
// Android app's SignUpWizard.kt: one small group of fields per step, then our
// terms. Same steps, labels and messages as partner-ui
// `routes/register/register.tsx`. Pure — no UI, no network.

/// The seller and maker terms a new account accepts. Bump with the backend's
/// `SELLER_TERMS_VERSION` (src/lib/seller-terms.ts) and the web portal's.
enum SellerTerms {
  static let url = URL(string: "https://www.jaalyantra.com/seller-terms")!
  static let version = "2026-12-11"

  /// The terms in plain words (partner-ui `seller-terms-summary.tsx`).
  static let points: [(title: String, body: String)] = [
    ("We check you first", "For handwoven and handmade products, we send someone to your location to see your workshop, your looms and the people who make the work. For everyone, a person on our team checks your details and your products by hand before they go live."),
    ("Be honest, be fair", "Describe every product truthfully (handloom or power loom, natural or synthetic dye). Pay the people who work with you fairly and on time. No child or forced labour, ever."),
    ("Who holds the money", "If the buyer pays through JYT, we hold it, handle refunds and tax, and pay you. If you use your own payment account, refunds, tax and paying any maker are yours to handle."),
    ("What we charge", "Sales we collect: 2% for payments and 15% commission, taken from your payout; when a maker ships for you, the 15% is only on your share. Your own payment account: ₹1,000 a month (or your dedicated instance's fee), plus 15% on buyers we bring and on work by makers we onboarded. Shipping through JYT: the courier cost per parcel; the ₹1,000 plan includes 5 parcels a month up to 1 kg each (from 1 January 2027)."),
    ("When you get paid", "Sellers: 7 days after the buyer has everything. Makers: once the courier has the parcel."),
    ("Returns", "The seller carries returns. A maker who shipped as asked keeps their pay."),
  ]
}

enum SignUpStep: Int, CaseIterable {
  case business, aboutYou, signIn, terms

  var label: String {
    switch self {
    case .business: return "Your business"
    case .aboutYou: return "About you"
    case .signIn: return "Sign-in details"
    case .terms: return "Our terms"
    }
  }

  var isLast: Bool { self == Self.allCases.last }
  var next: SignUpStep { SignUpStep(rawValue: rawValue + 1) ?? self }
  var previous: SignUpStep { SignUpStep(rawValue: rawValue - 1) ?? self }

  /// "Step 2 of 4 · About you"
  var marker: String { "Step \(rawValue + 1) of \(Self.allCases.count) · \(label)" }
}

struct SignUpFields: Equatable {
  var companyName = ""
  var handle = ""
  var firstName = ""
  var lastName = ""
  var email = ""
  var password = ""
}

enum SignUpRules {
  private static func blank(_ s: String) -> Bool {
    s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
  }

  private static func looksLikeEmail(_ s: String) -> Bool {
    let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
    return t.range(of: #"^[^@\s]+@[^@\s]+\.[^@\s]+$"#, options: .regularExpression) != nil
  }

  /// The first problem on `step`, in the web form's words, or nil to move
  /// on. The terms step has no fields: its button stays off until "I
  /// accept" is ticked. The server still has the last word.
  static func problem(_ step: SignUpStep, _ f: SignUpFields) -> String? {
    switch step {
    case .business:
      if blank(f.companyName) { return "Company name is required" }
      if blank(f.handle) { return "Handle is required" }
    case .aboutYou:
      if blank(f.firstName) { return "First name is required" }
      if blank(f.lastName) { return "Last name is required" }
    case .signIn:
      if !looksLikeEmail(f.email) { return "Invalid email address" }
      if f.password.count < 8 { return "Password must be at least 8 characters" }
    case .terms:
      return nil
    }
    return nil
  }

  /// The first step with a problem (to jump back to before creating), or nil.
  static func firstProblem(_ f: SignUpFields) -> (step: SignUpStep, message: String)? {
    for step in SignUpStep.allCases {
      if let message = problem(step, f) { return (step, message) }
    }
    return nil
  }

  /// A handle suggested from the company name while the person has not
  /// typed their own ("Loom & Co. Studio" → "loom-co-studio").
  static func suggestHandle(_ companyName: String) -> String {
    let slug = companyName.lowercased()
      .replacingOccurrences(of: "[^a-z0-9]+", with: "-", options: .regularExpression)
      .trimmingCharacters(in: CharacterSet(charactersIn: "-"))
    return String(slug.prefix(60))
  }
}
