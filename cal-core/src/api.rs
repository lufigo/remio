//! JSON shapes shared by the WASM and UniFFI bindings and the test vectors. Times use the wire form of
//! `time.rs` (value plus optional zone), instants are RFC 3339 in UTC.

use chrono::{DateTime, SecondsFormat, Utc};
use chrono_tz::Tz;
use serde::{Deserialize, Serialize};

use crate::describe::{describe as describe_rule, Lang};
use crate::recur::{self, Occurrence, Override, Series};
use crate::time::{parse_zone, EventTime};
use crate::Error;

#[derive(Debug, Clone, Deserialize, Serialize)]
#[cfg_attr(feature = "uniffi", derive(uniffi::Record))]
pub struct SeriesIn {
    pub start: String,
    #[serde(default)]
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub start_tz: Option<String>,
    pub end: String,
    #[serde(default)]
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub end_tz: Option<String>,
    #[serde(default)]
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub rrule: Option<String>,
    /// In the start's zone (or dates for an all-day series).
    #[serde(default)]
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub rdates: Vec<String>,
    #[serde(default)]
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub exdates: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[cfg_attr(feature = "uniffi", derive(uniffi::Record))]
pub struct OverrideIn {
    pub id: String,
    /// In the master's zone, like EXDATE.
    pub recurrence_id: String,
    pub start: String,
    #[serde(default)]
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub start_tz: Option<String>,
    pub end: String,
    #[serde(default)]
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub end_tz: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[cfg_attr(feature = "uniffi", derive(uniffi::Record))]
pub struct ExpandIn {
    pub series: SeriesIn,
    #[serde(default)]
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub overrides: Vec<OverrideIn>,
    pub from: String,
    pub to: String,
    /// IANA zone of the device, for all-day and floating times.
    pub viewer_tz: String,
    #[serde(default = "default_limit")]
    #[cfg_attr(feature = "uniffi", uniffi(default = 1000))]
    pub limit: u32,
}
fn default_limit() -> u32 {
    1000
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
#[cfg_attr(feature = "uniffi", derive(uniffi::Record))]
pub struct OccurrenceOut {
    pub recurrence_id: String,
    pub start: String,
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub start_tz: Option<String>,
    pub end: String,
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub end_tz: Option<String>,
    pub start_utc: String,
    pub end_utc: String,
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub override_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
#[cfg_attr(feature = "uniffi", derive(uniffi::Record))]
pub struct ExpandOut {
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub occurrences: Vec<OccurrenceOut>,
    pub truncated: bool,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
#[cfg_attr(feature = "uniffi", derive(uniffi::Record))]
pub struct BoundsOut {
    pub start_utc: String,
    /// `null` for a series that never ends.
    #[cfg_attr(feature = "uniffi", uniffi(default))]
    pub end_utc: Option<String>,
}

pub fn instant(v: &DateTime<Utc>) -> String {
    v.to_rfc3339_opts(SecondsFormat::Secs, true)
}

fn parse_instant(s: &str) -> Result<DateTime<Utc>, Error> {
    DateTime::parse_from_rfc3339(s).map(|d| d.with_timezone(&Utc)).map_err(|_| Error::InvalidInput(format!("instant {s}")))
}

fn same_kind(v: &str, start: &EventTime) -> Result<EventTime, Error> {
    // EXDATE and RDATE of a zoned series are in the series' zone; a date stays a date
    let zone = if v.len() == 10 { None } else { start.zone() };
    EventTime::parse(v, zone.as_deref())
}

impl SeriesIn {
    pub fn to_series(&self) -> Result<Series, Error> {
        let start = EventTime::parse(&self.start, self.start_tz.as_deref())?;
        let end = EventTime::parse(&self.end, self.end_tz.as_deref())?;
        let rrule = self.rrule.as_ref().map(|r| r.trim().to_string()).filter(|r| !r.is_empty());
        let rdates = self.rdates.iter().map(|v| same_kind(v, &start)).collect::<Result<_, _>>()?;
        let exdates = self.exdates.iter().map(|v| same_kind(v, &start)).collect::<Result<_, _>>()?;
        if self.rdates.len() + self.exdates.len() > 2000 {
            return Err(Error::InvalidEvent("too many RDATE/EXDATE values".into()));
        }
        Ok(Series { start, end, rrule, rdates, exdates })
    }
}

fn out(o: &Occurrence) -> OccurrenceOut {
    OccurrenceOut {
        recurrence_id: o.recurrence_id.value(),
        start: o.start.value(),
        start_tz: o.start.zone(),
        end: o.end.value(),
        end_tz: o.end.zone(),
        start_utc: instant(&o.start_utc),
        end_utc: instant(&o.end_utc),
        override_id: o.override_id.clone(),
    }
}

pub fn expand(input: &ExpandIn) -> Result<ExpandOut, Error> {
    let series = input.series.to_series()?;
    let overrides = input.overrides.iter().map(|o| {
        Ok(Override {
            id: o.id.clone(),
            recurrence_id: same_kind(&o.recurrence_id, &series.start)?,
            start: EventTime::parse(&o.start, o.start_tz.as_deref())?,
            end: EventTime::parse(&o.end, o.end_tz.as_deref())?,
        })
    }).collect::<Result<Vec<_>, Error>>()?;
    let viewer: Tz = parse_zone(&input.viewer_tz)?;
    let (from, to) = (parse_instant(&input.from)?, parse_instant(&input.to)?);
    if to < from {
        return Err(Error::InvalidInput("`to` is before `from`".into()));
    }
    let r = recur::expand(&series, &overrides, from, to, viewer, input.limit as usize)?;
    Ok(ExpandOut { occurrences: r.occurrences.iter().map(out).collect(), truncated: r.truncated })
}

pub fn bounds(input: &SeriesIn) -> Result<BoundsOut, Error> {
    let b = recur::bounds(&input.to_series()?)?;
    Ok(BoundsOut { start_utc: instant(&b.start_utc), end_utc: b.end_utc.as_ref().map(instant) })
}

pub fn validate(input: &SeriesIn) -> Result<(), Error> {
    recur::validate(&input.to_series()?)
}

pub fn describe(rule: &str, start: &str, start_tz: Option<&str>, lang: &str) -> Result<String, Error> {
    Ok(describe_rule(rule, &EventTime::parse(start, start_tz)?, Lang::from_tag(lang)))
}

/// `{"ok": …}` or `{"error": {"code", "message"}}`, the envelope of the string bindings.
pub fn envelope<T: Serialize>(r: Result<T, Error>) -> String {
    match r {
        Ok(v) => serde_json::json!({ "ok": v }).to_string(),
        Err(e) => serde_json::json!({ "error": { "code": e.code(), "message": e.to_string() } }).to_string(),
    }
}

pub fn parse_json<'a, T: Deserialize<'a>>(s: &'a str) -> Result<T, Error> {
    serde_json::from_str(s).map_err(|e| Error::InvalidInput(e.to_string()))
}

// ---- iCalendar (D-093) -------------------------------------------------------------------------------

#[derive(Debug, Clone, Deserialize)]
pub struct IcsParseIn {
    pub ics: String,
}

/// `.ics` text to events and warnings, for import and its preview.
pub fn ics_parse(input: &IcsParseIn) -> Result<crate::ical::Parsed, Error> {
    crate::ical::parse(&input.ics)
}

/// Events to `.ics` text, for the export link and sharing a file.
pub fn ics_write(input: &crate::ical::WriteIn) -> Result<String, Error> {
    crate::ical::write(input)
}

// ---- public holidays (D-093) ----------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct HolidaysIn {
    pub region: String,
    pub from: i32,
    pub to: i32,
    pub lang: String,
}

pub fn holidays(input: &HolidaysIn) -> Result<Vec<crate::holidays::Holiday>, Error> {
    crate::holidays::holidays(&input.region, input.from, input.to, Lang::from_tag(&input.lang))
}
