//! Events to `.ics` for the export link and for sharing a file. Output is plain RFC 5545: CRLF, folded
//! lines, a VTIMEZONE for every zone, UNTIL in the form RFC 5545 asks for, and RFC 7986 NAME, COLOR and
//! CONFERENCE next to the X- properties older clients read.

use std::collections::{BTreeMap, HashMap};

use chrono::{DateTime, Datelike, NaiveDateTime, Utc};
use chrono_tz::Tz;

use super::lines::{escape, fold, parse_line, unfold};
use super::zones::vtimezone;
use super::{IcsEvent, WriteIn};
use crate::recur::{normalize_until, parse_rule};
use crate::time::EventTime;
use crate::Error;

const UTC_NAMES: &[&str] = &["UTC", "Etc/UTC", "Etc/UCT", "Etc/Universal", "Etc/Zulu", "Etc/GMT", "GMT", "UCT", "Universal", "Zulu"];

fn is_utc(tz: &Tz) -> bool {
    UTC_NAMES.contains(&tz.name())
}

fn stamp(dt: &NaiveDateTime) -> String {
    dt.format("%Y%m%dT%H%M%S").to_string()
}

fn time_prop(name: &str, t: &EventTime) -> String {
    match t {
        EventTime::Date(d) => format!("{name};VALUE=DATE:{}", d.format("%Y%m%d")),
        EventTime::Floating(dt) => format!("{name}:{}", stamp(dt)),
        EventTime::Zoned(dt, tz) if is_utc(tz) => format!("{name}:{}Z", stamp(dt)),
        EventTime::Zoned(dt, tz) => format!("{name};TZID={}:{}", tz.name(), stamp(dt)),
    }
}

/// UNTIL in the form RFC 5545 3.3.10 wants: UTC for a zoned start, a date for a date, local for floating.
fn rule_for_ics(rule: &str, start: &EventTime) -> Result<String, Error> {
    parse_rule(rule, start)?;
    let utc_form = normalize_until(rule, start)?;
    Ok(utc_form
        .split(';')
        .map(|p| match (p.strip_prefix("UNTIL="), start) {
            (Some(v), EventTime::Date(_)) => format!("UNTIL={}", &v[..8]),
            (Some(v), EventTime::Floating(_)) => format!("UNTIL={}", v.trim_end_matches('Z')),
            _ => p.to_string(),
        })
        .collect::<Vec<_>>()
        .join(";"))
}

fn fmt_duration(min: i64) -> String {
    let sign = if min < 0 { "-" } else { "" };
    let m = min.abs();
    match m {
        0 => "PT0S".to_string(),
        _ if m % 1440 == 0 => format!("{sign}P{}D", m / 1440),
        _ if m % 60 == 0 => format!("{sign}PT{}H", m / 60),
        _ => format!("{sign}PT{m}M"),
    }
}

/// A value that is not TEXT must not break the line structure.
fn plain(v: &str) -> String {
    v.replace(['\r', '\n'], "")
}

struct Times {
    start: EventTime,
    end: EventTime,
}

fn times(e: &IcsEvent) -> Result<Times, Error> {
    let bad = |err: Error| Error::InvalidEvent(format!("{}: {err}", e.uid));
    Ok(Times {
        start: EventTime::parse(&e.start, e.start_tz.as_deref()).map_err(bad)?,
        end: EventTime::parse(&e.end, e.end_tz.as_deref()).map_err(bad)?,
    })
}

/// A value in the master's form, like the API takes RDATE, EXDATE and recurrence ids.
fn in_form(v: &str, master: &EventTime) -> Result<EventTime, Error> {
    let zone = if v.len() == 10 { None } else { master.zone() };
    EventTime::parse(v, zone.as_deref())
}

/// Years after `now` that a VTIMEZONE lists change by change; later years follow its yearly rules.
const ZONE_YEARS_AHEAD: i32 = 5;
/// Zones written out as VTIMEZONE; any further zone is left to the client by its IANA TZID.
const MAX_VTIMEZONES: usize = 50;

pub fn write(w: &WriteIn) -> Result<String, Error> {
    let now: DateTime<Utc> = DateTime::parse_from_rfc3339(&w.now)
        .map_err(|_| Error::InvalidInput(format!("now {}", w.now)))?
        .with_timezone(&Utc);
    let parsed: Vec<Times> = w.events.iter().map(times).collect::<Result<_, _>>()?;
    let masters: HashMap<&str, EventTime> =
        w.events.iter().zip(&parsed).filter(|(e, _)| e.recurrence_id.is_none()).map(|(e, t)| (e.uid.as_str(), t.start)).collect();

    // zones and the years they must cover: from the earliest event, up to a few years ahead; the yearly rules
    // of the last year cover everything later, so a far-future event costs nothing more (D-100)
    let horizon = now.year() + ZONE_YEARS_AHEAD;
    let mut zones: BTreeMap<String, (Tz, i32, i32)> = BTreeMap::new();
    for t in &parsed {
        for x in [&t.start, &t.end] {
            if let EventTime::Zoned(dt, tz) = x {
                if !is_utc(tz) && (zones.len() < MAX_VTIMEZONES || zones.contains_key(tz.name())) {
                    let e = zones.entry(tz.name().to_string()).or_insert((*tz, dt.year(), now.year()));
                    e.1 = e.1.min(dt.year());
                    e.2 = e.2.max(dt.year().min(horizon));
                }
            }
        }
    }

    let mut lines: Vec<String> = vec![
        "BEGIN:VCALENDAR".into(),
        "VERSION:2.0".into(),
        "PRODID:-//remio//Calendar//EN".into(),
        "CALSCALE:GREGORIAN".into(),
    ];
    if !w.object {
        lines.push("METHOD:PUBLISH".into());
    }
    if let Some(n) = w.name.as_deref().filter(|n| !n.trim().is_empty()) {
        lines.push(format!("X-WR-CALNAME:{}", escape(n)));
        lines.push(format!("NAME:{}", escape(n)));
    }
    if let Some(c) = w.color.as_deref().filter(|c| !c.is_empty() && c.chars().all(|c| c.is_ascii_alphabetic())) {
        lines.push(format!("COLOR:{c}"));
    }
    if let Some(tz) = w.timezone.as_deref().and_then(|z| z.parse::<Tz>().ok()) {
        lines.push(format!("X-WR-TIMEZONE:{}", tz.name()));
    }
    if let Some(m) = w.refresh_min.filter(|m| *m > 0) {
        lines.push(format!("REFRESH-INTERVAL;VALUE=DURATION:{}", fmt_duration(m as i64)));
        lines.push(format!("X-PUBLISHED-TTL:{}", fmt_duration(m as i64)));
    }
    for (tz, from, to) in zones.values() {
        lines.extend(vtimezone(*tz, *from, *to));
    }

    let dtstamp = format!("DTSTAMP:{}", now.format("%Y%m%dT%H%M%SZ"));
    for (e, t) in w.events.iter().zip(&parsed) {
        let master = masters.get(e.uid.as_str()).copied().unwrap_or(t.start);
        let bad = |err: Error| Error::InvalidEvent(format!("{}: {err}", e.uid));
        lines.push("BEGIN:VEVENT".into());
        lines.push(format!("UID:{}", escape(&e.uid)));
        lines.push(dtstamp.clone());
        lines.push(time_prop("DTSTART", &t.start));
        lines.push(time_prop("DTEND", &t.end));
        if let Some(r) = e.rrule.as_deref().filter(|r| !r.trim().is_empty()) {
            lines.push(format!("RRULE:{}", rule_for_ics(r.trim(), &t.start).map_err(bad)?));
        }
        for v in &e.rdates {
            lines.push(time_prop("RDATE", &in_form(v, &t.start).map_err(bad)?));
        }
        for v in &e.exdates {
            lines.push(time_prop("EXDATE", &in_form(v, &t.start).map_err(bad)?));
        }
        if let Some(rid) = &e.recurrence_id {
            lines.push(time_prop("RECURRENCE-ID", &in_form(rid, &master).map_err(bad)?));
        }
        lines.push(format!("SUMMARY:{}", escape(&e.title)));
        if let Some(l) = e.location.as_deref().filter(|l| !l.is_empty()) {
            lines.push(format!("LOCATION:{}", escape(l)));
        }
        if !e.notes.is_empty() {
            lines.push(format!("DESCRIPTION:{}", escape(&e.notes)));
        }
        if let Some(u) = e.url.as_deref().filter(|u| !u.is_empty()) {
            lines.push(format!("URL:{}", plain(u)));
        }
        if let Some(u) = e.conference_url.as_deref().filter(|u| !u.is_empty()) {
            lines.push(format!("CONFERENCE;VALUE=URI;FEATURE=VIDEO:{}", plain(u)));
        }
        let status = match e.status.as_str() {
            "tentative" => "TENTATIVE",
            "cancelled" => "CANCELLED",
            _ => "CONFIRMED",
        };
        lines.push(format!("STATUS:{status}"));
        lines.push(format!("TRANSP:{}", if e.transparency == "free" { "TRANSPARENT" } else { "OPAQUE" }));
        if e.private {
            lines.push("CLASS:PRIVATE".into());
        }
        if let Some(c) = e.color.as_deref().filter(|c| !c.is_empty() && c.chars().all(|c| c.is_ascii_alphabetic())) {
            lines.push(format!("COLOR:{c}"));
        }
        if e.sequence > 0 {
            lines.push(format!("SEQUENCE:{}", e.sequence));
        }
        if let Some(m) = e.last_modified.as_deref().and_then(|m| DateTime::parse_from_rfc3339(m).ok()) {
            lines.push(format!("LAST-MODIFIED:{}", m.with_timezone(&Utc).format("%Y%m%dT%H%M%SZ")));
        }
        for a in &e.alarms {
            let trigger = match (&a.offset_min, &a.at) {
                (Some(m), _) => format!("TRIGGER:{}", fmt_duration(*m)),
                (None, Some(at)) => match DateTime::parse_from_rfc3339(at) {
                    Ok(at) => format!("TRIGGER;VALUE=DATE-TIME:{}", at.with_timezone(&Utc).format("%Y%m%dT%H%M%SZ")),
                    Err(_) => continue,
                },
                (None, None) => continue,
            };
            lines.push("BEGIN:VALARM".into());
            lines.push("ACTION:DISPLAY".into());
            lines.push(format!("DESCRIPTION:{}", escape(if e.title.is_empty() { "Reminder" } else { &e.title })));
            lines.push(trigger);
            lines.push("END:VALARM".into());
        }
        if w.object {
            if let Some(raw) = e.raw.as_deref() {
                lines.extend(kept_lines(raw, e));
            }
        }
        lines.push("END:VEVENT".into());
    }
    lines.push("END:VCALENDAR".into());

    let mut out = String::with_capacity(lines.iter().map(|l| l.len() + 4).sum());
    for l in &lines {
        fold(l, &mut out);
    }
    Ok(out)
}

/// Properties of a VEVENT that `write` produces from the event's fields; everything else in `raw` is kept.
const MANAGED: &[&str] = &[
    "UID", "DTSTAMP", "DTSTART", "DTEND", "DURATION", "RRULE", "RDATE", "EXDATE", "EXRULE", "RECURRENCE-ID", "SUMMARY",
    "LOCATION", "DESCRIPTION", "URL", "CONFERENCE", "X-GOOGLE-CONFERENCE", "X-MICROSOFT-SKYPETEAMSMEETINGURL", "STATUS",
    "TRANSP", "CLASS", "COLOR",
];

/// The lines of an original VEVENT that remio does not model, in their order: unknown properties and whole
/// subcomponents (VALARM and the like). SEQUENCE and LAST-MODIFIED stay unless the event sets its own.
fn kept_lines(raw: &str, e: &crate::ical::IcsEvent) -> Vec<String> {
    let mut out = Vec::new();
    let mut depth = 0usize; // 1 inside the VEVENT, more inside a subcomponent
    for line in unfold(raw) {
        let Some(p) = parse_line(&line) else { continue };
        match p.name.as_str() {
            "BEGIN" => {
                depth += 1;
                if depth > 1 {
                    out.push(line);
                }
            }
            "END" => {
                if depth > 1 {
                    out.push(line);
                }
                depth = depth.saturating_sub(1);
            }
            _ if depth > 1 => out.push(line),
            n if depth == 1 => {
                let own = MANAGED.contains(&n)
                    || (n == "SEQUENCE" && e.sequence > 0)
                    || (n == "LAST-MODIFIED" && e.last_modified.is_some());
                if !own {
                    out.push(line);
                }
            }
            _ => {}
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_object_keeps_what_remio_does_not_model() {
        let raw = "BEGIN:VEVENT\r\nUID:a@x\r\nDTSTART:20270105T090000Z\r\nSUMMARY:Old\r\nORGANIZER;CN=\"Eva\":mailto:eva@example.org\r\n\
            ATTENDEE;PARTSTAT=ACCEPTED:mailto:jan@example.org\r\nX-CUSTOM:1\r\nSEQUENCE:3\r\nBEGIN:VALARM\r\nACTION:DISPLAY\r\n\
            TRIGGER:-PT5M\r\nEND:VALARM\r\nEND:VEVENT";
        let ev = crate::ical::IcsEvent {
            uid: "a@x".into(), title: "New".into(), start: "2027-01-05T09:00:00".into(), start_tz: Some("UTC".into()),
            end: "2027-01-05T10:00:00".into(), end_tz: Some("UTC".into()), status: "confirmed".into(), transparency: "busy".into(),
            raw: Some(raw.into()), ..Default::default()
        };
        let w = |object| WriteIn { now: "2027-01-01T00:00:00Z".into(), events: vec![ev.clone()], object, ..Default::default() };
        let out = write(&w(true)).unwrap();
        assert!(!out.contains("METHOD:"));
        assert!(out.contains("SUMMARY:New\r\n"));
        assert!(!out.contains("SUMMARY:Old"));
        for kept in ["ORGANIZER;CN=\"Eva\":mailto:eva@example.org", "ATTENDEE;PARTSTAT=ACCEPTED:mailto:jan@example.org", "X-CUSTOM:1", "SEQUENCE:3", "TRIGGER:-PT5M"] {
            assert!(out.contains(kept), "{kept} missing in {out}");
        }
        assert_eq!(out.matches("BEGIN:VEVENT").count(), 1);
        // read back: the same event
        let back = crate::ical::parse(&out).unwrap();
        assert_eq!(back.events.len(), 1);
        assert_eq!(back.events[0].title, "New");
        // an export never carries the original
        let feed = write(&w(false)).unwrap();
        assert!(feed.contains("METHOD:PUBLISH") && !feed.contains("ATTENDEE"));
    }

    #[test]
    fn until_follows_the_start() {
        let z = EventTime::parse("2026-01-05T09:00:00", Some("Europe/Prague")).unwrap();
        assert_eq!(rule_for_ics("FREQ=WEEKLY;UNTIL=20260302T090000", &z).unwrap(), "FREQ=WEEKLY;UNTIL=20260302T080000Z");
        let d = EventTime::parse("2026-01-05", None).unwrap();
        assert_eq!(rule_for_ics("FREQ=DAILY;UNTIL=20260110T235959Z", &d).unwrap(), "FREQ=DAILY;UNTIL=20260110");
        let f = EventTime::parse("2026-01-05T09:00:00", None).unwrap();
        assert_eq!(rule_for_ics("FREQ=DAILY;UNTIL=20260110T090000", &f).unwrap(), "FREQ=DAILY;UNTIL=20260110T090000");
        assert!(rule_for_ics("FREQ=MINUTELY", &z).is_err());
    }

    #[test]
    fn durations() {
        assert_eq!(fmt_duration(-15), "-PT15M");
        assert_eq!(fmt_duration(-120), "-PT2H");
        assert_eq!(fmt_duration(-900), "-PT15H");
        assert_eq!(fmt_duration(-1440), "-P1D");
        assert_eq!(fmt_duration(0), "PT0S");
    }
}
