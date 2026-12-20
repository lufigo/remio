//! The `.ics` corpus: files in `tests/ics/` written like real exporters write them (Google, Outlook, Apple
//! and broken ones). Each `<name>.json` lists what the reader must produce; objects are compared by the keys
//! they list, arrays element by element. Every file must also survive a write and a second read unchanged.

use std::fs;
use std::path::Path;

use cal_core::ical::{self, IcsEvent, WriteIn};
use serde_json::Value;

fn contains(want: &Value, got: &Value, path: &str) -> Result<(), String> {
    match (want, got) {
        (Value::Object(w), Value::Object(g)) => {
            for (k, v) in w {
                contains(v, g.get(k).unwrap_or(&Value::Null), &format!("{path}.{k}"))?;
            }
            Ok(())
        }
        (Value::Array(w), Value::Array(g)) => {
            if w.len() != g.len() {
                return Err(format!("{path}: {} items expected, got {}: {}", w.len(), g.len(), serde_json::to_string_pretty(got).unwrap()));
            }
            w.iter().zip(g).enumerate().try_for_each(|(i, (a, b))| contains(a, b, &format!("{path}[{i}]")))
        }
        _ if want == got => Ok(()),
        _ => Err(format!("{path}: expected {want}, got {got}")),
    }
}

fn corpus() -> Vec<(String, String)> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/ics");
    let mut files: Vec<_> = fs::read_dir(&dir).unwrap().filter_map(|e| e.ok()).map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "ics")).collect();
    files.sort();
    files.into_iter().map(|p| (p.file_stem().unwrap().to_string_lossy().to_string(), fs::read_to_string(&p).unwrap())).collect()
}

#[test]
fn reads_the_corpus() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/ics");
    let mut failures = Vec::new();
    for (name, text) in corpus() {
        let got = serde_json::to_value(ical::parse(&text).unwrap()).unwrap();
        let want: Value = serde_json::from_str(&fs::read_to_string(dir.join(format!("{name}.json"))).unwrap()).unwrap();
        if let Err(e) = contains(&want, &got, &name) {
            failures.push(e);
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n\n"));
}

fn comparable(mut e: IcsEvent, original: &IcsEvent) -> IcsEvent {
    e.raw = None;
    // an event without LAST-MODIFIED and DTSTAMP gets the export's DTSTAMP
    if original.last_modified.is_none() {
        e.last_modified = None;
    }
    e
}

#[test]
fn survives_a_write_and_a_second_read() {
    for (name, text) in corpus() {
        let first = ical::parse(&text).unwrap();
        let out = ical::write(&WriteIn { name: first.name.clone(), now: "2026-12-20T10:00:00Z".into(), events: first.events.clone(), ..Default::default() })
            .unwrap_or_else(|e| panic!("{name}: {e}"));
        for line in out.split_terminator("\r\n") {
            assert!(line.len() <= 75, "{name}: line of {} octets", line.len());
            assert!(!line.contains('\n'), "{name}: bare LF");
        }
        assert!(out.ends_with("END:VCALENDAR\r\n"));
        let second = ical::parse(&out).unwrap();
        // only what the source itself lacked may be reported again (a changed occurrence without its series)
        let new: Vec<_> = second.warnings.iter().filter(|w| w.code != "orphan_override").collect();
        assert!(new.is_empty(), "{name}: {new:?}\n{out}");
        assert_eq!(second.name, first.name);
        assert_eq!(second.events.len(), first.events.len(), "{name}");
        for (a, b) in first.events.iter().zip(second.events) {
            assert_eq!(comparable(b, a), comparable(a.clone(), a), "{name}\n{out}");
        }
    }
}

#[test]
fn exports_a_vtimezone_per_zone_and_rfc_until() {
    let ev = |uid: &str, start: &str, tz: Option<&str>, rrule: Option<&str>| IcsEvent {
        uid: uid.into(),
        start: start.into(),
        start_tz: tz.map(Into::into),
        end: start.into(),
        end_tz: tz.map(Into::into),
        rrule: rrule.map(Into::into),
        ..Default::default()
    };
    let out = ical::write(&WriteIn {
        name: Some("Práce; tým, 2026".into()),
        color: Some("blue".into()),
        refresh_min: Some(60),
        now: "2026-12-20T10:00:00Z".into(),
        events: vec![
            ev("a", "2026-01-05T09:00:00", Some("Europe/Prague"), Some("FREQ=WEEKLY;UNTIL=20260302T090000")),
            ev("b", "2026-01-06T09:00:00", Some("Europe/Prague"), None),
            ev("c", "2026-01-07T09:00:00", Some("America/New_York"), None),
            ev("d", "2026-01-08T09:00:00", Some("UTC"), None),
        ],
        ..Default::default()
    })
    .unwrap();
    assert_eq!(out.matches("BEGIN:VTIMEZONE").count(), 2, "{out}");
    assert!(out.contains("TZID:America/New_York"));
    assert!(out.contains("X-WR-CALNAME:Práce\\; tým\\, 2026"));
    assert!(out.contains("COLOR:blue"));
    assert!(out.contains("REFRESH-INTERVAL;VALUE=DURATION:PT1H"));
    assert!(out.contains("RRULE:FREQ=WEEKLY;UNTIL=20260302T080000Z"));
    assert!(out.contains("DTSTART:20260108T090000Z"));
    // a bad time is an error naming the event, not a broken file
    let bad = ical::write(&WriteIn { now: "2026-12-20T10:00:00Z".into(), events: vec![ev("x", "2026-13-01T09:00:00", None, None)], ..Default::default() });
    assert!(bad.unwrap_err().to_string().contains("x:"));
}

#[test]
fn refuses_what_is_not_icalendar() {
    assert_eq!(ical::parse("hello").unwrap_err().code(), "invalid_input");
    assert_eq!(ical::parse("").unwrap_err().code(), "invalid_input");
}
