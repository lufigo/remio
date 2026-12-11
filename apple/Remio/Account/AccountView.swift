import RemioCore
import SwiftUI

/// Signed in. Until the task screens arrive (stage 1, step 4) this is the account screen (artifact IphoneUcet, IpadUcet).
struct AccountView: View {
    @Environment(AppModel.self) private var model
    let me: Me
    @State private var signingOut = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    VStack(spacing: 6) {
                        Text(verbatim: String(me.displayName.prefix(1)).uppercased())
                            .font(.largeTitle.weight(.semibold)).foregroundStyle(.white)
                            .frame(width: 72, height: 72).background(Color.accentColor, in: .circle)
                            .accessibilityHidden(true)
                        Text(verbatim: me.displayName).font(.title2.weight(.semibold))
                        if let email = me.email { Text(verbatim: email).foregroundStyle(.secondary) }
                    }
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
                }
                Section("Account") {
                    LabeledContent("Sign-in", value: me.oidc && !me.hasPassword ? String(localized: "Sign-in provider") : String(localized: "Email and password"))
                    if let url = model.serverURL { LabeledContent("Server") { Text(verbatim: ServerAddress.display(url)) } }
                    if me.role == "admin" { LabeledContent("Role", value: String(localized: "Administrator")) }
                }
                Section {
                    Button("Sign out") {
                        signingOut = true
                        Task { await model.signOut() }
                    }
                    .disabled(signingOut)
                } footer: {
                    Text("Lists and tasks arrive in the next step of stage 1.")
                }
            }
            .navigationTitle("Account")
        }
    }
}
