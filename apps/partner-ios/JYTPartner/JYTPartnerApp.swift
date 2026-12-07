import SwiftUI

@main
struct JYTPartnerApp: App {
  @UIApplicationDelegateAdaptor(PushAppDelegate.self) private var pushDelegate
  @StateObject private var auth = AuthStore()

  init() {
    #if DEBUG && DEMO_SCREENSHOTS
    // Runs before AuthStore's restore task can read the keychain.
    DemoBackend.prepare()
    #endif
  }

  var body: some Scene {
    WindowGroup {
      RootView()
        .environmentObject(auth)
        .environmentObject(PushManager.shared)
    }
  }
}
