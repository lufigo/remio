//! `.ics` to events. Lenient by design: exporters break the RFC in known ways (bare LF, local UNTIL,
//! DTEND as a date-time on an all-day event, Windows zone names), so the reader repairs what it can and
//! lists every repair and every skipped event in `warnings` for the import preview.

use std::collections::{HashMap, HashSet};

use chrono::{Duration, NaiveDate, NaiveDateTime, NaiveTime};
use chrono_tz::Tz;

use super::lines::{components, unescape, unfold, Comp, Prop};
use super::zones::{resolve_tzid, Zone, ONSETS_PER_FILE};
use super::{IcsAlarm, IcsEvent, Parsed, Warning, MAX_EVENTS, MAX_INPUT_BYTES, MAX_RAW_BYTES};
use crate::api::instant;
use crate::recur::{self, Series};
use crate::time::{local_in, resolve, EventTime};
use crate::Error;

const MAX_ALARMS: usize = 10;
/// RDATE and EXDATE values of one series together.
const MAX_DATES: usize = 2000;
/// Distinct TZIDs of one file read with their VTIMEZONE; any further one is read as floating.
const MAX_ZONES: usize = 64;

struct Pending {
    ev: IcsEvent,
    start: EventTime,
    rid: Option<EventTime>,
}

struct Reader<'a> {
    vtimezones: HashMap<String, &'a Comp>,
    zones: HashMap<String, Zone>,
    warnings: Vec<Warning>,
    /// Onsets the file's own VTIMEZONEs may still expand to.
    onsets_left: usize,
}

pub fn parse(input: &str) -> Result<Parsed, Error> {
    if input.len() > MAX_INPUT_BYTES {
        return Err(Error::InvalidInput("the file is larger than 50 MB".into()));
    }
    let lines = unfold(input);
    let roots = components(&lines);
    let cals: Vec<&Comp> = roots.iter().filter(|c| c.name == "VCALENDAR").collect();
    let vevents: Vec<&Comp> = cals.iter().flat_map(|c| c.comps.iter()).chain(roots.iter()).filter(|c| c.name == "VEVENT").collect();
    if cals.is_empty() && vevents.is_empty() {
        return Err(Error::InvalidInput("not an iCalendar file".into()));
    }

    let mut out = Parsed::default();
    let mut r = Reader { vtimezones: HashMap::new(), zones: HashMap::new(), warnings: Vec::new(), onsets_left: ONSETS_PER_FILE };
    for cal in &cals {
        for c in cal.comps.iter().filter(|c| c.name == "VTIMEZONE") {
            if let Some(id) = c.value("TZID") {
                r.vtimezones.insert(id.trim().to_string(), c);
            }
        }
        let text = |n: &str| cal.value(n).map(|v| unescape(v).trim().to_string()).filter(|v| !v.is_empty());
        out.name = out.name.or_else(|| text("X-WR-CALNAME").or_else(|| text("NAME")));
        out.color = out.color.or_else(|| text("COLOR").or_else(|| text("X-APPLE-CALENDAR-COLOR")));
        out.timezone = out.timezone.or_else(|| text("X-WR-TIMEZONE").and_then(|z| z.parse::<Tz>().ok()).map(|z| z.name().to_string()));
    }

    let mut pending: Vec<Pending> = Vec::new();
    for c in vevents {
        if pending.len() >= MAX_EVENTS {
            r.warn(None, "too_many_events", format!("only the first {MAX_EVENTS} events were read"));
            break;
        }
        if let Some(p) = r.event(c) {
            pending.push(p);
        }
    }

    // overrides: the recurrence id in the master's form and zone, like EXDATE (D-090)
    let masters: HashMap<String, EventTime> = pending.iter().filter(|p| p.rid.is_none()).map(|p| (p.ev.uid.clone(), p.start)).collect();
    for p in pending.iter_mut() {
        let Some(rid) = p.rid else { continue };
        let target = match masters.get(&p.ev.uid) {
            Some(m) => *m,
            None => {
                r.warn(Some(&p.ev.uid), "orphan_override", "a changed occurrence without its series, imported on its own");
                p.start
            }
        };
        p.ev.recurrence_id = Some(to_kind(rid, &target).value());
    }

    // one copy per UID and occurrence: the higher SEQUENCE, then the later change
    let mut index: HashMap<(String, Option<String>), usize> = HashMap::new();
    let mut events: Vec<IcsEvent> = Vec::new();
    for p in pending {
        let key = (p.ev.uid.clone(), p.ev.recurrence_id.clone());
        match index.get(&key) {
            Some(&i) => {
                r.warn(Some(&p.ev.uid), "duplicate", "the event is in the file twice, the newer copy is kept");
                let old = &events[i];
                if (p.ev.sequence, &p.ev.last_modified) > (old.sequence, &old.last_modified) {
                    events[i] = p.ev;
                }
            }
            None => {
                index.insert(key, events.len());
                events.push(p.ev);
            }
        }
    }
    out.events = events;
    out.warnings = r.warnings;
    Ok(out)
}

fn cut(s: String, max: usize) -> String {
    if s.chars().count() <= max {
        s
    } else {
        s.chars().take(max).collect()
    }
}

fn fnv(s: &str) -> u64 {
    s.bytes().fold(0xcbf29ce484222325u64, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3))
}

/// DURATION (3.3.6) in seconds.
pub fn parse_duration(v: &str) -> Option<i64> {
    let v = v.trim();
    let (neg, rest) = match v.as_bytes().first()? {
        b'-' => (true, &v[1..]),
        b'+' => (false, &v[1..]),
        _ => (false, v),
    };
    let rest = rest.strip_prefix('P').or_else(|| rest.strip_prefix('p'))?;
    let (mut total, mut num, mut time, mut any) = (0i64, String::new(), false, false);
    for c in rest.chars().map(|c| c.to_ascii_uppercase()) {
        match c {
            '0'..='9' => num.push(c),
            'T' => time = true,
            'W' | 'D' | 'H' | 'M' | 'S' => {
                let n: i64 = num.parse().ok()?;
                num.clear();
                any = true;
                let unit = match (c, time) {
                    ('W', false) => 604_800,
                    ('D', false) => 86_400,
                    ('H', true) => 3_600,
                    ('M', true) => 60,
                    ('S', true) => 1,
                    _ => return None,
                };
                total = total.checked_add(n.checked_mul(unit)?)?;
            }
            _ => return None,
        }
    }
    (any && num.is_empty() && total <= MAX_DURATION_SECS).then_some(if neg { -total } else { total })
}

/// A longer DURATION is not a real event or alarm, and would overflow the date arithmetic.
const MAX_DURATION_SECS: i64 = 100 * 366 * 86_400;

/// A time moved into the form of `target`: its zone, or its kind (date or floating).
fn to_kind(t: EventTime, target: &EventTime) -> EventTime {
    use EventTime::*;
    match (target, t) {
        (Date(_), Date(d)) => Date(d),
        (Date(_), Floating(dt)) | (Date(_), Zoned(dt, _)) => Date(dt.date()),
        (Zoned(_, tz), Zoned(dt, z)) => Zoned(local_in(*tz, resolve(z, dt)), *tz),
        (Zoned(s, tz), Date(d)) => Zoned(d.and_time(s.time()), *tz),
        (Zoned(_, tz), Floating(dt)) => Zoned(dt, *tz),
        (Floating(_), Zoned(dt, _)) | (Floating(_), Floating(dt)) => Floating(dt),
        (Floating(s), Date(d)) => Floating(d.and_time(s.time())),
    }
}

/// `None` past the range of dates (never a panic: the server runs this on untrusted files).
fn add_seconds(start: &EventTime, secs: i64) -> Option<EventTime> {
    let d = Duration::try_seconds(secs)?;
    Some(match start {
        EventTime::Date(day) => EventTime::Date(day.checked_add_signed(Duration::try_days((secs / 86_400).max(1))?)?),
        EventTime::Floating(dt) => EventTime::Floating(dt.checked_add_signed(d)?),
        EventTime::Zoned(dt, tz) => EventTime::Zoned(local_in(*tz, resolve(*tz, *dt).checked_add_signed(d)?), *tz),
    })
}

/// The end in the start's kind: an all-day event ends on a later date, a timed one keeps its own zone.
fn coerce_end(start: &EventTime, end: Option<EventTime>) -> EventTime {
    use EventTime::*;
    let day_after = |d: NaiveDate| d + Duration::days(1);
    match (start, end) {
        (Date(s), None) => Date(day_after(*s)),
        (t, None) => *t,
        (Date(s), Some(e)) => {
            let d = e.naive().date();
            Date(if d > *s { d } else { day_after(*s) })
        }
        (Floating(_), Some(Zoned(dt, _))) | (Floating(_), Some(Floating(dt))) => Floating(dt),
        (Floating(_), Some(Date(d))) => Floating(d.and_time(NaiveTime::MIN)),
        (Zoned(_, tz), Some(Floating(dt))) => Zoned(dt, *tz),
        (Zoned(_, tz), Some(Date(d))) => Zoned(d.and_time(NaiveTime::MIN), *tz),
        (Zoned(..), Some(z @ Zoned(..))) => z,
    }
}

impl Reader<'_> {
    fn warn(&mut self, uid: Option<&str>, code: &str, message: impl Into<String>) {
        self.warnings.push(Warning { uid: uid.map(str::to_string), code: code.to_string(), message: message.into() });
    }

    fn zone(&mut self, tzid: &str) -> Zone {
        let tzid = tzid.trim();
        if let Some(z) = self.zones.get(tzid) {
            return z.clone();
        }
        // each zone with its own VTIMEZONE costs a match against every IANA zone: a file gets a few of them
        let vtz = self.vtimezones.get(tzid).copied().filter(|_| self.zones.len() < MAX_ZONES);
        let (z, note) = resolve_tzid(tzid, vtz, &mut self.onsets_left);
        if let Some(n) = note {
            self.warn(None, "time_zone", n);
        }
        self.zones.insert(tzid.to_string(), z.clone());
        z
    }

    fn time(&mut self, value: &str, tzid: Option<&str>, date: bool) -> Option<EventTime> {
        let v = value.trim();
        if date || v.len() == 8 {
            return NaiveDate::parse_from_str(v, "%Y%m%d").ok().map(EventTime::Date);
        }
        let utc = v.ends_with(['Z', 'z']);
        let dt = NaiveDateTime::parse_from_str(v.trim_end_matches(['Z', 'z']), "%Y%m%dT%H%M%S").ok()?;
        if utc {
            return Some(EventTime::Zoned(dt, Tz::UTC));
        }
        Some(match tzid {
            None => EventTime::Floating(dt),
            Some(id) => match self.zone(id) {
                Zone::Iana(tz) => EventTime::Zoned(dt, tz),
                Zone::Custom(c) => EventTime::Zoned(c.to_utc(dt), Tz::UTC),
                Zone::Unknown => EventTime::Floating(dt),
            },
        })
    }

    fn prop_time(&mut self, p: &Prop) -> Option<EventTime> {
        let date = p.param("VALUE").is_some_and(|v| v.eq_ignore_ascii_case("DATE"));
        self.time(&p.value, p.param("TZID"), date)
    }

    /// Every value of RDATE or EXDATE (comma lists; a PERIOD counts by its start), in the start's form.
    /// `None` as soon as there are more than `budget` distinct values: such a series is skipped anyway.
    fn time_list(&mut self, c: &Comp, name: &str, start: &EventTime, budget: usize) -> Option<Vec<EventTime>> {
        let mut out: Vec<EventTime> = Vec::new();
        let mut seen = HashSet::new();
        for p in c.props(name) {
            let date = p.param("VALUE").is_some_and(|v| v.eq_ignore_ascii_case("DATE"));
            for v in p.value.split(',') {
                if let Some(t) = self.time(v.split('/').next().unwrap_or(""), p.param("TZID"), date) {
                    let t = to_kind(t, start);
                    if seen.insert(t) {
                        out.push(t);
                        if out.len() > budget {
                            return None;
                        }
                    }
                }
            }
        }
        Some(out)
    }

    fn event(&mut self, c: &Comp) -> Option<Pending> {
        let text = |n: &str| c.value(n).map(|v| unescape(v).trim().to_string()).filter(|v| !v.is_empty());
        let uid = match c.value("UID").map(str::trim).filter(|u| !u.is_empty()) {
            Some(u) => cut(u.to_string(), 1000),
            None => {
                let seed = format!("{}|{}", c.value("DTSTART").unwrap_or(""), c.value("SUMMARY").unwrap_or(""));
                let uid = format!("import-{:016x}", fnv(&seed));
                self.warn(Some(&uid), "missing_uid", "the event has no UID, one was made from its start and title");
                uid
            }
        };
        let Some(start) = c.prop("DTSTART").and_then(|p| self.prop_time(p)) else {
            self.warn(Some(&uid), "missing_start", "the event has no valid start and was skipped");
            return None;
        };
        let end = match (c.prop("DTEND"), c.value("DURATION").and_then(parse_duration)) {
            (Some(p), _) => self.prop_time(p),
            (None, Some(secs)) => add_seconds(&start, secs),
            _ => None,
        };
        let mut end = coerce_end(&start, end);
        if end.to_utc(Tz::UTC) < start.to_utc(Tz::UTC) {
            self.warn(Some(&uid), "end_before_start", "the event ended before it started, it now ends at its start");
            end = start;
        }

        let rid_prop = c.prop("RECURRENCE-ID");
        if rid_prop.and_then(|p| p.param("RANGE")).is_some_and(|r| r.eq_ignore_ascii_case("THISANDFUTURE")) {
            self.warn(Some(&uid), "range_ignored", "RANGE=THISANDFUTURE is read as a change of one occurrence");
        }
        let rid = rid_prop.and_then(|p| self.prop_time(p));
        let mut rules = c.props("RRULE").map(|p| p.value.trim().trim_start_matches("RRULE:").to_string());
        let mut rrule = rules.next();
        if rules.next().is_some() {
            self.warn(Some(&uid), "extra_rule", "only the first RRULE is used");
        }
        if rid.is_some() && rrule.is_some() {
            rrule = None; // a changed occurrence is one occurrence
        }
        let lists = self.time_list(c, "RDATE", &start, MAX_DATES)
            .and_then(|r| Some((self.time_list(c, "EXDATE", &start, MAX_DATES - r.len())?, r)));
        let Some((exdates, rdates)) = lists else {
            self.warn(Some(&uid), "too_many_dates", format!("the series has more than {MAX_DATES} RDATE and EXDATE values and was skipped"));
            return None;
        };
        let series = Series { start, end, rrule: rrule.clone(), rdates: rdates.clone(), exdates: exdates.clone() };
        if let Err(e) = recur::validate(&series) {
            self.warn(Some(&uid), "unsupported_event", format!("skipped: {e}"));
            return None;
        }

        let upper = |n: &str| c.value(n).map(|v| v.trim().to_ascii_uppercase()).unwrap_or_default();
        let status = match upper("STATUS").as_str() {
            "TENTATIVE" => "tentative",
            "CANCELLED" => "cancelled",
            _ => "confirmed",
        };
        let uri = |n: &str| c.value(n).map(|v| v.trim().replace(['\r', '\n'], "")).filter(|v| !v.is_empty()).map(|v| cut(v, 2000));
        let last_modified = c
            .value("LAST-MODIFIED")
            .or_else(|| c.value("DTSTAMP"))
            .and_then(|v| self.time(v, None, false))
            .and_then(|t| matches!(t, EventTime::Zoned(..)).then(|| instant(&t.to_utc(Tz::UTC))));
        let raw = c.raw.join("\r\n");
        let ev = IcsEvent {
            uid,
            recurrence_id: None,
            title: cut(text("SUMMARY").unwrap_or_default(), 1000),
            location: text("LOCATION").map(|v| cut(v, 1000)),
            notes: cut(text("DESCRIPTION").unwrap_or_default(), 20_000),
            url: uri("URL"),
            conference_url: uri("CONFERENCE").or_else(|| uri("X-GOOGLE-CONFERENCE")).or_else(|| uri("X-MICROSOFT-SKYPETEAMSMEETINGURL")),
            start: start.value(),
            start_tz: start.zone(),
            end: end.value(),
            end_tz: end.zone(),
            rrule,
            rdates: rdates.iter().map(EventTime::value).collect(),
            exdates: exdates.iter().map(EventTime::value).collect(),
            status: status.to_string(),
            transparency: if upper("TRANSP") == "TRANSPARENT" { "free" } else { "busy" }.to_string(),
            color: text("COLOR").map(|v| cut(v, 32)),
            private: matches!(upper("CLASS").as_str(), "PRIVATE" | "CONFIDENTIAL"),
            sequence: c.value("SEQUENCE").and_then(|v| v.trim().parse().ok()).unwrap_or(0),
            last_modified,
            alarms: self.alarms(c, &start, &end),
            raw: (raw.len() <= MAX_RAW_BYTES).then_some(raw),
        };
        Some(Pending { ev, start, rid })
    }

    fn alarms(&mut self, c: &Comp, start: &EventTime, end: &EventTime) -> Vec<IcsAlarm> {
        let length = (end.to_utc(Tz::UTC) - start.to_utc(Tz::UTC)).num_seconds();
        let mut out: Vec<IcsAlarm> = Vec::new();
        for a in c.comps.iter().filter(|a| a.name == "VALARM") {
            let action = a.value("ACTION").map(|v| v.trim().to_ascii_uppercase()).unwrap_or_else(|| "DISPLAY".into());
            if action != "DISPLAY" && action != "AUDIO" {
                continue; // EMAIL and Apple's NONE are not reminders on a device
            }
            let Some(t) = a.prop("TRIGGER") else { continue };
            let absolute = t.param("VALUE").is_some_and(|v| v.eq_ignore_ascii_case("DATE-TIME")) || !t.value.contains(['P', 'p']);
            let alarm = if absolute {
                match self.time(&t.value, None, false) {
                    // Apple writes 1976-04-01 on acknowledged default alarms
                    Some(at @ EventTime::Zoned(..)) if at.naive().date() >= NaiveDate::from_ymd_opt(1990, 1, 1).unwrap() => {
                        IcsAlarm { offset_min: None, at: Some(instant(&at.to_utc(Tz::UTC))) }
                    }
                    _ => continue,
                }
            } else {
                let Some(mut secs) = parse_duration(&t.value) else { continue };
                if t.param("RELATED").is_some_and(|r| r.eq_ignore_ascii_case("END")) {
                    secs += length;
                }
                IcsAlarm { offset_min: Some(secs / 60), at: None }
            };
            if !out.contains(&alarm) && out.len() < MAX_ALARMS {
                out.push(alarm);
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn huge_durations_are_refused_not_panicking() {
        assert_eq!(parse_duration("P9999999999999D"), None);
        assert_eq!(parse_duration("P99999999999999999999D"), None);
        assert_eq!(parse_duration("P36600D"), Some(36_600 * 86_400));
        let ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nDTSTART:20261220T100000Z\r\nDURATION:P9999999999999D\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
        let p = parse(ics).unwrap();
        assert_eq!(p.events.len(), 1);
        assert_eq!(p.events[0].end, p.events[0].start);
        let late = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:b\r\nDTSTART;VALUE=DATE:99991230\r\nDURATION:P36000D\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
        assert!(parse(late).is_ok());
    }

    #[test]
    fn many_exdates_stop_at_the_limit_quickly() {
        let dates: Vec<String> = (0..60_000).map(|i| (chrono::NaiveDate::from_ymd_opt(1000, 1, 1).unwrap() + chrono::Duration::days(i)).format("%Y%m%d").to_string()).collect();
        let ics = format!("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nDTSTART;VALUE=DATE:20261220\r\nRRULE:FREQ=DAILY\r\nEXDATE;VALUE=DATE:{}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n", dates.join(","));
        let t = std::time::Instant::now();
        let p = parse(&ics).unwrap();
        assert!(t.elapsed() < std::time::Duration::from_millis(500), "{:?}", t.elapsed());
        assert!(p.events.is_empty());
        assert!(p.warnings.iter().any(|w| w.code == "too_many_dates"));
        // exactly at the limit is still read, duplicates count once
        let ok = format!("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nDTSTART;VALUE=DATE:20261220\r\nRRULE:FREQ=DAILY\r\nEXDATE;VALUE=DATE:{},{}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n", dates[..2000].join(","), dates[0]);
        assert_eq!(parse(&ok).unwrap().events[0].exdates.len(), 2000);
    }

    #[test]
    fn durations() {
        assert_eq!(parse_duration("-PT15M"), Some(-900));
        assert_eq!(parse_duration("P1DT2H"), Some(93_600));
        assert_eq!(parse_duration("P2W"), Some(1_209_600));
        assert_eq!(parse_duration("PT"), None);
        assert_eq!(parse_duration("P1H"), None);
        assert_eq!(parse_duration("15M"), None);
    }
}
