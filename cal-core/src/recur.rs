//! Expanding a series into occurrences (D-090). A series is a master event with RRULE, RDATE and EXDATE;
//! a changed occurrence is a separate override row matched by its recurrence id. Devices sync masters and
//! overrides and expand only the visible range.

use chrono::{DateTime, Duration, NaiveDate, NaiveDateTime, NaiveTime, TimeZone, Utc};
use chrono_tz::Tz;
use rrule::{Frequency, RRule, Unvalidated};

use crate::time::{local_in, resolve, EventTime};
use crate::Error;

/// Hard cap of generated instances per call, whatever the caller asks for (a broken rule cannot hang a client).
pub const MAX_INSTANCES: usize = 5000;
/// Years from its start that `bounds` walks a finite series; a longer one counts as endless.
const BOUNDS_YEARS: i64 = 100;
/// Floating and all-day times have no zone: the server bounds them as if any zone on Earth (±14 h).
pub const FLOATING_MARGIN_H: i64 = 14;

#[derive(Debug, Clone)]
pub struct Series {
    pub start: EventTime,
    pub end: EventTime,
    pub rrule: Option<String>,
    pub rdates: Vec<EventTime>,
    pub exdates: Vec<EventTime>,
}

#[derive(Debug, Clone)]
pub struct Override {
    pub id: String,
    pub recurrence_id: EventTime,
    pub start: EventTime,
    pub end: EventTime,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Occurrence {
    /// The original start of this occurrence in the series, the key of an override.
    pub recurrence_id: EventTime,
    pub start: EventTime,
    pub end: EventTime,
    pub start_utc: DateTime<Utc>,
    pub end_utc: DateTime<Utc>,
    /// Id of the override row that replaced the generated occurrence.
    pub override_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Span {
    Days(i64),
    Seconds(i64),
}

fn span(start: &EventTime, end: &EventTime, viewer: Tz) -> Result<Span, Error> {
    let s = match (start, end) {
        (EventTime::Date(a), EventTime::Date(b)) => Span::Days((*b - *a).num_days()),
        (EventTime::Date(_), _) | (_, EventTime::Date(_)) => {
            return Err(Error::InvalidEvent("start and end must both be dates or both times".into()))
        }
        (EventTime::Floating(a), EventTime::Floating(b)) => Span::Seconds((*b - *a).num_seconds()),
        (EventTime::Floating(_), _) | (_, EventTime::Floating(_)) => {
            return Err(Error::InvalidEvent("a floating start needs a floating end".into()))
        }
        // RFC 5545 3.8.5.3: the exact duration DTEND - DTSTART applies to every occurrence
        _ => Span::Seconds((end.to_utc(viewer) - start.to_utc(viewer)).num_seconds()),
    };
    match s {
        Span::Days(d) | Span::Seconds(d) if d < 0 => Err(Error::InvalidEvent("the event ends before it starts".into())),
        _ => Ok(s),
    }
}

/// End of an occurrence that starts at `start`, keeping the kind and zone of the master's end.
fn end_for(start: &EventTime, master_end: &EventTime, sp: Span, viewer: Tz) -> EventTime {
    match (sp, start) {
        (Span::Days(d), EventTime::Date(s)) => EventTime::Date(*s + Duration::days(d)),
        (Span::Seconds(s), EventTime::Floating(dt)) => EventTime::Floating(*dt + Duration::seconds(s)),
        (Span::Seconds(s), _) => {
            let utc = start.to_utc(viewer) + Duration::seconds(s);
            match master_end {
                EventTime::Zoned(_, tz) => EventTime::Zoned(local_in(*tz, utc), *tz),
                _ => master_end.with_naive(local_in(viewer, utc)),
            }
        }
        _ => *master_end,
    }
}

/// Same occurrence? Zoned times compare as instants (an EXDATE may be written in another zone),
/// a date matches every time on that date.
fn same_slot(a: &EventTime, b: &EventTime) -> bool {
    match (a, b) {
        (EventTime::Date(x), y) | (y, EventTime::Date(x)) => y.naive().date() == *x,
        (EventTime::Zoned(..), EventTime::Zoned(..)) => a.to_utc(Tz::UTC) == b.to_utc(Tz::UTC),
        _ => a.naive() == b.naive(),
    }
}

// ---- RRULE ------------------------------------------------------------------------------------------

/// The zone the rule is evaluated in. Dates and floating times run in a naive "UTC" and are placed later.
fn rule_zone(start: &EventTime) -> rrule::Tz {
    match start {
        EventTime::Zoned(_, tz) => rrule::Tz::Tz(*tz),
        _ => rrule::Tz::UTC,
    }
}

fn rule_dt(t: &EventTime) -> DateTime<rrule::Tz> {
    let z = rule_zone(t);
    match t {
        EventTime::Zoned(dt, tz) => resolve(*tz, *dt).with_timezone(&z),
        _ => z.from_utc_datetime(&t.naive()),
    }
}

/// UNTIL as found in the wild: a date, a local time, or UTC. RFC 5545 wants UTC for a zoned start and the
/// start's own form otherwise; imports often break that, so it is rewritten here instead of rejected.
pub(crate) fn normalize_until(rule: &str, start: &EventTime) -> Result<String, Error> {
    let mut parts: Vec<String> = Vec::new();
    for p in rule.trim().trim_start_matches("RRULE:").split(';').filter(|p| !p.is_empty()) {
        let Some(v) = p.strip_prefix("UNTIL=") else {
            parts.push(p.to_string());
            continue;
        };
        let bad = || Error::InvalidRule(format!("UNTIL={v}"));
        let local = if v.len() == 8 {
            // inclusive: a date UNTIL keeps every occurrence on that date
            NaiveDate::parse_from_str(v, "%Y%m%d").map_err(|_| bad())?.and_time(NaiveTime::from_hms_opt(23, 59, 59).unwrap())
        } else {
            NaiveDateTime::parse_from_str(v.trim_end_matches('Z'), "%Y%m%dT%H%M%S").map_err(|_| bad())?
        };
        let utc = match (v.ends_with('Z'), start) {
            (true, EventTime::Zoned(..)) => Utc.from_utc_datetime(&local),
            (false, EventTime::Zoned(_, tz)) => resolve(*tz, local),
            // naive rule space: UTC form of the local time, as the start is placed there too
            (_, _) => Utc.from_utc_datetime(&local),
        };
        parts.push(format!("UNTIL={}", utc.format("%Y%m%dT%H%M%SZ")));
    }
    Ok(parts.join(";"))
}

pub fn parse_rule(rule: &str, start: &EventTime) -> Result<RRule, Error> {
    let s = normalize_until(rule, start)?;
    let r: RRule<Unvalidated> = crate::rule::parse(&s).map_err(Error::InvalidRule)?;
    // clients never create these, and they make a rule explode into millions of instances
    if matches!(r.get_freq(), Frequency::Secondly | Frequency::Minutely) {
        return Err(Error::InvalidRule("FREQ below HOURLY is not supported".into()));
    }
    r.validate(rule_dt(start)).map_err(|e| Error::InvalidRule(e.to_string()))
}

/// Checks a rule against its start; what the server runs on push.
pub fn validate(series: &Series) -> Result<(), Error> {
    span(&series.start, &series.end, Tz::UTC)?;
    if let Some(r) = &series.rrule {
        parse_rule(r, &series.start)?;
    }
    for t in series.rdates.iter().chain(series.exdates.iter()) {
        if t.is_date() != series.start.is_date() && !t.is_date() {
            return Err(Error::InvalidEvent("RDATE/EXDATE must match the start's kind".into()));
        }
    }
    Ok(())
}

/// Generated starts (rule + RDATE − EXDATE) between two local bounds of the rule space, sorted, deduplicated.
fn starts(series: &Series, after: DateTime<rrule::Tz>, before: DateTime<rrule::Tz>, cap: usize) -> Result<(Vec<EventTime>, bool), Error> {
    let mut out: Vec<EventTime> = Vec::new();
    let mut truncated = false;
    match &series.rrule {
        Some(r) => {
            let rule = parse_rule(r, &series.start)?;
            let set = rrule::RRuleSet::new(rule_dt(&series.start)).rrule(rule).after(after).before(before);
            let res = set.all(cap.min(u16::MAX as usize) as u16);
            truncated = res.limited;
            out.extend(res.dates.into_iter().map(|d| series.start.with_naive(d.naive_local())));
        }
        None => {
            let d = rule_dt(&series.start);
            if d >= after && d <= before {
                out.push(series.start);
            }
        }
    }
    for rd in &series.rdates {
        let d = rule_dt(rd);
        if d >= after && d <= before {
            out.push(*rd);
        }
    }
    out.retain(|s| !series.exdates.iter().any(|x| same_slot(s, x)));
    out.sort_by_key(rule_dt);
    out.dedup_by(|a, b| same_slot(a, b));
    Ok((out, truncated))
}

fn overlaps(start: DateTime<Utc>, end: DateTime<Utc>, from: DateTime<Utc>, to: DateTime<Utc>) -> bool {
    start < to && (end > from || (start == end && start >= from))
}

pub struct Expanded {
    pub occurrences: Vec<Occurrence>,
    /// The range held more than `limit` occurrences; the caller asks again with a smaller range.
    pub truncated: bool,
}

/// Occurrences that overlap `[from, to)`, sorted by start. Overrides replace the generated occurrence with
/// the same recurrence id and show where they were moved to; one whose occurrence no longer exists in the
/// rule still shows (as Google and Apple do). `viewer` is the device zone for dates and floating times.
pub fn expand(series: &Series, overrides: &[Override], from: DateTime<Utc>, to: DateTime<Utc>, viewer: Tz, limit: usize) -> Result<Expanded, Error> {
    let limit = limit.clamp(1, MAX_INSTANCES);
    let sp = span(&series.start, &series.end, viewer)?;
    let dur = match sp {
        Span::Days(d) => Duration::days(d),
        Span::Seconds(s) => Duration::seconds(s),
    };
    // bounds in the rule space, widened so an occurrence that started before `from` and still runs is found
    let z = rule_zone(&series.start);
    let (after, before) = match series.start {
        EventTime::Zoned(..) => ((from - dur - Duration::seconds(1)).with_timezone(&z), (to + Duration::seconds(1)).with_timezone(&z)),
        _ => {
            let m = Duration::hours(FLOATING_MARGIN_H + 1);
            (z.from_utc_datetime(&(local_in(viewer, from) - dur - m)), z.from_utc_datetime(&(local_in(viewer, to) + m)))
        }
    };
    let (gen, mut truncated) = starts(series, after, before, limit + 1)?;

    let mut occ: Vec<Occurrence> = Vec::new();
    for s in gen {
        if overrides.iter().any(|o| same_slot(&o.recurrence_id, &s)) {
            continue;
        }
        let e = end_for(&s, &series.end, sp, viewer);
        let (su, eu) = (s.to_utc(viewer), e.to_utc(viewer));
        if overlaps(su, eu, from, to) {
            occ.push(Occurrence { recurrence_id: s, start: s, end: e, start_utc: su, end_utc: eu, override_id: None });
        }
    }
    for o in overrides {
        // an override cancelled by EXDATE on the master stays hidden
        if series.exdates.iter().any(|x| same_slot(x, &o.recurrence_id)) {
            continue;
        }
        let (su, eu) = (o.start.to_utc(viewer), o.end.to_utc(viewer));
        if overlaps(su, eu, from, to) {
            occ.push(Occurrence { recurrence_id: o.recurrence_id, start: o.start, end: o.end, start_utc: su, end_utc: eu, override_id: Some(o.id.clone()) });
        }
    }
    occ.sort_by(|a, b| a.start_utc.cmp(&b.start_utc).then(a.end_utc.cmp(&b.end_utc)));
    if occ.len() > limit {
        occ.truncate(limit);
        truncated = true;
    }
    Ok(Expanded { occurrences: occ, truncated })
}

/// What the server stores for range queries: the first start and the last end of the whole series
/// (`None` when it never ends). Dates and floating times are widened by ±14 h, true in every zone.
#[derive(Debug, Clone, PartialEq)]
pub struct Bounds {
    pub start_utc: DateTime<Utc>,
    pub end_utc: Option<DateTime<Utc>>,
}

pub fn bounds(series: &Series) -> Result<Bounds, Error> {
    let zoned = matches!(series.start, EventTime::Zoned(..));
    let m = if zoned { Duration::zero() } else { Duration::hours(FLOATING_MARGIN_H) };
    let sp = span(&series.start, &series.end, Tz::UTC)?;
    let z = rule_zone(&series.start);
    let lo = z.from_utc_datetime(&NaiveDate::from_ymd_opt(1, 1, 1).unwrap().and_time(NaiveTime::MIN));
    let hi = z.from_utc_datetime(&NaiveDate::from_ymd_opt(9999, 12, 31).unwrap().and_time(NaiveTime::MIN));
    let rule = series.rrule.as_deref().map(|r| parse_rule(r, &series.start)).transpose()?;
    let infinite = rule.as_ref().is_some_and(|r| r.get_count().is_none() && r.get_until().is_none());
    // a finite series is walked to its end, but at most BOUNDS_YEARS: a sparse rule could otherwise make the
    // walk scan thousands of years. One that may go on after that counts as endless (only widens the query).
    let first = rule_dt(&series.start);
    let (all, truncated) = if infinite {
        (starts(series, first, first + Duration::days(366 * 5), 1)?.0, true)
    } else {
        let until = (first + Duration::days(366 * BOUNDS_YEARS)).min(hi);
        let (all, limited) = starts(series, lo, until, MAX_INSTANCES * 4)?;
        let beyond = until < hi
            && (series.rdates.iter().any(|d| rule_dt(d) > until)
                || rule.as_ref().is_some_and(|r| match (r.get_until(), r.get_count()) {
                    (Some(u), _) => *u > until,
                    (None, Some(c)) => {
                        let walked = rrule::RRuleSet::new(first).rrule(r.clone()).before(until).all(u16::MAX).dates.len();
                        walked < c as usize
                    }
                    _ => false,
                }));
        (all, limited || beyond)
    };
    let first = all.iter().map(|s| s.to_utc(Tz::UTC)).min().unwrap_or_else(|| series.start.to_utc(Tz::UTC));
    let first = first.min(series.start.to_utc(Tz::UTC));
    let end = if truncated {
        None
    } else {
        all.iter().map(|s| end_for(s, &series.end, sp, Tz::UTC).to_utc(Tz::UTC)).max()
            .or_else(|| Some(series.end.to_utc(Tz::UTC)))
            .map(|e| e + m)
    };
    Ok(Bounds { start_utc: first - m, end_utc: end })
}
