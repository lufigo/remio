import SwiftUI

@main
struct RemioApp: App {
    @State private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .task { await model.start() }
        }
    }
}

struct RootView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        switch model.phase {
        case .launching:
            ProgressView().controlSize(.large)
        case .signedOut:
            LoginView()
        case .signedIn(let me):
            AccountView(me: me)
        }
    }
}
