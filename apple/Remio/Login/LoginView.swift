import AuthenticationServices
import RemioCore
import SwiftUI

/// Sign-in (artifact boards IphoneServer, IphonePrihlaseni, IpadPrihlaseni, IphonePrihlaseniChyba): the server address
/// first, then e-mail and password, OIDC as a button, registration when the server offers it (D-074, D-075).
struct LoginView: View {
    @Environment(AppModel.self) private var model
    @State private var server: ServerProbe?
    @State private var restoring = false

    var body: some View {
        NavigationStack {
            Group {
                if let server {
                    SignInView(server: server, onChangeServer: { self.server = nil })
                } else if restoring {
                    ProgressView()
                } else {
                    ServerStepView(initial: model.serverURL.map(ServerAddress.display) ?? "") { server = $0 }
                }
            }
            .background(Color(.systemGroupedBackground))
        }
        .task {
            // an expired session already knows its server: show the sign-in form right away
            guard server == nil, let url = model.serverURL else { return }
            restoring = true
            server = try? await model.probe(url.absoluteString)
            restoring = false
        }
    }
}

struct ServerStepView: View {
    @Environment(AppModel.self) private var model
    @State private var address: String
    let onFound: (ServerProbe) -> Void
    @State private var busy = false
    @State private var error: LocalizedStringResource?
    @FocusState private var focused: Bool

    init(initial: String, onFound: @escaping (ServerProbe) -> Void) {
        _address = State(initialValue: initial)
        self.onFound = onFound
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Brand().padding(.top, 24)
                VStack(alignment: .leading, spacing: 8) {
                    Text("Connect to your server").font(.largeTitle.weight(.bold)).accessibilityAddTraits(.isHeader)
                    Text("remio keeps your data on your own remio server. Its administrator gives you the address.")
                        .foregroundStyle(.secondary)
                }
                FieldBox(label: "Server address", invalid: error != nil) {
                    TextField(text: $address, prompt: Text(verbatim: "remio.example.com")) { Text("Server address") }
                        .keyboardType(.URL)
                        .textContentType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .submitLabel(.continue)
                        .focused($focused)
                        .onSubmit(check)
                        .onChange(of: address) { error = nil }
                }
                if let error { MessageBox(text: error) }
                Text("Encrypted connection only (HTTPS). The app remembers the address.")
                    .font(.footnote).foregroundStyle(.secondary)
                Button(action: check) {
                    HStack { if busy { ProgressView().tint(.white) }; Text("Continue") }.frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent).buttonBorderShape(.capsule).controlSize(.large)
                .disabled(busy || address.trimmingCharacters(in: .whitespaces).isEmpty)
                Link(destination: URL(string: "https://github.com/lufigo/remio#readme")!) {
                    Text("No server? How to install one").frame(maxWidth: .infinity)
                }
                .font(.subheadline)
            }
            .padding(20)
            .readableColumn()
        }
        .scrollDismissesKeyboard(.interactively)
        .onAppear { if address.isEmpty { focused = true } }
    }

    private func check() {
        guard !busy else { return }
        busy = true
        error = nil
        Task {
            defer { busy = false }
            do { onFound(try await model.probe(address)) } catch { self.error = loginMessage(error) }
        }
    }
}

struct SignInView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.webAuthenticationSession) private var webAuth
    let server: ServerProbe
    let onChangeServer: () -> Void

    @State private var email = ""
    @State private var password = ""
    @State private var busy = false
    @State private var error: LocalizedStringResource?
    @State private var notice: LocalizedStringResource?
    @State private var unverified = false
    @State private var forgot = false
    @State private var registering = false
    @FocusState private var focus: Field?
    private enum Field { case email, password }

    private var cfg: AuthConfig { server.config }
    private var canSubmit: Bool { !busy && !email.trimmingCharacters(in: .whitespaces).isEmpty && !password.isEmpty }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 8) {
                    Text(model.expired ? "Sign in again" : "Sign in").font(.largeTitle.weight(.bold)).accessibilityAddTraits(.isHeader)
                    if model.expired {
                        Text("Your session has ended. Changes saved on this device are sent after you sign in.").foregroundStyle(.secondary)
                    }
                }
                serverRow
                if cfg.local { form }
                if let notice { MessageBox(text: notice, kind: .notice) }
                if let error { MessageBox(text: error) }
                if unverified && cfg.mail {
                    Button("Send the confirmation link again") { resend() }.font(.subheadline)
                }
                buttons
                if cfg.local && cfg.registration {
                    HStack(spacing: 4) {
                        Text("No account?").foregroundStyle(.secondary)
                        Button("Create account") { registering = true }.fontWeight(.semibold)
                    }
                    .font(.subheadline)
                    .frame(maxWidth: .infinity)
                    .padding(.top, 8)
                }
                if !cfg.local && cfg.provider == nil {
                    MessageBox(text: "This server offers no way to sign in from the app. Contact its administrator.")
                }
            }
            .padding(20)
            .readableColumn()
        }
        .scrollDismissesKeyboard(.interactively)
        .onChange(of: email) { error = nil; unverified = false }
        .onChange(of: password) { error = nil }
        .alert(Text("Forgot password"), isPresented: $forgot) { forgotButtons } message: { forgotText }
        .sheet(isPresented: $registering) {
            RegisterView(server: server) { waiting in
                registering = false
                if waiting { notice = "We sent you a confirmation link. Open it, then sign in." }
            }
        }
    }

    private var serverRow: some View {
        HStack(spacing: 10) {
            Image(systemName: "checkmark.circle.fill").foregroundStyle(.green).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: server.host).font(.subheadline.weight(.semibold)).lineLimit(1).truncationMode(.middle)
                if let v = server.version { Text("Server found · version \(v)").font(.caption).foregroundStyle(.secondary) }
                else { Text("Server found").font(.caption).foregroundStyle(.secondary) }
            }
            Spacer()
            Button("Change", action: onChangeServer).font(.subheadline.weight(.semibold))
                .accessibilityLabel(Text("Change server"))
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
        .background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 12))
    }

    @ViewBuilder private var form: some View {
        FieldBox(label: "Email", invalid: error != nil) {
            TextField("Email", text: $email)
                .keyboardType(.emailAddress)
                .textContentType(.username)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.next)
                .focused($focus, equals: .email)
                .onSubmit { focus = .password }
        }
        FieldBox(label: "Password", trailing: AnyView(Button("Forgot password?") { forgot = true }.font(.subheadline)), invalid: error != nil) {
            PasswordInput(text: $password, submit: submit).focused($focus, equals: .password)
        }
    }

    @ViewBuilder private var buttons: some View {
        VStack(spacing: 12) {
            if cfg.local {
                Button(action: submit) {
                    HStack { if busy { ProgressView().tint(.white) }; Text("Sign in") }.frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent).buttonBorderShape(.capsule).controlSize(.large)
                .disabled(!canSubmit)
                .keyboardShortcut(.defaultAction)
            }
            if let oidc = cfg.provider {
                if cfg.local {
                    HStack { line; Text("or").font(.subheadline).foregroundStyle(.secondary); line }.accessibilityHidden(true)
                    Button { startOIDC(oidc) } label: { oidcLabel(oidc) }
                        .buttonStyle(.bordered).buttonBorderShape(.capsule).controlSize(.large).disabled(busy)
                } else {
                    Button { startOIDC(oidc) } label: { oidcLabel(oidc) }
                        .buttonStyle(.borderedProminent).buttonBorderShape(.capsule).controlSize(.large).disabled(busy)
                }
            }
        }
        .padding(.top, 4)
    }

    private var line: some View { Rectangle().fill(Color(.separator)).frame(height: 0.5) }

    private func oidcLabel(_ oidc: OIDCConfig) -> some View {
        Label { Text("Sign in with \(oidc.name)") } icon: { Image(systemName: "key") }.frame(maxWidth: .infinity)
    }

    @ViewBuilder private var forgotButtons: some View {
        if cfg.mail && !email.trimmingCharacters(in: .whitespaces).isEmpty {
            Button("Cancel", role: .cancel) {}
            Button("Send link") { sendReset() }
        } else {
            Button("OK", role: .cancel) {}
        }
    }

    private var forgotText: Text {
        let e = email.trimmingCharacters(in: .whitespaces)
        if !cfg.mail { return Text("This server sends no emails. Ask its administrator for a link to set a new password.") }
        if e.isEmpty { return Text("Fill in the email of your account first.") }
        return Text("We'll send a link to set a new password to \(e) if it has an account. The link is valid for 24 hours.")
    }

    private func submit() {
        guard canSubmit else { return }
        run {
            do {
                try await model.signIn(server, email: email, password: password)
            } catch {
                unverified = error.code == "email_unverified"
                throw error
            }
        }
    }

    private func sendReset() {
        run {
            let mailed = try await model.forgotPassword(server, email: email)
            notice = mailed ? "If the address has an account, a link to set a new password is on its way. It is valid for 24 hours."
                : "This server sends no emails. Ask its administrator for a link to set a new password."
        }
    }

    private func resend() {
        run {
            try await model.resendVerification(server, email: email)
            notice = "The confirmation link is on its way."
            unverified = false
        }
    }

    private func startOIDC(_ oidc: OIDCConfig) {
        run {
            let request: OIDCRequest
            do { request = try await OIDCRequest.make(oidc) } catch { throw APIError.network(String(describing: error)) }
            let callback: URL
            do {
                callback = try await webAuth.authenticate(using: request.url, callbackURLScheme: OIDCRequest.callbackScheme, preferredBrowserSession: .ephemeral)
            } catch let e as ASWebAuthenticationSessionError where e.code == .canceledLogin {
                return // the user closed the sheet
            } catch {
                throw APIError.server(status: 400, code: "denied")
            }
            try await model.signInOIDC(server, request: request, callback: callback)
        }
    }

    private func run(_ work: @escaping () async throws -> Void) {
        guard !busy else { return }
        busy = true
        error = nil
        notice = nil
        Task {
            defer { busy = false }
            do { try await work() } catch { self.error = loginMessage(error) }
        }
    }
}

extension Error {
    var code: String? { (self as? APIError)?.code }
}
