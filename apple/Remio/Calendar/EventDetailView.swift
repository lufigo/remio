import RemioCore
import SwiftUI

/// An event (IphoneKalDetail, IpadKalDetail): when, where, how to join, alarms, calendar and notes. Edit and Delete only
/// for calendars the user writes to, and never for busy time (D-091).
struct EventDetailView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let ref: OccRef
    var onClose: (() -> Void)?
    @State private var editing = false
    @State private var asking = false

    private var occ: Occ? { findOcc(model.cal.events, cals: model.cal.calMap, id: ref.id, rid: ref.rid) }

    var body: some View {
        Group {
            if let o = occ { content(o) } else {
                ContentUnavailableView("Event Not Found", systemImage: "calendar.badge.exclamationmark",
                                       description: Text("It was deleted or moved."))
            }
        }
        .navigationTitle(occ?.displayTitle ?? "")
        .titleMode(.inline)
        .toolbar {
            if let o = occ, model.cal.canEdit(o.cal.id), !o.ev.busy {
                ToolbarItem(placement: .trailingBar) {
                    Button("Edit") { editing = true }.keyboardShortcut("e", modifiers: .command)
                }
            }
        }
        .sheet(isPresented: $editing) {
            if let o = occ { EventEditView(mode: .edit(o)).macSheet(width: 480, height: 640) }
        }
    }

    private func content(_ o: Occ) -> some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 6) {
                    Text(o.displayTitle).font(.title2.weight(.bold)).textSelection(.enabled)
                    if let place = o.ev.location, !place.isEmpty, !o.ev.busy { Text(place).foregroundStyle(.secondary) }
                    Text(CalFormat.when(o)).font(.subheadline)
                    if let tz = o.startTz, tz != TimeZone.current.identifier, !o.allDay {
                        Text("Time zone: \(tz)").font(.footnote).foregroundStyle(.secondary)
                    }
                    if let r = CalFormat.repeatLabel(o.master) {
                        Label(r, systemImage: "repeat").font(.footnote).foregroundStyle(.secondary)
                    }
                    if o.ev.status == "tentative" { Label("Tentative", systemImage: "questionmark.circle").font(.footnote).foregroundStyle(.secondary) }
                    if o.ev.status == "cancelled" { Label("Cancelled", systemImage: "xmark.circle").font(.footnote).foregroundStyle(.secondary) }
                }
                .padding(.vertical, 4)
            }
            if !o.ev.busy { links(o) }
            Section {
                LabeledContent {
                    HStack(spacing: 6) { CalDot(color: o.cal.tint); Text(o.cal.name) }
                } label: { Text("Calendar") }
                let alarms = model.cal.alarmsOf(o.master.id)
                if !alarms.isEmpty {
                    LabeledContent {
                        VStack(alignment: .trailing) {
                            ForEach(alarms) { a in Text(a.offsetMin.map { CalFormat.alarm($0, allDay: o.allDay) } ?? a.at ?? "") }
                        }
                    } label: { Text("Alerts") }
                }
                if let t = o.ev.travelMin, t > 0 {
                    LabeledContent { Text(CalFormat.duration(t)) } label: { Text("Travel Time") }
                }
                if o.ev.transparency == "free" { LabeledContent { Text("Free") } label: { Text("Show As") } }
                if o.ev.isPrivate { Label("Private", systemImage: "lock").foregroundStyle(.secondary) }
            }
            if !o.ev.notes.isEmpty, !o.ev.busy {
                Section("Notes") { Text(o.ev.notes).textSelection(.enabled) }
            }
            if !o.ev.busy { EventTasksSection(occ: o) }
            if model.cal.canEdit(o.cal.id), !o.ev.busy {
                Section {
                    Button(role: .destructive) {
                        if o.recurring { asking = true } else { delete(o, nil) }
                    } label: { Text("Delete Event").frame(maxWidth: .infinity) }
                }
            }
        }
        .groupedList()
        .confirmationDialog("This is a repeating event.", isPresented: $asking, titleVisibility: .visible) {
            // D-103: the narrowest first
            Button("Delete This Event Only", role: .destructive) { delete(o, .this) }
            Button("Delete All Future Events", role: .destructive) { delete(o, .following) }
            Button("Delete All Events", role: .destructive) { delete(o, .all) }
            Button("Cancel", role: .cancel) {}
        }
    }

    @ViewBuilder private func links(_ o: Occ) -> some View {
        let join = safeWebURL(o.ev.conferenceUrl), web = safeWebURL(o.ev.url)
        let place = o.ev.location.flatMap { $0.isEmpty ? nil : mapsURL($0) }
        if join != nil || web != nil || place != nil {
            Section {
                if let join {
                    Link(destination: join) { Label("Join Video Call", systemImage: "video") }
                }
                if let place {
                    Link(destination: place) { Label("Directions in Maps", systemImage: "map") }
                }
                if let web {
                    Link(destination: web) { Label(web.host() ?? web.absoluteString, systemImage: "link") }
                }
            }
        }
    }

    private func delete(_ o: Occ, _ scope: SeriesScope?) {
        model.deleteOcc(o, scope: scope ?? .this)
        if let onClose { onClose() } else { dismiss() }
    }
}
