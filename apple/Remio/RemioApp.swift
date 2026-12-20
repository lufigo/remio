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
        #if os(macOS)
        // Several windows (D-082): each has its own place; File › New Window ⌃⌘N, a list in a new window ⌥⌘O.
        WindowGroup(for: WindowPlace.self) { $place in
            window(RootView(initial: place.destination))
        } defaultValue: { WindowPlace() }
        .defaultSize(width: 1200, height: 780)
        .commands {
            RemioCommands()
            MacCommands(model: model)
            SidebarCommands()
        }
        // a note in a window of its own (MacOkna), one window per note
        WindowGroup(id: "note", for: String.self) { $noteId in
            window(NoteWindowRoot(noteId: noteId))
        }
        .defaultSize(width: 760, height: 720)
        Settings {
            MacSettingsView().environment(model)
        }
        MenuBarExtra(isInserted: menuBarIcon) {
            MenuBarContent().environment(model)
        } label: {
            MenuBarLabel().environment(model)
        }
        .menuBarExtraStyle(.window)
        #else
        WindowGroup {
            window(RootView())
        }
        .commands { RemioCommands() }
        #endif
    }

    #if os(macOS)
    /// "Menu bar only" needs the icon, whatever the switch said before (D-082).
    @AppStorage(MacPrefs.menuBarIcon) private var menuBarIconSetting = true
    @AppStorage(MacPrefs.closeBehavior) private var closeBehavior = CloseBehavior.dock
    private var menuBarIcon: Binding<Bool> {
        // Writes only a real change: SwiftUI sets the binding back on every update, and a write per update loops.
        Binding { menuBarIconSetting || closeBehavior == .menuBar } set: { if $0 != menuBarIconSetting { menuBarIconSetting = $0 } }
    }
    #endif

    private func window(_ root: some View) -> some View {
        root
            .environment(model)
            .task { await model.start() }
            .onChange(of: scenePhase) { _, phase in
                if phase == .active { model.setActive(true) } else if phase == .background {
                    model.setActive(false)
                    delegate.scheduleRefresh()
                }
            }
    }
}

struct RootView: View {
    @Environment(AppModel.self) private var model
    /// Where a new Mac window starts (a list opened in a new window).
    var initial: Destination?

    var body: some View {
        switch model.phase {
        case .launching:
            ProgressView().controlSize(.large)
        case .signedOut:
            LoginView()
        case .signedIn(let me):
            Group {
                if AppModel.notesEnabled && model.module == .notes, let notes = model.notes {
                    NotesView(store: notes)
                } else if AppModel.notesEnabled && model.module == .calendar {
                    CalendarView()
                } else {
                    #if os(iOS)
                    MainView(me: me)
                    #else
                    MainView(me: me, initial: initial)
                    #endif
                }
            }
            #if os(iOS)
            // Search Everywhere, ⌘K (MacHledaniVse on iPad): a form sheet over either module
            .focusedSceneValue(\.searchEverywhere, { model.searchShown = true })
            .sheet(isPresented: Bindable(model).searchShown) {
                SearchEverywhereView(session: SearchSession(), host: SearchHost(
                    close: { model.searchShown = false },
                    returnToWindow: { model.searchShown = false }))
                    .presentationSizing(.fitted)
            }
            #endif
        }
    }
}
