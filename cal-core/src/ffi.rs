//! UniFFI bindings for the Android and Apple clients (D-098): the same calls as the WASM in `wasm.rs`, but with
//! typed records (`api::ExpandIn`, `ical::IcsEvent`, …) instead of JSON strings. Kotlin gets them in the package
//! `uniffi.cal_core`, Swift in the module `CalCore`. Built by `apple/Tools/build-cal-core.sh` and the Android
//! Gradle module `core`; nothing generated is committed.

use crate::{api, ical, Error};

/// Every failure of the core. The message is for logs; the variant is what a client acts on (the same
/// codes as the `error.code` of the WASM and the server: invalid_time, unknown_zone, …).
#[derive(Debug, thiserror::Error, uniffi::Error)]
#[uniffi(flat_error)]
pub enum CalCoreError {
    #[error("{0}")]
    InvalidTime(String),
    #[error("{0}")]
    UnknownZone(String),
    #[error("{0}")]
    InvalidRule(String),
    #[error("{0}")]
    InvalidEvent(String),
    #[error("{0}")]
    InvalidInput(String),
}

impl From<Error> for CalCoreError {
    fn from(e: Error) -> Self {
        let m = e.to_string();
        match e {
            Error::InvalidTime(_) => Self::InvalidTime(m),
            Error::UnknownZone(_) => Self::UnknownZone(m),
            Error::InvalidRule(_) => Self::InvalidRule(m),
            Error::InvalidEvent(_) => Self::InvalidEvent(m),
            Error::InvalidInput(_) => Self::InvalidInput(m),
        }
    }
}

/// Occurrences of a series (with its overrides) that overlap `from`–`to`, sorted by start.
#[uniffi::export]
pub fn expand(input: api::ExpandIn) -> Result<api::ExpandOut, CalCoreError> {
    Ok(api::expand(&input)?)
}

/// First start and last end of a series in UTC; `end_utc` is `None` for a series that never ends.
#[uniffi::export]
pub fn bounds(series: api::SeriesIn) -> Result<api::BoundsOut, CalCoreError> {
    Ok(api::bounds(&series)?)
}

/// Checks times, zones and the rule of a series before it is saved, like the server does on push.
#[uniffi::export]
pub fn validate(series: api::SeriesIn) -> Result<(), CalCoreError> {
    Ok(api::validate(&series)?)
}

/// One sentence for a rule ("Každý týden v pondělí a středu"), `lang` is a BCP 47 tag (cs, en, …).
#[uniffi::export]
pub fn describe(rule: String, start: String, start_tz: Option<String>, lang: String) -> Result<String, CalCoreError> {
    Ok(api::describe(&rule, &start, start_tz.as_deref(), &lang)?)
}

/// `.ics` text to events and warnings, for importing a file offline and its preview.
#[uniffi::export]
pub fn ics_parse(ics: String) -> Result<ical::Parsed, CalCoreError> {
    Ok(api::ics_parse(&api::IcsParseIn { ics })?)
}

/// Events to `.ics` text, for sharing an event or a calendar as a file.
#[uniffi::export]
pub fn ics_write(input: ical::WriteIn) -> Result<String, CalCoreError> {
    Ok(api::ics_write(&input)?)
}

/// Whether `zone` is an IANA zone the core knows, for zone pickers and imported data.
#[uniffi::export]
pub fn is_known_zone(zone: String) -> bool {
    crate::time::parse_zone(&zone).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn errors_keep_their_kind() {
        let bad = api::SeriesIn {
            start: "2026-01-05T09:00:00".into(), start_tz: Some("Mars/Base".into()), end: "2026-01-05T10:00:00".into(),
            end_tz: None, rrule: None, rdates: vec![], exdates: vec![],
        };
        assert!(matches!(validate(bad), Err(CalCoreError::UnknownZone(_))));
        assert!(is_known_zone("Europe/Prague".into()));
        assert!(!is_known_zone("Mars/Base".into()));
    }
}

/// Public holidays of a region for the years `from..=to` (at most 50), in Czech or English.
#[uniffi::export]
pub fn holidays(region: String, from: i32, to: i32, lang: String) -> Result<Vec<crate::holidays::Holiday>, CalCoreError> {
    Ok(crate::holidays::holidays(&region, from, to, crate::describe::Lang::from_tag(&lang))?)
}

/// Regions `holidays` knows, with names in the given language.
#[uniffi::export]
pub fn holiday_regions(lang: String) -> Vec<crate::holidays::Region> {
    crate::holidays::regions(crate::describe::Lang::from_tag(&lang))
}
