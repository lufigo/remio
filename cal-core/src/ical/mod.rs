//! iCalendar (RFC 5545, with the RFC 7986 additions exporters use) to remio events and back (D-093).
//! Import keeps what remio models and the original VEVENT; export writes a VTIMEZONE for every zone it uses.
//! Both directions share the event shape below, which carries the server's sync fields by name.

mod lines;
mod read;
mod write;
mod zones;

use serde::{Deserialize, Serialize};

pub use read::parse;
pub use write::write;

/// Larger files are refused outright; a calendar this big is not a `.ics` anyone drops on a window.
pub const MAX_INPUT_BYTES: usize = 50 * 1024 * 1024;
pub const MAX_EVENTS: usize = 50_000;
/// The server keeps the original VEVENT up to this size (`raw_ical`).
pub const MAX_RAW_BYTES: usize = 100_000;

/// A personal reminder: minutes relative to the start (negative before it) or an absolute UTC instant.
#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq)]
pub struct IcsAlarm {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub offset_min: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at: Option<String>,
}

/// One VEVENT: a master (no `recurrence_id`) or an override of an occurrence of the master with the same
/// UID. Times use the wire form of `time.rs`; `recurrence_id`, RDATE and EXDATE are in the master's zone.
#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq)]
#[serde(default)]
pub struct IcsEvent {
    pub uid: String,
    pub recurrence_id: Option<String>,
    pub title: String,
    pub location: Option<String>,
    pub notes: String,
    pub url: Option<String>,
    pub conference_url: Option<String>,
    pub start: String,
    pub start_tz: Option<String>,
    pub end: String,
    pub end_tz: Option<String>,
    pub rrule: Option<String>,
    pub rdates: Vec<String>,
    pub exdates: Vec<String>,
    /// confirmed, tentative or cancelled
    pub status: String,
    /// busy or free
    pub transparency: String,
    pub color: Option<String>,
    pub private: bool,
    pub sequence: i64,
    /// LAST-MODIFIED (or DTSTAMP) as an RFC 3339 instant, to tell which copy of an event is newer.
    pub last_modified: Option<String>,
    pub alarms: Vec<IcsAlarm>,
    /// The original VEVENT, unfolded lines joined by CRLF; only on import.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub raw: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct Warning {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uid: Option<String>,
    pub code: String,
    pub message: String,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq)]
pub struct Parsed {
    /// X-WR-CALNAME or NAME
    pub name: Option<String>,
    /// COLOR or X-APPLE-CALENDAR-COLOR, as written
    pub color: Option<String>,
    /// X-WR-TIMEZONE when it is an IANA zone
    pub timezone: Option<String>,
    pub events: Vec<IcsEvent>,
    /// What was changed or left out, per event where it applies; shown in the import preview.
    pub warnings: Vec<Warning>,
}

/// What `write` needs besides the events.
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct WriteIn {
    pub name: Option<String>,
    pub color: Option<String>,
    pub timezone: Option<String>,
    /// How often a subscriber should refresh (REFRESH-INTERVAL, X-PUBLISHED-TTL), for the export link.
    pub refresh_min: Option<u32>,
    /// DTSTAMP of every event, RFC 3339.
    pub now: String,
    pub events: Vec<IcsEvent>,
}
