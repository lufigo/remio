import Foundation

public struct ListRemoved: Codable, Hashable, Sendable {
    public var listId: String
    public var seq: Int64
    enum CodingKeys: String, CodingKey { case listId = "list_id", seq }
    public init(listId: String, seq: Int64) { self.listId = listId; self.seq = seq }
}

public struct CalendarRemoved: Codable, Hashable, Sendable {
    public var calendarId: String
    public var seq: Int64
    enum CodingKeys: String, CodingKey { case calendarId = "calendar_id", seq }
    public init(calendarId: String, seq: Int64) { self.calendarId = calendarId; self.seq = seq }
}

public struct PullResponse: Codable, Sendable {
    public var records: [Rec]
    public var listRemoved: [ListRemoved]
    /// Calendars this user no longer sees: their records go too (D-098).
    public var calendarRemoved: [CalendarRemoved] = []
    public var nextCursor: Int64
    public var hasMore: Bool
    public var serverHlc: String?

    enum CodingKeys: String, CodingKey { case records, listRemoved = "list_removed", calendarRemoved = "calendar_removed", nextCursor = "next_cursor", hasMore = "has_more", serverHlc = "server_hlc" }

    public init(records: [Rec] = [], listRemoved: [ListRemoved] = [], calendarRemoved: [CalendarRemoved] = [], nextCursor: Int64, hasMore: Bool = false, serverHlc: String? = nil) {
        self.records = records; self.listRemoved = listRemoved; self.calendarRemoved = calendarRemoved; self.nextCursor = nextCursor; self.hasMore = hasMore; self.serverHlc = serverHlc
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        records = try c.decodeIfPresent([Rec].self, forKey: .records) ?? []
        listRemoved = try c.decodeIfPresent([ListRemoved].self, forKey: .listRemoved) ?? []
        calendarRemoved = try c.decodeIfPresent([CalendarRemoved].self, forKey: .calendarRemoved) ?? []
        nextCursor = try c.decode(Int64.self, forKey: .nextCursor)
        hasMore = try c.decodeIfPresent(Bool.self, forKey: .hasMore) ?? false
        serverHlc = try c.decodeIfPresent(String.self, forKey: .serverHlc)
    }
}

public struct ChangeResult: Codable, Hashable, Sendable {
    public struct Failure: Codable, Hashable, Sendable { public var code: String? }
    public var changeId: String?
    public var status: String
    public var error: Failure?
    enum CodingKeys: String, CodingKey { case changeId = "change_id", status, error }
    public init(changeId: String?, status: String, code: String? = nil) {
        self.changeId = changeId; self.status = status; self.error = code.map { Failure(code: $0) }
    }
}

public struct PushResponse: Codable, Sendable {
    public var results: [ChangeResult]
    public var serverHlc: String?
    enum CodingKeys: String, CodingKey { case results, serverHlc = "server_hlc" }
    public init(results: [ChangeResult], serverHlc: String? = nil) { self.results = results; self.serverHlc = serverHlc }
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        results = try c.decodeIfPresent([ChangeResult].self, forKey: .results) ?? []
        serverHlc = try c.decodeIfPresent(String.self, forKey: .serverHlc)
    }
}

/// What the sync engine needs from the server. `APIClient` implements it, tests use a fake.
public protocol SyncTransport: Sendable {
    func pull(cursor: Int64, modules: String?) async throws(APIError) -> PullResponse
    func push(deviceId: String, changes: [Change]) async throws(APIError) -> PushResponse
    /// One SSE connection (`GET /sync/events`): yields once per event of `type`, ends when the server closes it.
    func liveEvents(type: String) async -> AsyncThrowingStream<Void, any Error>
}

/// Reads `text/event-stream` line by line. `AsyncLineSequence` drops empty lines, so an event is dispatched on its
/// `data:` line instead of on the blank line after it; the server always sends `event:` before `data:`.
public struct SSEParser: Sendable {
    private var event: String?
    public init() {}

    /// The event type when this line completes an event, nil for comments (`: ping`), `retry:` and `event:` lines.
    public mutating func feed(_ line: some StringProtocol) -> String? {
        if line.hasPrefix(":") { return nil }
        if line.hasPrefix("event:") {
            event = line.dropFirst(6).trimmingCharacters(in: .whitespaces)
            return nil
        }
        if line.hasPrefix("data:") {
            defer { event = nil }
            return event ?? "message"
        }
        if line.isEmpty { event = nil }
        return nil
    }
}

extension APIClient: SyncTransport {
    public func pull(cursor: Int64, modules: String? = nil) async throws(APIError) -> PullResponse {
        var q = [URLQueryItem(name: "cursor", value: String(cursor)), URLQueryItem(name: "limit", value: "500")]
        if let modules { q.append(URLQueryItem(name: "modules", value: modules)) }
        return try await send("GET", "sync/pull", query: q)
    }

    public func push(deviceId: String, changes: [Change]) async throws(APIError) -> PushResponse {
        struct Body: Encodable {
            var deviceId: String; var changes: [Change]
            enum CodingKeys: String, CodingKey { case deviceId = "device_id", changes }
        }
        return try await send("POST", "sync/push", body: Body(deviceId: deviceId, changes: changes))
    }

    public func liveEvents(type: String = "seq") -> AsyncThrowingStream<Void, any Error> {
        AsyncThrowingStream { cont in
            let task = Task {
                do {
                    try await self.streamEvents(type: type) { cont.yield(()) }
                    cont.finish()
                } catch {
                    cont.finish(throwing: error)
                }
            }
            cont.onTermination = { _ in task.cancel() }
        }
    }

    private func streamEvents(type: String, onEvent: @Sendable () -> Void) async throws {
        for attempt in 0..<2 {
            var req = URLRequest(url: endpoint("sync/events"))
            req.setValue("text/event-stream", forHTTPHeaderField: "Accept")
            req.timeoutInterval = 90 // the server pings every 25 s, a silent stream is a dead one
            if let t = tokens.load() { req.setValue("Bearer \(t.access)", forHTTPHeaderField: "Authorization") }
            let (bytes, resp) = try await session.bytes(for: req)
            let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
            if status == 401 && attempt == 0 {
                guard await refresh() else { throw APIError.signedOut }
                continue
            }
            guard (200..<300).contains(status) else { throw APIError.server(status: status, code: "events") }
            var parser = SSEParser()
            for try await line in bytes.lines {
                if parser.feed(line) == type { onEvent() }
            }
            return
        }
    }
}
