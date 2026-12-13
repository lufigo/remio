import SwiftUI

@main
struct RemioApp: App {
    #if os(iOS)
    @UIApplicationDelegateAdaptor private var delegate: AppDelegate
    #else
    @NSApplicationDelegateAdaptor private var delegate: AppDelegate
    #endif
    @Environment(\.scenePhase) private var scenePhase
    private var model: AppModel { delegate.model }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .task { await model.start() }
                .onChange(of: scenePhase) { _, phase in
                    if phase == .active { model.setActive(true) } else if phase == .background {
                        model.setActive(false)
                        delegate.scheduleRefresh()
                    }
                }
        }
        .commands { RemioCommands() }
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
            #if os(iOS)
            if AppModel.notesEnabled && model.module == .notes, let notes = model.notes {
                NotesView(store: notes)
            } else {
                MainView(me: me)
            }
            #else
            MainView(me: me)
            #endif
        }
    }
}
