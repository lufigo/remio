import Foundation

/// A person as the server names them: members of a list, sharing search results.
public struct Person: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var displayName: String
    public var role: String?
    enum CodingKeys: String, CodingKey { case id = "user_id", displayName = "display_name", role }
    public init(id: String, displayName: String, role: String? = nil) { self.id = id; self.displayName = displayName; self.role = role }
}

private struct SearchHit: Decodable {
    var id: String
    var displayName: String
    enum CodingKeys: String, CodingKey { case id, displayName = "display_name" }
}

extension APIClient {
    /// Never put an id that is not a UUID into a request path.
    private func checked(_ ids: String...) throws(APIError) {
        for id in ids where UUID(uuidString: id) == nil { throw .server(status: 400, code: "bad_id") }
    }

    // MARK: sharing (D-023)

    /// Names of the current members; sync carries only their ids.
    public func members(of listId: String) async throws(APIError) -> [Person] {
        try checked(listId)
        return try await send("GET", "lists/\(listId)/members")
    }

    public func searchUsers(_ q: String) async throws(APIError) -> [Person] {
        let hits: [SearchHit] = try await send("GET", "users/search", query: [URLQueryItem(name: "q", value: q)])
        return hits.map { Person(id: $0.id, displayName: $0.displayName) }
    }

    /// Only the owner may add; the new member sees the list at their next pull.
    public func addMember(_ userId: String, to listId: String) async throws(APIError) {
        try checked(listId, userId)
        let _: Empty = try await send("POST", "lists/\(listId)/members", body: ["user_id": userId])
    }

    /// The owner removes anyone, a member removes themselves (leaving).
    public func removeMember(_ userId: String, from listId: String) async throws(APIError) {
        try checked(listId, userId)
        let _: Empty = try await send("DELETE", "lists/\(listId)/members/\(userId)")
    }

    // MARK: account

    /// Changes the name and preferences; only the given fields are sent.
    public func updateMe(displayName: String? = nil, allDayTime: String? = nil, notifyAssigned: Bool? = nil) async throws(APIError) -> Me {
        struct Body: Encodable {
            var displayName: String?; var allDayTime: String?; var notifyAssigned: Bool?
            enum CodingKeys: String, CodingKey { case displayName = "display_name", allDayTime = "all_day_time", notifyAssigned = "notify_assigned" }
        }
        return try await send("PATCH", "me", body: Body(displayName: displayName, allDayTime: allDayTime, notifyAssigned: notifyAssigned))
    }

    /// D-069: deletes the account; a password account sends its password. The tokens are gone afterwards.
    public func deleteAccount(password: String?) async throws(APIError) {
        struct Body: Encodable { var password: String? }
        let _: Empty = try await send("DELETE", "me", body: Body(password: password))
        tokens.save(nil)
    }

    // MARK: attachments (file bytes outside sync)

    public func uploadAttachment(_ id: String, data: Data) async throws(APIError) {
        try checked(id)
        _ = try await raw("PUT", "attachments/\(id)", body: data)
    }

    public func downloadAttachment(_ id: String) async throws(APIError) -> Data {
        try checked(id)
        return try await raw("GET", "attachments/\(id)", body: nil)
    }

    /// A request with an octet-stream body or answer, with the same single refresh on 401 as `send`.
    func raw(_ method: String, _ path: String, query: [URLQueryItem] = [], body: Data?) async throws(APIError) -> Data {
        func once() async throws(APIError) -> (Data, Int) {
            var req = URLRequest(url: endpoint(path, query: query))
            req.httpMethod = method
            req.timeoutInterval = 120
            if let body { req.httpBody = body; req.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type") }
            if let t = tokens.load() { req.setValue("Bearer \(t.access)", forHTTPHeaderField: "Authorization") }
            do {
                let (data, resp) = try await session.data(for: req)
                return (data, (resp as? HTTPURLResponse)?.statusCode ?? 0)
            } catch { throw .network(error.localizedDescription) }
        }
        var (data, status) = try await once()
        if status == 401 {
            guard await refresh() else { throw .signedOut }
            (data, status) = try await once()
            if status == 401 { throw .signedOut }
        }
        guard (200..<300).contains(status) else {
            let code = (try? JSONDecoder().decode(ErrorBody.self, from: data))?.code ?? "error"
            throw .server(status: status, code: code)
        }
        return data
    }
}
