import Foundation
import RemioCore

/// A change of a series waiting for the scope question (D-103).
struct SeriesAsk: Identifiable {
    let id = UUID()
    let occ: Occ
    let delete: Bool
    let patch: Patch
    var then: @MainActor ([Edit], SeriesScope) -> Void = { _, _ in }
}

/// The calendar's writes (D-089 to D-103), as `CalendarViewModel` on Android and the web's calendar store: every change
/// is an edit of synced records, committed locally first.
extension AppModel {
    // MARK: calendars

    @discardableResult
    func createCalendar(name: String, color: String) -> String? {
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !n.isEmpty else { return nil }
        let last = cal.calendars.last { $0.role == .owner }?.position
        let id = Uuid7.generate()
        let pos = (try? FractionalIndex.between(last?.isEmpty == false ? last : nil, nil)) ?? "a0"
        commit([Edit(entity: Entities.calendar, id: id, listId: id, fields: ["name": .string(n), "color": .string(color), "position": .string(pos)])])
        return id
    }

    func updateCalendar(_ c: CalendarT, name: String, color: String) {
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !n.isEmpty, n != c.name || color != c.color else { return }
        commit([Edit(entity: Entities.calendar, id: c.id, listId: c.id, fields: ["name": .string(n), "color": .string(color)])])
    }

    /// Personal settings live on the member's own row (D-091, D-092).
    func setHidden(_ c: CalendarT, _ hidden: Bool) {
        guard let m = c.memberId else { return }
        commit([Edit(entity: Entities.calendarMember, id: m, listId: c.id, fields: ["hidden": .bool(hidden)])])
    }

    func deleteCalendar(_ c: CalendarT) {
        commit([Edit(entity: Entities.calendar, id: c.id, listId: c.id, delete: true)])
        offerUndo(String(localized: "Calendar deleted"), edits: [Edit(entity: Entities.calendar, id: c.id, listId: c.id, restore: true)])
    }

    var nextCalendarColor: String { calColors[cal.calendars.count % calColors.count] }

    // MARK: events

    /// A new event with the alarms given (by default the member's defaults for its calendar, D-092); returns its id.
    @discardableResult
    func createEvent(calendarId: String, fields: Patch, alarms: [Int]? = nil) -> String {
        let id = Uuid7.generate()
        let allDay = fields["start"]?.string.map(isAllDay) == true
        let c = cal.calMap[calendarId]
        let offsets = alarms ?? c.map { allDay ? $0.defaultAlarms.allDay : $0.defaultAlarms.timed } ?? []
        commit([Edit(entity: Entities.event, id: id, listId: calendarId, fields: fields)] + offsets.map {
            Edit(entity: Entities.eventAlarm, id: Uuid7.generate(), listId: calendarId,
                 fields: ["event_id": .string(id), "offset_min": .number(Double($0)), "urgent": .bool(false)])
        })
        return id
    }

    /// Edits an occurrence; a series asks first which occurrences the change is for. `then` gets the edits and the scope,
    /// so a screen can follow a split series or a moved recurrence.
    func editOcc(_ o: Occ, _ patch: Patch, scope: SeriesScope? = nil, then: @escaping @MainActor ([Edit], SeriesScope) -> Void = { _, _ in }) {
        guard !patch.isEmpty else { return }
        if o.recurring && scope == nil { seriesAsk = SeriesAsk(occ: o, delete: false, patch: patch, then: then); return }
        let s = scope ?? .this
        let edits = editOccurrence(cal.events, o, scope: s, patch: patch)
        commit(edits)
        then(edits, s)
    }

    /// Deletes to the trash (D-042) with Undo; a series asks for the scope first.
    func deleteOcc(_ o: Occ, scope: SeriesScope? = nil) {
        if o.recurring && scope == nil { seriesAsk = SeriesAsk(occ: o, delete: true, patch: [:]); return }
        let recs = cal.events
        let edits = deleteOccurrence(recs, o, scope: scope ?? .this)
        commit(edits)
        var undo: [Edit] = []
        for e in edits {
            guard let old = recs.first(where: { $0.id == e.id }) else { continue }
            undo.append(e.delete ? Edit(entity: Entities.event, id: e.id, listId: e.listId, restore: true)
                : Edit(entity: Entities.event, id: e.id, listId: e.listId, fields: Dictionary(uniqueKeysWithValues: e.fields.keys.map { ($0, old.fields[$0]?.v ?? .null) })))
        }
        offerUndo(String(localized: "Event deleted"), edits: undo)
    }

    /// The answer of the series question; nil cancels.
    func answerSeries(_ scope: SeriesScope?) {
        guard let a = seriesAsk else { return }
        seriesAsk = nil
        guard let scope else { return }
        if a.delete { deleteOcc(a.occ, scope: scope) } else { editOcc(a.occ, a.patch, scope: scope, then: a.then) }
    }

    /// Sets the alarms of an event to the offsets given: removes what is gone, adds what is new.
    func setAlarms(eventId: String, calendarId: String, offsets: [Int]) {
        let now = cal.alarmsOf(eventId)
        var edits: [Edit] = now.filter { a in a.offsetMin.map { !offsets.contains($0) } ?? true }
            .map { Edit(entity: Entities.eventAlarm, id: $0.id, listId: calendarId, delete: true) }
        let have = Set(now.compactMap(\.offsetMin))
        for o in offsets where !have.contains(o) {
            edits.append(Edit(entity: Entities.eventAlarm, id: Uuid7.generate(), listId: calendarId,
                              fields: ["event_id": .string(eventId), "offset_min": .number(Double(o)), "urgent": .bool(false)]))
        }
        commit(edits)
    }

    /// Moves the event to another calendar (copy and trash, records keep their calendar); returns the new master id.
    /// `pending` are edits just made and not yet in `cal`, so the copy carries them.
    @discardableResult
    func moveEvent(_ o: Occ, to calendarId: String, pending: [Edit] = []) -> String? {
        let alarms = cal.alarms.map { a in
            Rec(entity: Entities.eventAlarm, id: a.id, listId: a.calendarId, fields: [
                "event_id": Field(v: .string(a.eventId), hlc: ""), "offset_min": Field(v: a.offsetMin.map { .number(Double($0)) } ?? .null, hlc: ""),
                "at": Field(v: a.at.map(JSONValue.string) ?? .null, hlc: ""), "urgent": Field(v: .bool(a.urgent), hlc: ""),
            ])
        }
        var byId: [String: Rec] = [:]
        var order: [String] = []
        for r in cal.events + alarms { if byId[r.id] == nil { order.append(r.id) }; byId[r.id] = r }
        for e in pending {
            var r = byId[e.id] ?? Rec(entity: e.entity, id: e.id, listId: e.listId)
            if byId[e.id] == nil { order.append(e.id) }
            if e.delete { r.deleted = "x" } else { for (k, v) in e.fields { r.fields[k] = Field(v: v, hlc: "") } }
            byId[e.id] = r
        }
        guard let (edits, nid) = RemioCore.moveEvent(order.compactMap { byId[$0] }, masterId: o.master.id, calendarId: calendarId) else { return nil }
        commit(edits)
        return nid
    }

    // MARK: tasks as a layer (D-094)

    func toggleTaskLayer(_ listId: String) {
        if calTasksOff.contains(listId) { calTasksOff.remove(listId) } else { calTasksOff.insert(listId) }
    }

    /// Dated tasks of the lists turned on, between two dates (`to` exclusive).
    func taskLayer(from: String, to: String) -> [TaskOcc] {
        taskItems(library.allTasks, lists: library.lists, off: calTasksOff, from: from, to: to)
    }

    /// A task dropped in the calendar: its date, and in the time grid its time (floating, D-009).
    func moveTask(_ t: TaskItem, date: String, time: String?, keepTime: Bool) {
        if let f = taskMoveFields(t, date: date, time: time, keepTime: keepTime) { update(t, f) }
    }

    // MARK: converting between a task and an event (D-095)

    /// A task becomes an event too: the task stays, the event is linked to it and gets the calendar's default alarms.
    /// Returns the event's id, nil without a calendar the user may write to.
    func convertTaskToEvent(_ t: TaskItem) -> String? {
        guard let c = cal.defaultCalendar, cal.canEdit(c.id) else { return nil }
        let id = createEvent(calendarId: c.id, fields: eventFromTask(t, today: library.today))
        let lid = Uuid7.generate()
        commit([Edit(entity: Entities.link, id: lid, listId: lid, fields: convertedLink(from: (type: "task", id: t.id), to: (type: "event", id: id)))])
        return id
    }

    /// An occurrence becomes a task too, at the end of the list; the event stays and the two are linked. Offers Undo.
    func convertEventToTask(_ o: Occ, listId: String) {
        let tid = Uuid7.generate(), lid = Uuid7.generate()
        commit([
            Edits.newTask(id: tid, listId: listId, title: o.ev.title, position: library.nextTaskPosition(in: listId), fields: taskFromEvent(o)),
            Edit(entity: Entities.link, id: lid, listId: lid, fields: convertedLink(from: (type: "event", id: o.master.id), to: (type: "task", id: tid))),
        ])
        let name = library.list(listId)?.name ?? ""
        offerUndo(String(localized: "Task created in \(name)"), edits: [
            Edit(entity: Entities.link, id: lid, listId: lid, delete: true),
            Edit(entity: Entities.task, id: tid, listId: listId, delete: true),
        ])
    }

    // MARK: personal settings of a calendar (D-091, D-092)

    func setNotifyChanges(_ c: CalendarT, _ on: Bool) {
        guard let m = c.memberId else { return }
        commit([Edit(entity: Entities.calendarMember, id: m, listId: c.id, fields: ["notify_changes": .bool(on)])])
    }

    /// The member's default alarms: one choice each for timed and all-day events, or none.
    func setDefaultAlarms(_ c: CalendarT, timed: Int?, allDay: Int?) {
        guard let m = c.memberId else { return }
        let v: JSONValue = .object(["timed": .array(timed.map { [.number(Double($0))] } ?? []),
                                    "all_day": .array(allDay.map { [.number(Double($0))] } ?? [])])
        commit([Edit(entity: Entities.calendarMember, id: m, listId: c.id, fields: ["default_alarms": v])])
    }

    // MARK: sharing and the ICS link (D-091, D-093): over REST, like the web

    func calendarMembers(_ id: String) async throws(APIError) -> [CalMember] {
        guard let api else { throw .signedOut }
        return try await api.calendarMembers(id)
    }

    func addCalendarMember(_ person: Person, role: CalRole, to id: String) async throws(APIError) {
        guard let api else { throw .signedOut }
        try await api.addCalendarMember(person.id, role: role.rawValue, to: id)
        syncNow()
    }

    func setCalendarRole(_ userId: String, role: CalRole, in id: String) async throws(APIError) {
        guard let api else { throw .signedOut }
        try await api.setCalendarRole(userId, role: role.rawValue, in: id)
    }

    /// Removes a member, or leaves the calendar when it is the user.
    func removeCalendarMember(_ userId: String, from id: String) async throws(APIError) {
        guard let api else { throw .signedOut }
        try await api.removeCalendarMember(userId, from: id)
        syncNow()
    }

    func icsFeed(_ id: String) async throws(APIError) -> IcsFeed {
        guard let api else { throw .signedOut }
        return try await api.icsFeed(id)
    }

    func issueIcs(_ id: String, detail: String) async throws(APIError) -> IcsFeed {
        guard let api else { throw .signedOut }
        return try await api.issueIcs(id, detail: detail)
    }

    func setIcsDetail(_ id: String, detail: String) async throws(APIError) -> IcsFeed {
        guard let api else { throw .signedOut }
        return try await api.setIcsDetail(id, detail: detail)
    }

    func stopIcs(_ id: String) async throws(APIError) {
        guard let api else { throw .signedOut }
        try await api.stopIcs(id)
    }

    // MARK: import (D-093)

    func importPreview(_ calendarId: String, ics: String) async throws(APIError) -> ImportPreview {
        guard let api else { throw .signedOut }
        return try await api.importPreview(calendarId, ics: ics)
    }

    /// Imports, syncs, then offers Undo: what the import created goes to the trash.
    func importIcs(_ calendarId: String, ics: String) async throws(APIError) {
        guard let api else { throw .signedOut }
        let r = try await api.importIcs(calendarId, ics: ics)
        syncNow()
        let n = r.counts.new + r.counts.changed
        if let importId = r.importId {
            offerUndo(String(localized: "Imported \(n) events")) { [weak self] in
                Task {
                    try? await self?.api?.undoImport(calendarId, importId: importId)
                    self?.syncNow()
                }
            }
        }
    }
}
