import RemioCore
import SwiftUI

/// User-facing text for a sign-in failure (codes from `/auth/*`, D-075). Unknown e-mail and wrong password look the same.
func loginMessage(_ error: Error) -> LocalizedStringResource {
    switch error {
    case let e as APIError:
        switch e.code {
        case "invalid_credentials": return "Wrong email or password."
        case "blocked": return "This account is blocked."
        case "email_unverified": return "Confirm your email with the link we sent you first."
        case "email_taken": return "An account with this email already exists."
        case "registration_closed": return "Registration is turned off on this server."
        case "local_disabled": return "Signing in with email and password is turned off on this server."
        case "validation": return "Check the details. The password needs at least 10 characters."
        case "rate": return "Too many attempts, try again in a minute."
        case "denied": return "The sign-in provider refused the sign-in. Ask the administrator to allow your account."
        default:
            if case .network = e { return "The server does not answer. Check the address and your internet connection." }
            return "Signing in failed. Try again."
        }
    case let p as ServerAddress.Problem:
        switch p {
        case .empty: return "Enter the address of your remio server."
        case .notHTTPS: return "The address must start with https://. remio does not accept unencrypted connections."
        case .invalid: return "This is not a valid server address."
        }
    default:
        return "The server does not answer. Check the address and your internet connection."
    }
}

struct Brand: View {
    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: "checkmark")
                .font(.title3.weight(.bold))
                .foregroundStyle(.white)
                .frame(width: 40, height: 40)
                .background(Color.accentColor, in: .rect(cornerRadius: 12))
                .accessibilityHidden(true)
            Text(verbatim: "remio").font(.title2.weight(.semibold))
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

/// A labelled input in the style of the design (white field, rounded, 50 pt).
struct FieldBox<Content: View>: View {
    let label: LocalizedStringKey
    var trailing: AnyView? = nil
    var invalid = false
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(label).font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
                Spacer()
                trailing
            }
            content
                .padding(.horizontal, 14)
                .frame(minHeight: 50)
                .background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(invalid ? Color.red : Color(.separator), lineWidth: invalid ? 1.5 : 0.5))
        }
    }
}

struct PasswordInput: View {
    @Binding var text: String
    var newPassword = false
    var submit: () -> Void = {}
    @State private var shown = false

    var body: some View {
        HStack {
            Group {
                if shown { TextField("Password", text: $text) } else { SecureField("Password", text: $text) }
            }
            .textContentType(newPassword ? .newPassword : .password)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .submitLabel(.go)
            .onSubmit(submit)
            Button {
                shown.toggle()
            } label: {
                Image(systemName: shown ? "eye.slash" : "eye").foregroundStyle(.secondary)
                    .frame(minWidth: 44, minHeight: 44, alignment: .trailing)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(shown ? Text("Hide password") : Text("Show password"))
        }
    }
}

struct MessageBox: View {
    enum Kind { case error, notice }
    let text: LocalizedStringResource
    var kind: Kind = .error

    var body: some View {
        Label {
            Text(text).frame(maxWidth: .infinity, alignment: .leading)
        } icon: {
            Image(systemName: kind == .error ? "exclamationmark.circle" : "checkmark.circle")
        }
        .font(.subheadline)
        .foregroundStyle(kind == .error ? Color(red: 0.48, green: 0.08, blue: 0.08) : Color(red: 0.06, green: 0.35, blue: 0.15))
        .padding(12)
        .background(kind == .error ? Color.red.opacity(0.14) : Color.green.opacity(0.14), in: .rect(cornerRadius: 12))
        .accessibilityElement(children: .combine)
        .onAppear { AccessibilityNotification.Announcement(String(localized: text)).post() }
    }
}

/// Center a column at a readable width on iPad, full width on iPhone.
struct ReadableColumn: ViewModifier {
    func body(content: Content) -> some View {
        content.frame(maxWidth: 440).frame(maxWidth: .infinity)
    }
}

extension View {
    func readableColumn() -> some View { modifier(ReadableColumn()) }
}
