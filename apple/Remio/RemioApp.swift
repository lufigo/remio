import SwiftUI

@main
struct RemioApp: App {
    @State private var model = AppModel()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .task { await model.start() }
                .onChange(of: scenePhase) { _, phase in
                    if phase == .active { model.setActive(true) } else if phase == .background { model.setActive(false) }
                }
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
