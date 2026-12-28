import SwiftUI

struct ProfileView: View {
  @EnvironmentObject private var auth: AuthStore

  var body: some View {
    NavigationStack {
      JYTList {
        if let me = auth.partnerMe {
          Section {
            HStack(spacing: 14) {
              ZStack {
                Circle().fill(Color.accentColor.opacity(0.15))
                Text(String(me.displayName.prefix(1)).uppercased())
                  .font(.title2.weight(.bold))
                  .foregroundStyle(Color.accentColor)
              }
              .frame(width: 52, height: 52)
              VStack(alignment: .leading, spacing: 2) {
                Text(me.displayName).font(.body.weight(.semibold))
                if let email = me.admin?.email {
                  Text(email).font(.footnote).foregroundStyle(.secondary)
                }
                if let role = me.admin?.role {
                  Text("Role: \(role)").font(.footnote).foregroundStyle(.secondary)
                }
              }
            }
            .padding(.vertical, 4)
          }
        }

        // Money, then deliveries — the same two sections the Android
        // Settings screen shows above Account.
        Section {
          NavigationLink {
            PaymentsView()
          } label: {
            Label("Payments", systemImage: "banknote")
          }
          NavigationLink {
            PlanBillingView()
          } label: {
            Label("Plan & billing", systemImage: "creditcard")
          }
        } header: {
          Text("Money")
        } footer: {
          Text("Request payment for completed work, see what's been paid, and your plan and monthly bills.")
        }

        // Goods delivered TO your warehouse (#2286).
        Section {
          NavigationLink {
            IncomingDeliveriesView()
          } label: {
            Label("Incoming deliveries", systemImage: "tray.and.arrow.down")
          }
        } header: {
          Text("Deliveries")
        } footer: {
          Text("Goods sent to your warehouse — confirm what arrived.")
        }

        // Sign-in safety for the person signed in (the web's Settings → Security).
        Section {
          NavigationLink {
            TwoStepSetupView()
          } label: {
            Label("Two-step sign-in", systemImage: "lock.shield")
          }
        } header: {
          Text("Security")
        } footer: {
          Text("Ask for a code from your authenticator app when you sign in.")
        }

        Section {
          Button(role: .destructive) {
            // Sign-out also unregisters the device so a signed-out phone
            // stops receiving this partner's pushes.
            PushManager.shared.unregisterCurrentDevice()
            auth.logout()
          } label: {
            Label("Sign out", systemImage: "rectangle.portrait.and.arrow.right")
          }
        }

        Section {
          Text("More partner surfaces land here as they come over from the web app.")
            .font(.footnote)
            .foregroundStyle(.tertiary)
        }
      }
      .navigationTitle("Profile")
    }
  }
}
