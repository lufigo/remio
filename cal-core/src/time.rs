//! Event times as remio stores them (D-090): a date for all-day events, a local date-time with an IANA
//! zone, or a floating local date-time (import only). Wire format is ISO 8601 without an offset:
//! `2026-12-19` or `2026-12-19T09:00:00`, plus an optional zone name.

use chrono::{DateTime, Duration, LocalResult, NaiveDate, NaiveDateTime, NaiveTime, Offset, TimeZone, Utc};
use chrono_tz::Tz;

use crate::Error;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum EventTime {
    /// All-day: a calendar date, shown on that date in every zone.
    Date(NaiveDate),
    /// Local time without a zone, read in the viewer's zone.
    Floating(NaiveDateTime),
    /// Local time in an IANA zone.
    Zoned(NaiveDateTime, Tz),
}

const DATE_FMT: &str = "%Y-%m-%d";
const DT_FMT: &str = "%Y-%m-%dT%H:%M:%S";

pub fn parse_zone(name: &str) -> Result<Tz, Error> {
    name.parse::<Tz>().map_err(|_| Error::UnknownZone(name.to_string()))
}

impl EventTime {
    /// Parses the wire form. A zone with a date value is an error: all-day events have no zone.
    pub fn parse(value: &str, zone: Option<&str>) -> Result<Self, Error> {
        let bad = || Error::InvalidTime(value.to_string());
        if value.len() == 10 {
            if zone.is_some() {
                return Err(Error::InvalidTime(format!("{value} is a date, it cannot have a zone")));
            }
            return NaiveDate::parse_from_str(value, DATE_FMT).map(EventTime::Date).map_err(|_| bad());
        }
        // seconds are optional on input ("2026-12-19T09:00"), always written back
        let dt = NaiveDateTime::parse_from_str(value, DT_FMT)
            .or_else(|_| NaiveDateTime::parse_from_str(value, "%Y-%m-%dT%H:%M"))
            .map_err(|_| bad())?;
        Ok(match zone {
            Some(z) => EventTime::Zoned(dt, parse_zone(z)?),
            None => EventTime::Floating(dt),
        })
    }

    pub fn value(&self) -> String {
        match self {
            EventTime::Date(d) => d.format(DATE_FMT).to_string(),
            EventTime::Floating(dt) | EventTime::Zoned(dt, _) => dt.format(DT_FMT).to_string(),
        }
    }

    pub fn zone(&self) -> Option<String> {
        match self {
            EventTime::Zoned(_, tz) => Some(tz.name().to_string()),
            _ => None,
        }
    }

    pub fn is_date(&self) -> bool {
        matches!(self, EventTime::Date(_))
    }

    /// Local wall time: a date is its midnight.
    pub fn naive(&self) -> NaiveDateTime {
        match self {
            EventTime::Date(d) => d.and_time(NaiveTime::MIN),
            EventTime::Floating(dt) | EventTime::Zoned(dt, _) => *dt,
        }
    }

    /// The instant. Dates and floating times are read in `viewer`, the zone of the device.
    pub fn to_utc(&self, viewer: Tz) -> DateTime<Utc> {
        match self {
            EventTime::Date(_) | EventTime::Floating(_) => resolve(viewer, self.naive()),
            EventTime::Zoned(dt, tz) => resolve(*tz, *dt),
        }
    }

    /// The same kind of time (date, floating or in the same zone) for a local wall time.
    pub fn with_naive(&self, dt: NaiveDateTime) -> EventTime {
        match self {
            EventTime::Date(_) => EventTime::Date(dt.date()),
            EventTime::Floating(_) => EventTime::Floating(dt),
            EventTime::Zoned(_, tz) => EventTime::Zoned(dt, *tz),
        }
    }
}

/// Local time to UTC by RFC 5545 3.3.5: in a repeated hour the first instant, in a skipped hour
/// the offset from before the gap (so 02:30 on the spring change in Prague becomes 03:30 CEST).
pub fn resolve(tz: Tz, local: NaiveDateTime) -> DateTime<Utc> {
    match tz.from_local_datetime(&local) {
        LocalResult::Single(dt) => dt.with_timezone(&Utc),
        LocalResult::Ambiguous(a, b) => a.min(b).with_timezone(&Utc),
        LocalResult::None => {
            // gaps are at most a few hours; the offset a few hours earlier is the one before the gap
            let before = earliest(tz, local - Duration::hours(6));
            let off = before.offset().fix().local_minus_utc();
            Utc.from_utc_datetime(&(local - Duration::seconds(off as i64)))
        }
    }
}

fn earliest(tz: Tz, local: NaiveDateTime) -> DateTime<Tz> {
    match tz.from_local_datetime(&local) {
        LocalResult::Single(dt) => dt,
        LocalResult::Ambiguous(a, b) => a.min(b),
        // two gaps within six hours do not happen in tzdata; fall back to the standard offset of the day
        LocalResult::None => tz.from_utc_datetime(&local),
    }
}

/// UTC instant shown in a zone, as local wall time.
pub fn local_in(tz: Tz, utc: DateTime<Utc>) -> NaiveDateTime {
    utc.with_timezone(&tz).naive_local()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn utc(s: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(s).unwrap().with_timezone(&Utc)
    }

    #[test]
    fn parses_and_writes_back() {
        for (v, z) in [("2026-12-19", None), ("2026-12-19T09:00:00", None), ("2026-12-19T09:00:00", Some("Europe/Prague"))] {
            let t = EventTime::parse(v, z).unwrap();
            assert_eq!(t.value(), v);
            assert_eq!(t.zone().as_deref(), z);
        }
        assert_eq!(EventTime::parse("2026-12-19T09:00", None).unwrap().value(), "2026-12-19T09:00:00");
        assert!(EventTime::parse("2026-12-19", Some("Europe/Prague")).is_err());
        assert!(EventTime::parse("2026-02-30", None).is_err());
        assert!(EventTime::parse("2026-12-19T09:00:00", Some("Mars/Olympus")).is_err());
    }

    #[test]
    fn dst_gap_and_overlap_in_prague() {
        let p = chrono_tz::Europe::Prague;
        // 2026-03-29 02:00 CET jumps to 03:00 CEST: 02:30 uses +01:00, which is 03:30 CEST
        let gap = EventTime::parse("2026-03-29T02:30:00", Some("Europe/Prague")).unwrap();
        assert_eq!(gap.to_utc(p), utc("2026-03-29T01:30:00Z"));
        // 2026-10-25 03:00 CEST falls back to 02:00 CET: 02:30 happens twice, the first one wins
        let twice = EventTime::parse("2026-10-25T02:30:00", Some("Europe/Prague")).unwrap();
        assert_eq!(twice.to_utc(p), utc("2026-10-25T00:30:00Z"));
    }

    #[test]
    fn floating_and_dates_follow_the_viewer() {
        let t = EventTime::parse("2026-12-19T09:00:00", None).unwrap();
        assert_eq!(t.to_utc(chrono_tz::Europe::Prague), utc("2026-12-19T08:00:00Z"));
        assert_eq!(t.to_utc(chrono_tz::America::New_York), utc("2026-12-19T14:00:00Z"));
        let d = EventTime::parse("2026-12-19", None).unwrap();
        assert_eq!(d.to_utc(chrono_tz::Asia::Tokyo), utc("2026-12-18T15:00:00Z"));
    }
}
