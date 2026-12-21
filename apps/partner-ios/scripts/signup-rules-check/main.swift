import Foundation

// Checks for SignUpWizard.swift — the app has no XCTest target, so this is
// compiled together with that one pure file and run on the Mac:
//   apps/partner-ios/scripts/check-signup-rules.sh
// The same cases as the Android app's SignUpWizardTest.kt.

var failures = 0
func expect<T: Equatable>(_ actual: T, _ expected: T, _ what: String, line: Int = #line) {
  if actual != expected {
    failures += 1
    print("FAIL line \(line): \(what): got \(actual), expected \(expected)")
  }
}

let ok = SignUpFields(
  companyName: "Loom House", handle: "loom-house", firstName: "Asha",
  lastName: "Rao", email: "asha@example.com", password: "password1")
let empty = SignUpFields()

// four steps in the web's order, terms last
expect(SignUpStep.allCases.map(\.label), ["Your business", "About you", "Sign-in details", "Our terms"], "steps")
expect(SignUpStep.aboutYou.marker, "Step 2 of 4 · About you", "marker")
expect(SignUpStep.terms.isLast, true, "terms is last")
expect(SignUpStep.signIn.isLast, false, "sign-in is not last")
expect(SignUpStep.terms.next, .terms, "no step after terms")
expect(SignUpStep.business.previous, .business, "no step before business")

// each step checks only its own fields, in the web form's words
expect(SignUpRules.problem(.business, empty), "Company name is required", "company")
var noHandle = empty; noHandle.companyName = "X"
expect(SignUpRules.problem(.business, noHandle), "Handle is required", "handle")
expect(SignUpRules.problem(.aboutYou, empty), "First name is required", "first name")
var noLast = empty; noLast.firstName = "A"
expect(SignUpRules.problem(.aboutYou, noLast), "Last name is required", "last name")
var badEmail = ok; badEmail.email = "not-an-email"
expect(SignUpRules.problem(.signIn, badEmail), "Invalid email address", "email")
var shortPassword = ok; shortPassword.password = "short"
expect(SignUpRules.problem(.signIn, shortPassword), "Password must be at least 8 characters", "password")
var businessOnly = empty; businessOnly.companyName = "X"; businessOnly.handle = "x"
expect(SignUpRules.problem(.business, businessOnly), nil, "business passes with later steps empty")
expect(SignUpRules.problem(.terms, empty), nil, "terms has no fields")
for step in SignUpStep.allCases { expect(SignUpRules.problem(step, ok), nil, "\(step) passes when filled") }

// before creating, the first failing step is the one to go back to
expect(SignUpRules.firstProblem(ok)?.step, nil, "no problem")
var blankLast = ok; blankLast.lastName = " "
expect(SignUpRules.firstProblem(blankLast)?.step, .aboutYou, "jump back to About you")

// handle suggested from the company name
expect(SignUpRules.suggestHandle("Loom & Co. Studio"), "loom-co-studio", "handle slug")
expect(SignUpRules.suggestHandle("  "), "", "blank name")
expect(SignUpRules.suggestHandle("--A1  b--"), "a1-b", "trimmed dashes")

// the terms version the backend and web portal use
expect(SellerTerms.version, "2026-12-11", "terms version")

if failures > 0 {
  print("\(failures) check(s) failed")
  exit(1)
}
print("All sign-up rule checks passed")
