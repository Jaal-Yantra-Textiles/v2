import SwiftUI
import UIKit

// The pieces every signed-out screen shares (sign in, sign up, check your
// email), drawn after the Android app's login: a narrow centred column on a
// subtle background — the app mark on its own tile, a heading, one subtle
// line, then plain boxed fields and a dark full-width button.

/// The app's name as the home screen shows it.
enum AppName {
  static var display: String {
    Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String ?? "JYT Partner"
  }
}

/// The app mark on its own rounded tile with a light shadow (Android's AvatarBox).
struct AppMarkTile: View {
  var body: some View {
    Group {
      if let icon = UIImage(named: "AppIcon") ?? UIImage(named: "AppIcon60x60") {
        Image(uiImage: icon).resizable().scaledToFill()
      } else {
        Image(systemName: "tshirt")
          .font(.system(size: 26))
          .foregroundStyle(.white)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .background(Color.black)
      }
    }
    .frame(width: 56, height: 56)
    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    .shadow(color: .black.opacity(0.12), radius: 2, y: 1)
    .accessibilityHidden(true)
  }
}

/// Tile, heading and one subtle line, centred.
struct AuthHeader: View {
  let title: String
  let subtitle: String

  var body: some View {
    VStack(spacing: 0) {
      AppMarkTile()
      Text(title)
        .font(.title2.weight(.medium))
        .multilineTextAlignment(.center)
        .padding(.top, 16)
      Text(subtitle)
        .font(.subheadline)
        .foregroundStyle(.secondary)
        .multilineTextAlignment(.center)
        .padding(.top, 4)
    }
    .frame(maxWidth: .infinity)
  }
}

/// A boxed field: placeholder inside, thin border, rounded corners.
struct AuthFieldStyle: ViewModifier {
  func body(content: Content) -> some View {
    content
      .padding(.horizontal, 12)
      .frame(minHeight: 44)
      .background(JYTColor.card, in: RoundedRectangle(cornerRadius: 8))
      .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color(.separator), lineWidth: 1))
  }
}

extension View {
  func authField() -> some View { modifier(AuthFieldStyle()) }

  /// The full-width primary button, in the brand indigo (#3041 slice 4).
  func authPrimary() -> some View {
    buttonStyle(.borderedProminent)
      .buttonBorderShape(.roundedRectangle(radius: 8))
      .tint(JYTColor.brand)
      .controlSize(.large)
  }

  /// The white bordered secondary button.
  func authSecondary() -> some View {
    buttonStyle(.bordered)
      .buttonBorderShape(.roundedRectangle(radius: 8))
      .tint(Color(.label))
      .controlSize(.large)
  }
}

/// The narrow scrolling column every signed-out screen sits in.
struct AuthColumn<Content: View>: View {
  @ViewBuilder let content: Content

  var body: some View {
    GeometryReader { geo in
      ScrollView {
        VStack(spacing: 12) { content }
          .frame(maxWidth: 360)
          .padding(.horizontal, 24)
          .padding(.vertical, 24)
          .frame(maxWidth: .infinity, minHeight: geo.size.height)
      }
      .scrollDismissesKeyboard(.interactively)
    }
    .background(JYTColor.page.ignoresSafeArea())
  }
}

/// "Already have an account? Log in" — a line with a link-coloured action.
struct AuthFooter: View {
  let lead: String
  let action: String
  let onTap: () -> Void

  var body: some View {
    HStack(spacing: 4) {
      Text(lead).foregroundStyle(.secondary)
      Button(action, action: onTap).fontWeight(.medium)
    }
    .font(.subheadline)
    .frame(maxWidth: .infinity)
    .padding(.top, 4)
  }
}
