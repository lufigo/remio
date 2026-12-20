import Foundation
import RemioCore

/// Invitations (D-091) and calendars from outside (D-093, D-104): attendee rows are synced records like the rest, the
/// sources go over REST like the web. Each REST call syncs after it, so the new calendar or state shows at once.
extension AppModel {
    // MARK: invitations

    /// My answer, or the calendar of mine the event shows in (nil: the default one).
    func respond(_ invite: Invite, response: CalResponse) {
        commit([Edit(entity: Entities.eventAttendee, id: invite.id, listId: invite.calendarId, fields: ["response": .string(response.rawValue)])])
    }

    func showInvite(_ invite: Invite, in calendarId: String?) {
        commit([Edit(entity: Entities.eventAttendee, id: invite.id, listId: invite.calendarId,
                      fields: ["display_calendar_id": calendarId.map(JSONValue.string) ?? .null])])
    }

    /// Invites a user to an event (its series), or invites again after a removal.
    func invite(_ userId: String, to o: Occ) {
        if let old = cal.attendeeRow(event: o.master.id, user: userId) {
            if old.isDeleted { commit([Edit(entity: Entities.eventAttendee, id: old.id, listId: old.listId, restore: true)]) }
            return
        }
        commit([Edit(entity: Entities.eventAttendee, id: Uuid7.generate(), listId: o.master.calendarId,
                     fields: ["event_id": .string(o.master.id), "user_id": .string(userId)])])
    }

    func uninvite(_ userId: String, from o: Occ) {
        guard let r = cal.attendeeRow(event: o.master.id, user: userId), !r.isDeleted else { return }
        commit([Edit(entity: Entities.eventAttendee, id: r.id, listId: r.listId, delete: true)])
    }

    // MARK: guests by e-mail (D-107)

    func invitations() async -> Invitations? {
        guard let api else { return nil }
        return try? await api.invitations()
    }

    /// Invites an address to the event's series; the server mails the invitation after a quiet minute. Returns the
    /// server's reason when it refused (invitations off, the daily limit, too many guests).
    func inviteByEmail(_ email: String, to o: Occ) async -> String? {
        let e = email.trimmingCharacters(in: .whitespaces).lowercased()
        if let old = cal.guestRow(event: o.master.id, email: e) {
            guard old.isDeleted else { return "already_invited" }
            return await commitAndWait([Edit(entity: Entities.eventGuest, id: old.id, listId: old.listId, restore: true)])
        }
        return await commitAndWait([Edit(entity: Entities.eventGuest, id: Uuid7.generate(), listId: o.master.calendarId,
                                         fields: ["event_id": .string(o.master.id), "email": .string(e)])])
    }

    func removeGuest(_ g: Guest) {
        commit([Edit(entity: Entities.eventGuest, id: g.id, listId: g.calendarId, delete: true)])
    }

    func setAttendeesEdit(_ o: Occ, _ on: Bool) {
        commit([Edit(entity: Entities.event, id: o.master.id, listId: o.master.calendarId, fields: ["attendees_can_edit": .bool(on)])])
    }

    func attendees(of o: Occ) async throws(APIError) -> EventAttendees {
        guard let api else { throw .signedOut }
        return try await api.eventAttendees(o.master.calendarId, eventId: o.master.id)
    }

    /// A copy of one occurrence in a calendar of mine (from a subscription, holidays or a calendar I only read), with a
    /// new UID so it is an event of its own. Undo trashes the copy.
    func copyOcc(_ o: Occ, to calendarId: String) {
        let e = o.ev
        func text(_ s: String?) -> JSONValue { s.map(JSONValue.string) ?? .null }
        let id = createEvent(calendarId: calendarId, fields: [
            "uid": .string(UUID().uuidString.lowercased() + "@remio"), "title": .string(e.title), "location": text(e.location),
            "notes": .string(e.notes), "url": text(e.url), "conference_url": text(e.conferenceUrl),
            "start": .string(o.start), "start_tz": text(o.startTz), "end": .string(o.end), "end_tz": text(o.endTz),
            "rdates": .array([]), "exdates": .array([]), "status": .string(e.status == "cancelled" ? "confirmed" : e.status),
            "transparency": .string(e.transparency), "private": .bool(false),
        ])
        let name = cal.calMap[calendarId]?.name ?? ""
        offerUndo(String(localized: "Copied to \(name)"), edits: [Edit(entity: Entities.event, id: id, listId: calendarId, delete: true)])
    }

    // MARK: subscriptions and holidays

    func subscribeCalendar(url: String, name: String?) async throws(APIError) -> String {
        guard let api else { throw .signedOut }
        let id = try await api.subscribeCalendar(url: url, name: name)
        await sync()
        return id
    }

    func calendarSubscription(_ id: String) async throws(APIError) -> CalSubscription {
        guard let api else { throw .signedOut }
        return try await api.calendarSubscription(id)
    }

    func setSubscriptionRefresh(_ id: String, minutes: Int) async throws(APIError) -> CalSubscription {
        guard let api else { throw .signedOut }
        return try await api.setSubscriptionRefresh(id, minutes: minutes)
    }

    func refreshSubscription(_ id: String) async throws(APIError) -> CalSubscription {
        guard let api else { throw .signedOut }
        let r = try await api.refreshSubscription(id)
        await sync()
        return r
    }

    func holidayRegions() async throws(APIError) -> [HolidayRegion] {
        guard let api else { throw .signedOut }
        return try await api.holidayRegions()
    }

    func addHolidays(region: String) async throws(APIError) -> String {
        guard let api else { throw .signedOut }
        let id = try await api.addHolidays(region: region)
        await sync()
        return id
    }

    // MARK: CalDAV

    /// The password goes to the server in this one request and is not kept anywhere here.
    func caldavSignIn(url: String, username: String, password: String) async throws(APIError) -> CalDavAccount {
        guard let api else { throw .signedOut }
        return try await api.caldavSignIn(url: url, username: username, password: password)
    }

    func caldavAccounts() async throws(APIError) -> [CalDavAccount] {
        guard let api else { throw .signedOut }
        return try await api.caldavAccounts()
    }

    func caldavRemote(_ accountId: String) async throws(APIError) -> [CalDavRemote] {
        guard let api else { throw .signedOut }
        return try await api.caldavRemote(accountId)
    }

    /// Connects the calendars chosen one by one; returns the last new calendar and the first error, if any.
    func caldavConnect(_ accountId: String, _ remote: [CalDavRemote]) async -> (calendarId: String?, error: APIError?) {
        guard let api else { return (nil, .signedOut) }
        var last: String?, first: APIError?
        for r in remote {
            do throws(APIError) { last = try await api.caldavConnect(accountId, remote: r) } catch { if first == nil { first = error } }
        }
        if last != nil { await sync() }
        return (last, first)
    }

    func caldavSetPassword(_ accountId: String, password: String) async throws(APIError) {
        guard let api else { throw .signedOut }
        try await api.caldavSetPassword(accountId, password: password)
    }

    func caldavDisconnect(_ accountId: String) async throws(APIError) {
        guard let api else { throw .signedOut }
        try await api.caldavDisconnect(accountId)
        await sync()
    }

    func caldavState(_ id: String) async throws(APIError) -> CalDavState {
        guard let api else { throw .signedOut }
        return try await api.caldavState(id)
    }

    func caldavSync(_ id: String) async throws(APIError) {
        guard let api else { throw .signedOut }
        try await api.caldavSync(id)
        await sync()
    }
}

/// What a sync error or a refused request of a calendar from outside means, as the web's `calErr_*` texts.
nonisolated func calSourceMessage(_ code: String) -> String { calSourceText(code) ?? String(localized: "Something went wrong. Try again.") }

/// The sentence for a known code, nil for others.
nonisolated func calSourceText(_ code: String) -> String? {
    switch calSourceErrorKey(code) {
    case "invalid_url": String(localized: "The address is not valid. It has to start with https:// or webcal://.")
    case "not_public": String(localized: "The address points into a local network, which the server may not reach.")
    case "timeout": String(localized: "The server did not answer in time.")
    case "network": String(localized: "The server cannot be reached.")
    case "http": String(localized: "The server returned an error.")
    case "too_large": String(localized: "The calendar is larger than the server allows.")
    case "not_ics": String(localized: "There is no calendar (.ics) at the address.")
    case "external_disabled": String(localized: "The administrator turned external calendars off.")
    case "subscription_limit": String(localized: "You have reached the limit of external calendars.")
    case "holidays_exists": String(localized: "You already have the holidays of this country.")
    case "holidays_limit": String(localized: "You cannot have more holiday calendars.")
    case "auth": String(localized: "The server refused the user name or password.")
    case "forbidden": String(localized: "The server did not allow access.")
    case "not_found": String(localized: "The calendar was not found on the server.")
    case "not_caldav": String(localized: "There is no CalDAV server at the address.")
    case "invalid_data": String(localized: "The server sent data remio does not understand.")
    case "precondition": String(localized: "The event changed meanwhile, it will be tried again.")
    case "limit": String(localized: "You cannot connect more CalDAV accounts.")
    case "exists": String(localized: "This account is connected already.")
    case "connected": String(localized: "The calendar is connected already.")
    case "internal": String(localized: "Something went wrong on the server.")
    default: nil
    }
}

extension APIError {
    /// A refused request of a calendar from outside: the server's code as a sentence.
    var sourceMessage: String {
        switch self {
        case .network: String(localized: "You are not connected to the internet.")
        case .signedOut: String(localized: "You are signed out.")
        case .server(_, let code): calSourceMessage(code)
        default: String(localized: "Something went wrong. Try again.")
        }
    }
}
