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
#[cfg_attr(feature = "uniffi", derive(uniffi::Record))]
pub struct IcsAlarm {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub offset_min: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub at: Option<String>,
}

/// One VEVENT: a master (no `recurrence_id`) or an override of an occurrence of the master with the same
/// UID. Times use the wire form of `time.rs`; `recurrence_id`, RDATE and EXDATE are in the master's zone.
#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq)]
#[cfg_attr(feature = "uniffi", derive(uniffi::Record))]
#[serde(default)]
pub struct IcsEvent {
    pub uid: String,
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub recurrence_id: Option<String>,
    pub title: String,
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub location: Option<String>,
    pub notes: String,
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub url: Option<String>,
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub conference_url: Option<String>,
    pub start: String,
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub start_tz: Option<String>,
    pub end: String,
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub end_tz: Option<String>,
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub rrule: Option<String>,
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub rdates: Vec<String>,
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub exdates: Vec<String>,
    /// confirmed, tentative or cancelled
    pub status: String,
    /// busy or free
    pub transparency: String,
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub color: Option<String>,
    pub private: bool,
    pub sequence: i64,
    /// LAST-MODIFIED (or DTSTAMP) as an RFC 3339 instant, to tell which copy of an event is newer.
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub last_modified: Option<String>,
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub alarms: Vec<IcsAlarm>,
    /// The original VEVENT, unfolded lines joined by CRLF; on import, and on write of a CalDAV object.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub raw: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
#[cfg_attr(feature = "uniffi", derive(uniffi::Record))]
pub struct Warning {
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub uid: Option<String>,
    pub code: String,
    pub message: String,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq)]
#[cfg_attr(feature = "uniffi", derive(uniffi::Record))]
pub struct Parsed {
    /// X-WR-CALNAME or NAME
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub name: Option<String>,
    /// COLOR or X-APPLE-CALENDAR-COLOR, as written
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub color: Option<String>,
    /// X-WR-TIMEZONE when it is an IANA zone
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub timezone: Option<String>,
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub events: Vec<IcsEvent>,
    /// What was changed or left out, per event where it applies; shown in the import preview.
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub warnings: Vec<Warning>,
}

/// What `write` needs besides the events.
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[cfg_attr(feature = "uniffi", derive(uniffi::Record))]
#[serde(default)]
pub struct WriteIn {
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub name: Option<String>,
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub color: Option<String>,
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub timezone: Option<String>,
    /// How often a subscriber should refresh (REFRESH-INTERVAL, X-PUBLISHED-TTL), for the export link.
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub refresh_min: Option<u32>,
    /// DTSTAMP of every event, RFC 3339.
    pub now: String,
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub events: Vec<IcsEvent>,
    /// A CalDAV object resource (RFC 4791 4.1): no METHOD, and whatever remio does not model in an event's
    /// `raw` (attendees, organizer, alarms, X- properties) goes back out unchanged (D-090, D-093).
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub object: bool,
}
