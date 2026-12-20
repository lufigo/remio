//! Time zones in iCalendar. Reading: a TZID is an IANA name, a name with a vendor prefix
//! (`/mozilla.org/…/Europe/Prague`), a Windows name from Outlook, or anything with its own VTIMEZONE,
//! which is then matched to an IANA zone with the same offsets. Writing: a VTIMEZONE for every IANA zone
//! used, with explicit transitions and a yearly rule for the future when the zone has one.

use chrono::{DateTime, Datelike, Duration, NaiveDate, NaiveDateTime, Offset, TimeZone, Utc, Weekday};
use chrono_tz::{OffsetComponents, OffsetName, Tz};

use super::lines::Comp;
use crate::time::{resolve, EventTime};

/// Windows zone names (CLDR windowsZones, territory 001) as Outlook and Exchange write them.
const WINDOWS: &[(&str, &str)] = &[
    ("Dateline Standard Time", "Etc/GMT+12"),
    ("UTC-11", "Etc/GMT+11"),
    ("Hawaiian Standard Time", "Pacific/Honolulu"),
    ("Alaskan Standard Time", "America/Anchorage"),
    ("Pacific Standard Time", "America/Los_Angeles"),
    ("Pacific Standard Time (Mexico)", "America/Tijuana"),
    ("US Mountain Standard Time", "America/Phoenix"),
    ("Mountain Standard Time", "America/Denver"),
    ("Mountain Standard Time (Mexico)", "America/Mazatlan"),
    ("Yukon Standard Time", "America/Whitehorse"),
    ("Central America Standard Time", "America/Guatemala"),
    ("Central Standard Time", "America/Chicago"),
    ("Central Standard Time (Mexico)", "America/Mexico_City"),
    ("Canada Central Standard Time", "America/Regina"),
    ("SA Pacific Standard Time", "America/Bogota"),
    ("Eastern Standard Time", "America/New_York"),
    ("Eastern Standard Time (Mexico)", "America/Cancun"),
    ("US Eastern Standard Time", "America/Indiana/Indianapolis"),
    ("Cuba Standard Time", "America/Havana"),
    ("Haiti Standard Time", "America/Port-au-Prince"),
    ("Venezuela Standard Time", "America/Caracas"),
    ("Paraguay Standard Time", "America/Asuncion"),
    ("Atlantic Standard Time", "America/Halifax"),
    ("Central Brazilian Standard Time", "America/Cuiaba"),
    ("SA Western Standard Time", "America/La_Paz"),
    ("Pacific SA Standard Time", "America/Santiago"),
    ("Newfoundland Standard Time", "America/St_Johns"),
    ("E. South America Standard Time", "America/Sao_Paulo"),
    ("SA Eastern Standard Time", "America/Cayenne"),
    ("Argentina Standard Time", "America/Argentina/Buenos_Aires"),
    ("Montevideo Standard Time", "America/Montevideo"),
    ("Greenland Standard Time", "America/Nuuk"),
    ("Azores Standard Time", "Atlantic/Azores"),
    ("Cape Verde Standard Time", "Atlantic/Cape_Verde"),
    ("UTC", "Etc/UTC"),
    ("GMT Standard Time", "Europe/London"),
    ("Greenwich Standard Time", "Atlantic/Reykjavik"),
    ("Morocco Standard Time", "Africa/Casablanca"),
    ("W. Europe Standard Time", "Europe/Berlin"),
    ("Central Europe Standard Time", "Europe/Budapest"),
    ("Romance Standard Time", "Europe/Paris"),
    ("Central European Standard Time", "Europe/Warsaw"),
    ("W. Central Africa Standard Time", "Africa/Lagos"),
    ("Namibia Standard Time", "Africa/Windhoek"),
    ("Jordan Standard Time", "Asia/Amman"),
    ("GTB Standard Time", "Europe/Bucharest"),
    ("Middle East Standard Time", "Asia/Beirut"),
    ("Egypt Standard Time", "Africa/Cairo"),
    ("E. Europe Standard Time", "Europe/Chisinau"),
    ("Syria Standard Time", "Asia/Damascus"),
    ("South Africa Standard Time", "Africa/Johannesburg"),
    ("FLE Standard Time", "Europe/Kyiv"),
    ("Israel Standard Time", "Asia/Jerusalem"),
    ("Kaliningrad Standard Time", "Europe/Kaliningrad"),
    ("Turkey Standard Time", "Europe/Istanbul"),
    ("Belarus Standard Time", "Europe/Minsk"),
    ("Russian Standard Time", "Europe/Moscow"),
    ("Arabic Standard Time", "Asia/Baghdad"),
    ("Arab Standard Time", "Asia/Riyadh"),
    ("E. Africa Standard Time", "Africa/Nairobi"),
    ("Iran Standard Time", "Asia/Tehran"),
    ("Arabian Standard Time", "Asia/Dubai"),
    ("Azerbaijan Standard Time", "Asia/Baku"),
    ("Mauritius Standard Time", "Indian/Mauritius"),
    ("Georgian Standard Time", "Asia/Tbilisi"),
    ("Caucasus Standard Time", "Asia/Yerevan"),
    ("Afghanistan Standard Time", "Asia/Kabul"),
    ("Ekaterinburg Standard Time", "Asia/Yekaterinburg"),
    ("Pakistan Standard Time", "Asia/Karachi"),
    ("India Standard Time", "Asia/Kolkata"),
    ("Sri Lanka Standard Time", "Asia/Colombo"),
    ("Nepal Standard Time", "Asia/Kathmandu"),
    ("Bangladesh Standard Time", "Asia/Dhaka"),
    ("Myanmar Standard Time", "Asia/Yangon"),
    ("SE Asia Standard Time", "Asia/Bangkok"),
    ("North Asia Standard Time", "Asia/Krasnoyarsk"),
    ("China Standard Time", "Asia/Shanghai"),
    ("Singapore Standard Time", "Asia/Singapore"),
    ("W. Australia Standard Time", "Australia/Perth"),
    ("Taipei Standard Time", "Asia/Taipei"),
    ("Tokyo Standard Time", "Asia/Tokyo"),
    ("Korea Standard Time", "Asia/Seoul"),
    ("Cen. Australia Standard Time", "Australia/Adelaide"),
    ("AUS Central Standard Time", "Australia/Darwin"),
    ("E. Australia Standard Time", "Australia/Brisbane"),
    ("AUS Eastern Standard Time", "Australia/Sydney"),
    ("Vladivostok Standard Time", "Asia/Vladivostok"),
    ("New Zealand Standard Time", "Pacific/Auckland"),
    ("Fiji Standard Time", "Pacific/Fiji"),
    ("Tonga Standard Time", "Pacific/Tongatapu"),
    ("Samoa Standard Time", "Pacific/Apia"),
];

/// Zones tried first when a VTIMEZONE matches several, after any whose city appears in the TZID.
const PREFERRED: &[&str] = &[
    "Europe/Prague", "Europe/London", "Europe/Berlin", "Europe/Paris", "Europe/Helsinki", "Europe/Moscow",
    "America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles",
    "America/Sao_Paulo", "Asia/Kolkata", "Asia/Shanghai", "Asia/Tokyo", "Australia/Sydney", "Pacific/Auckland",
];

/// What a TZID turned out to be.
#[derive(Debug, Clone)]
pub enum Zone {
    Iana(Tz),
    /// A VTIMEZONE no IANA zone matched: times are converted to UTC with its own offsets.
    Custom(Custom),
    /// No VTIMEZONE and an unknown name: times are read as floating.
    Unknown,
}

pub fn iana(name: &str) -> Option<Tz> {
    let n = name.trim().trim_matches('"');
    if let Ok(tz) = n.parse::<Tz>() {
        return Some(tz);
    }
    if let Some((_, z)) = WINDOWS.iter().find(|(w, _)| w.eq_ignore_ascii_case(n)) {
        return z.parse().ok();
    }
    // vendor prefixes: "/mozilla.org/20050126_1/Europe/Prague", "/softwarestudio.org/Olson_20011030_5/America/New_York"
    let parts: Vec<&str> = n.split('/').filter(|p| !p.is_empty()).collect();
    (1..parts.len()).find_map(|i| parts[i..].join("/").parse::<Tz>().ok())
}

/// Resolves a TZID with its VTIMEZONE (if the file has one).
pub fn resolve_tzid(tzid: &str, vtz: Option<&Comp>) -> (Zone, Option<String>) {
    if let Some(tz) = iana(tzid) {
        return (Zone::Iana(tz), None);
    }
    let Some(c) = vtz else {
        return (Zone::Unknown, Some(format!("unknown time zone {tzid}, times read as floating")));
    };
    if let Some(tz) = c.value("X-LIC-LOCATION").and_then(iana) {
        return (Zone::Iana(tz), None);
    }
    let custom = Custom::from(c);
    if custom.obs.is_empty() {
        return (Zone::Unknown, Some(format!("time zone {tzid} has no observances, times read as floating")));
    }
    match custom.matching_iana(tzid) {
        Some(tz) => (Zone::Iana(tz), Some(format!("time zone {tzid} read as {}", tz.name()))),
        None => (Zone::Custom(custom), Some(format!("time zone {tzid} matches no IANA zone, times converted to UTC"))),
    }
}

#[derive(Debug, Clone)]
struct Observance {
    start: NaiveDateTime,
    from: i32,
    to: i32,
    rule: Option<String>,
    rdates: Vec<NaiveDateTime>,
}

#[derive(Debug, Clone)]
pub struct Custom {
    obs: Vec<Observance>,
}

fn parse_offset(v: &str) -> Option<i32> {
    let v = v.trim();
    let (sign, digits) = match v.as_bytes().first()? {
        b'+' => (1, &v[1..]),
        b'-' => (-1, &v[1..]),
        _ => (1, v),
    };
    if !(digits.len() == 4 || digits.len() == 6) || !digits.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let h: i32 = digits[0..2].parse().ok()?;
    let m: i32 = digits[2..4].parse().ok()?;
    let s: i32 = if digits.len() == 6 { digits[4..6].parse().ok()? } else { 0 };
    Some(sign * (h * 3600 + m * 60 + s))
}

fn local(v: &str) -> Option<NaiveDateTime> {
    NaiveDateTime::parse_from_str(v.trim().trim_end_matches('Z'), "%Y%m%dT%H%M%S").ok()
}

impl Custom {
    fn from(c: &Comp) -> Self {
        let obs = c
            .comps
            .iter()
            .filter(|o| o.name == "STANDARD" || o.name == "DAYLIGHT")
            .filter_map(|o| {
                Some(Observance {
                    start: local(o.value("DTSTART")?)?,
                    from: parse_offset(o.value("TZOFFSETFROM")?)?,
                    to: parse_offset(o.value("TZOFFSETTO")?)?,
                    rule: o.value("RRULE").map(str::to_string),
                    rdates: o.props("RDATE").flat_map(|p| p.value.split(',').filter_map(local).collect::<Vec<_>>()).collect(),
                })
            })
            .collect();
        Custom { obs }
    }

    /// The last onset of an observance at or before a local time.
    fn onset(o: &Observance, at: NaiveDateTime) -> Option<NaiveDateTime> {
        let mut best = (o.start <= at).then_some(o.start);
        if let (Some(rule), true) = (&o.rule, o.start <= at) {
            let start = EventTime::Floating(o.start);
            if let Ok(r) = crate::recur::parse_rule(rule, &start) {
                let z = rrule::Tz::UTC;
                let set = rrule::RRuleSet::new(z.from_utc_datetime(&o.start)).rrule(r).before(z.from_utc_datetime(&at));
                if let Some(d) = set.all(2000).dates.last() {
                    best = best.max(Some(d.naive_utc()));
                }
            }
        }
        for d in o.rdates.iter().filter(|d| **d <= at) {
            best = best.max(Some(*d));
        }
        best
    }

    /// UTC offset in seconds of a local time.
    pub fn offset_at(&self, at: NaiveDateTime) -> i32 {
        let latest = self.obs.iter().filter_map(|o| Self::onset(o, at).map(|t| (t, o.to))).max_by_key(|(t, _)| *t);
        match latest {
            Some((_, to)) => to,
            None => self.obs.iter().min_by_key(|o| o.start).map(|o| o.from).unwrap_or(0),
        }
    }

    pub fn to_utc(&self, at: NaiveDateTime) -> NaiveDateTime {
        at - Duration::seconds(self.offset_at(at) as i64)
    }

    /// An IANA zone with the same offsets at noon on the 1st and the 15th of every month of two years.
    fn matching_iana(&self, tzid: &str) -> Option<Tz> {
        let year = self.obs.iter().map(|o| o.start.year()).max()?.max(2000);
        let samples: Vec<(NaiveDateTime, i32)> = (year..=year + 1)
            .flat_map(|y| (1..=12).flat_map(move |m| [1, 15].map(|d| NaiveDate::from_ymd_opt(y, m, d).unwrap().and_hms_opt(12, 0, 0).unwrap())))
            .map(|t| (t, self.offset_at(t)))
            .collect();
        let fits = |tz: &Tz| samples.iter().all(|(t, off)| (*t - resolve(*tz, *t).naive_utc()).num_seconds() == *off as i64);
        let words: Vec<String> = tzid
            .split(|c: char| !c.is_alphabetic())
            .filter(|w| w.chars().count() >= 4)
            .map(|w| w.to_lowercase())
            .collect();
        let city = |tz: &Tz| tz.name().rsplit('/').next().unwrap_or("").replace('_', " ").to_lowercase();
        let all = || chrono_tz::TZ_VARIANTS.iter().filter(|t| t.name().contains('/') && !t.name().starts_with("Etc/"));
        all()
            .filter(|t| words.iter().any(|w| city(t) == *w))
            .chain(PREFERRED.iter().filter_map(|n| n.parse::<Tz>().ok()).collect::<Vec<_>>().iter())
            .chain(all())
            .find(|t| fits(t))
            .copied()
    }
}

// ---- writing -----------------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq)]
struct Transition {
    /// Local wall time of the change, in the offset before it.
    at: NaiveDateTime,
    from: i32,
    to: i32,
    dst: bool,
    name: String,
}

fn offset_of(tz: Tz, utc: i64) -> (i32, bool, String) {
    let dt: DateTime<Tz> = Utc.timestamp_opt(utc, 0).unwrap().with_timezone(&tz);
    let o = dt.offset();
    (o.fix().local_minus_utc(), !o.dst_offset().is_zero(), o.abbreviation().unwrap_or("").to_string())
}

fn transitions(tz: Tz, from_year: i32, to_year: i32) -> Vec<Transition> {
    let start = NaiveDate::from_ymd_opt(from_year, 1, 1).unwrap().and_hms_opt(0, 0, 0).unwrap().and_utc().timestamp();
    let end = NaiveDate::from_ymd_opt(to_year + 1, 1, 1).unwrap().and_hms_opt(0, 0, 0).unwrap().and_utc().timestamp();
    const STEP: i64 = 6 * 3600;
    let mut out = Vec::new();
    let mut t = start;
    let mut cur = offset_of(tz, t);
    while t < end {
        let next = offset_of(tz, t + STEP);
        if next.0 != cur.0 || next.1 != cur.1 {
            // first second with the new offset
            let (mut lo, mut hi) = (t, t + STEP);
            while hi - lo > 1 {
                let mid = (lo + hi) / 2;
                if offset_of(tz, mid).0 == cur.0 && offset_of(tz, mid).1 == cur.1 {
                    lo = mid;
                } else {
                    hi = mid;
                }
            }
            let after = offset_of(tz, hi);
            out.push(Transition {
                at: DateTime::from_timestamp(hi + cur.0 as i64, 0).unwrap().naive_utc(),
                from: cur.0,
                to: after.0,
                dst: after.1,
                name: after.2.clone(),
            });
        }
        cur = next;
        t += STEP;
    }
    out
}

fn fmt_offset(s: i32) -> String {
    let sign = if s < 0 { '-' } else { '+' };
    let a = s.abs();
    if a % 60 == 0 {
        format!("{sign}{:02}{:02}", a / 3600, a % 3600 / 60)
    } else {
        format!("{sign}{:02}{:02}{:02}", a / 3600, a % 3600 / 60, a % 60)
    }
}

const WEEKDAYS: [&str; 7] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

/// The date of the n-th (or with -1 the last) weekday of a month.
fn nth_weekday(year: i32, month: u32, wd: Weekday, n: i32) -> Option<NaiveDate> {
    if n > 0 {
        NaiveDate::from_weekday_of_month_opt(year, month, wd, n as u8)
    } else {
        let next = if month == 12 { NaiveDate::from_ymd_opt(year + 1, 1, 1)? } else { NaiveDate::from_ymd_opt(year, month + 1, 1)? };
        let mut d = next.pred_opt()?;
        while d.weekday() != wd {
            d = d.pred_opt()?;
        }
        Some(d)
    }
}

/// A yearly BYMONTH/BYDAY rule that reproduces `t` and its counterparts in `later` years, if there is one.
fn yearly_rule(t: &Transition, later: &[&Transition]) -> Option<String> {
    let (y, m, wd) = (t.at.year(), t.at.month(), t.at.weekday());
    let n_from_start = ((t.at.day() - 1) / 7 + 1) as i32;
    for n in [-1, n_from_start] {
        if nth_weekday(y, m, wd, n) != Some(t.at.date()) {
            continue;
        }
        let ok = later.iter().all(|l| {
            nth_weekday(l.at.year(), m, wd, n) == Some(l.at.date()) && l.at.time() == t.at.time() && l.from == t.from && l.to == t.to
        });
        if ok {
            return Some(format!("FREQ=YEARLY;BYMONTH={m};BYDAY={n}{}", WEEKDAYS[wd.num_days_from_monday() as usize]));
        }
    }
    None
}

/// VTIMEZONE lines for an IANA zone covering `from_year` and every year after it.
pub fn vtimezone(tz: Tz, from_year: i32, to_year: i32) -> Vec<String> {
    let from_year = from_year.clamp(1970, to_year);
    let all = transitions(tz, from_year, to_year + 3);
    let mut lines = vec!["BEGIN:VTIMEZONE".to_string(), format!("TZID:{}", tz.name()), format!("X-LIC-LOCATION:{}", tz.name())];
    let mut push = |kind_dst: bool, at: NaiveDateTime, from: i32, to: i32, name: &str, rule: Option<String>| {
        let kind = if kind_dst { "DAYLIGHT" } else { "STANDARD" };
        lines.push(format!("BEGIN:{kind}"));
        lines.push(format!("DTSTART:{}", at.format("%Y%m%dT%H%M%S")));
        if let Some(r) = rule {
            lines.push(format!("RRULE:{r}"));
        }
        lines.push(format!("TZOFFSETFROM:{}", fmt_offset(from)));
        lines.push(format!("TZOFFSETTO:{}", fmt_offset(to)));
        if !name.is_empty() {
            lines.push(format!("TZNAME:{name}"));
        }
        lines.push(format!("END:{kind}"));
    };
    // the offset in force before the first listed change
    let first = NaiveDate::from_ymd_opt(from_year, 1, 1).unwrap().and_hms_opt(0, 0, 0).unwrap();
    let (off, dst, name) = offset_of(tz, first.and_utc().timestamp());
    push(dst, first, off, off, &name, None);

    // the last full year whose changes repeat for three more years becomes a yearly rule
    let ruled = {
        let this: Vec<&Transition> = all.iter().filter(|t| t.at.year() == to_year).collect();
        let rules: Option<Vec<String>> = (!this.is_empty() && this.len() <= 2)
            .then(|| {
                this.iter()
                    .enumerate()
                    .map(|(i, t)| {
                        let later: Vec<&Transition> = all.iter().filter(|l| l.at.year() > to_year).skip(i).step_by(this.len()).collect();
                        if later.len() != 3 {
                            return None;
                        }
                        yearly_rule(t, &later)
                    })
                    .collect()
            })
            .flatten();
        rules.map(|r| (this, r))
    };
    match ruled {
        Some((this, rules)) => {
            for t in all.iter().filter(|t| t.at.year() < to_year) {
                push(t.dst, t.at, t.from, t.to, &t.name, None);
            }
            for (t, r) in this.iter().zip(rules) {
                push(t.dst, t.at, t.from, t.to, &t.name, Some(r));
            }
        }
        None => {
            for t in &all {
                push(t.dst, t.at, t.from, t.to, &t.name, None);
            }
        }
    }
    lines.push("END:VTIMEZONE".to_string());
    lines
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ical::lines::{components, unfold};

    #[test]
    fn windows_names_are_valid_iana() {
        for (w, z) in WINDOWS {
            assert!(z.parse::<Tz>().is_ok(), "{w} -> {z}");
        }
        assert_eq!(iana("W. Europe Standard Time"), Some(chrono_tz::Europe::Berlin));
        assert_eq!(iana("/mozilla.org/20050126_1/Europe/Prague"), Some(chrono_tz::Europe::Prague));
        assert_eq!(iana("Custom"), None);
    }

    #[test]
    fn prague_vtimezone_has_eu_rules_and_reads_back() {
        let lines = vtimezone(chrono_tz::Europe::Prague, 2024, 2026);
        let text = lines.join("\n");
        assert!(text.contains("RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU"), "{text}");
        assert!(text.contains("RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU"), "{text}");
        assert!(text.contains("TZNAME:CEST"));
        // a reader with only this VTIMEZONE (renamed) gets the same offsets, also long after the listed years
        let renamed = text.replace("TZID:Europe/Prague", "TZID:Our zone").replace("X-LIC-LOCATION:Europe/Prague\n", "");
        let c = &components(&unfold(&renamed))[0];
        let custom = Custom::from(c);
        for s in ["2024-03-31T01:59:00", "2024-03-31T03:00:00", "2026-07-01T12:00:00", "2026-10-25T03:30:00", "2040-08-01T12:00:00", "2040-12-01T12:00:00"] {
            let t = NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M:%S").unwrap();
            let want = (t - resolve(chrono_tz::Europe::Prague, t).naive_utc()).num_seconds();
            assert_eq!(custom.offset_at(t) as i64, want, "{s}");
        }
        assert_eq!(custom.matching_iana("Our zone"), Some(chrono_tz::Europe::Prague));
    }

    #[test]
    fn zone_without_dst_is_one_observance() {
        let text = vtimezone(chrono_tz::Asia::Tokyo, 2026, 2026).join("\n");
        assert_eq!(text.matches("BEGIN:STANDARD").count(), 1);
        assert!(text.contains("TZOFFSETTO:+0900"));
    }
}
