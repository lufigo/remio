//! RRULE text to an `rrule::RRule`, built through its builder.
//!
//! The parser of the `rrule` crate needs the `regex` crate, which brings its Unicode tables along and was about
//! a third of the WASM the browser downloads. This one keeps the same rules: keys in any case, `BYWEEKDAY` as
//! an alias of `BYDAY`, an unknown or repeated key is an error, the same value ranges, a weekday may carry a
//! number (`-1SU`). UNTIL is read as UTC; `recur::normalize_until` has already put it in that form.

use chrono::{Month, NaiveDate, NaiveTime, TimeZone, Weekday};
use rrule::{Frequency, NWeekday, RRule, Unvalidated};
use std::str::FromStr;

/// A comma list of numbers, sorted and without repeats like the rrule crate keeps them.
fn list<T: FromStr + Copy + Ord>(key: &str, v: &str, ok: impl Fn(T) -> bool) -> Result<Vec<T>, String> {
    if v.is_empty() {
        return Ok(vec![]);
    }
    let mut out = v
        .split(',')
        .map(|p| p.trim().parse::<T>().ok().filter(|n| ok(*n)).ok_or_else(|| format!("invalid {key}: {v}")))
        .collect::<Result<Vec<T>, String>>()?;
    out.sort();
    out.dedup();
    Ok(out)
}

fn weekday(s: &str) -> Option<Weekday> {
    Some(match &s.to_ascii_uppercase()[..] {
        "MO" => Weekday::Mon,
        "TU" => Weekday::Tue,
        "WE" => Weekday::Wed,
        "TH" => Weekday::Thu,
        "FR" => Weekday::Fri,
        "SA" => Weekday::Sat,
        "SU" => Weekday::Sun,
        _ => return None,
    })
}

fn nweekday(s: &str) -> Option<NWeekday> {
    let s = s.trim();
    if s.len() < 2 || !s.is_ascii() {
        return None;
    }
    let (num, day) = s.split_at(s.len() - 2);
    let wd = weekday(day)?;
    let n: i16 = if num.is_empty() || num == "+" { 0 } else { num.parse().ok()? };
    Some(if n == 0 { NWeekday::Every(wd) } else { NWeekday::Nth(n, wd) })
}

fn until(v: &str) -> Result<chrono::DateTime<rrule::Tz>, String> {
    let bad = || format!("invalid UNTIL: {v}");
    let s = v.trim().trim_end_matches(['Z', 'z']);
    let local = if s.len() == 8 {
        NaiveDate::parse_from_str(s, "%Y%m%d").map_err(|_| bad())?.and_time(NaiveTime::MIN)
    } else {
        chrono::NaiveDateTime::parse_from_str(s, "%Y%m%dT%H%M%S").map_err(|_| bad())?
    };
    Ok(rrule::Tz::UTC.from_utc_datetime(&local))
}

/// Parses the value of an RRULE (with or without the `RRULE:` prefix).
pub fn parse(rule: &str) -> Result<RRule<Unvalidated>, String> {
    let body = rule.trim();
    let body = body.strip_prefix("RRULE:").or_else(|| body.strip_prefix("rrule:")).unwrap_or(body);
    let mut seen: Vec<String> = Vec::new();
    let mut parts: Vec<(String, &str)> = Vec::new();
    for p in body.split(';').filter(|p| !p.is_empty()) {
        let (k, v) = p.split_once('=').ok_or_else(|| format!("invalid part: {p}"))?;
        let mut key = k.trim().to_ascii_uppercase();
        if key == "BYWEEKDAY" {
            key = "BYDAY".into();
        }
        if seen.contains(&key) {
            return Err(format!("duplicate {key}"));
        }
        seen.push(key.clone());
        parts.push((key, v));
    }
    let freq = parts.iter().find(|(k, _)| k == "FREQ").map(|(_, v)| *v).ok_or("missing FREQ")?;
    let freq = match &freq.trim().to_ascii_uppercase()[..] {
        "YEARLY" => Frequency::Yearly,
        "MONTHLY" => Frequency::Monthly,
        "WEEKLY" => Frequency::Weekly,
        "DAILY" => Frequency::Daily,
        "HOURLY" => Frequency::Hourly,
        "MINUTELY" => Frequency::Minutely,
        "SECONDLY" => Frequency::Secondly,
        f => return Err(format!("invalid FREQ: {f}")),
    };
    let mut r = RRule::new(freq);
    for (key, v) in parts {
        r = match &key[..] {
            "FREQ" => r,
            "INTERVAL" => r.interval(v.trim().parse().map_err(|_| format!("invalid INTERVAL: {v}"))?),
            "COUNT" => r.count(v.trim().parse().map_err(|_| format!("invalid COUNT: {v}"))?),
            "UNTIL" => r.until(until(v)?),
            "WKST" => r.week_start(weekday(v.trim()).ok_or_else(|| format!("invalid WKST: {v}"))?),
            "BYSETPOS" => r.by_set_pos(list(&key, v, |_: i32| true)?),
            "BYMONTH" => {
                let months: Vec<Month> = list(&key, v, |m: u8| (1..=12).contains(&m))?
                    .into_iter()
                    .map(|m| Month::try_from(m).expect("checked range"))
                    .collect();
                r.by_month(&months)
            }
            "BYMONTHDAY" => r.by_month_day(list(&key, v, |d: i8| (-31..=31).contains(&d))?),
            "BYYEARDAY" => r.by_year_day(list(&key, v, |d: i16| (-366..=366).contains(&d))?),
            "BYWEEKNO" => r.by_week_no(list(&key, v, |w: i8| (-53..=53).contains(&w))?),
            "BYDAY" => r.by_weekday(v.split(',').map(|d| nweekday(d).ok_or_else(|| format!("invalid BYDAY: {v}"))).collect::<Result<_, _>>()?),
            "BYHOUR" => r.by_hour(list(&key, v, |h: u8| h < 24)?),
            "BYMINUTE" => r.by_minute(list(&key, v, |m: u8| m < 60)?),
            "BYSECOND" => r.by_second(list(&key, v, |s: u8| s < 60)?),
            _ => return Err(format!("unsupported part: {key}")),
        };
    }
    Ok(r)
}

#[cfg(test)]
mod tests {
    use super::parse;
    use rrule::{RRule, Unvalidated};

    /// The same result as the parser of the rrule crate, for the rules clients write and imports bring.
    #[test]
    fn matches_the_rrule_crate() {
        let rules = [
            "FREQ=DAILY",
            "FREQ=WEEKLY;BYDAY=MO,WE,FR",
            "freq=weekly;byday=mo,we",
            "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH;WKST=SU",
            "FREQ=MONTHLY;BYDAY=-1FR",
            "FREQ=MONTHLY;BYDAY=+2MO",
            "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1",
            "FREQ=MONTHLY;BYMONTHDAY=1,15,-1",
            "FREQ=MONTHLY;BYMONTHDAY=15,1,15",
            "FREQ=WEEKLY;BYDAY=MO,MO,WE",
            "FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
            "FREQ=YEARLY;BYMONTH=1,7;BYMONTHDAY=1",
            "FREQ=YEARLY;BYYEARDAY=1,100,-1",
            "FREQ=YEARLY;BYWEEKNO=20;BYDAY=MO",
            "FREQ=DAILY;BYHOUR=9,17;BYMINUTE=0,30;BYSECOND=0",
            "FREQ=DAILY;COUNT=10",
            "FREQ=DAILY;UNTIL=20261231T225959Z",
            "FREQ=WEEKLY;UNTIL=20270105T090000Z;BYWEEKDAY=MO",
            "FREQ=HOURLY;INTERVAL=3",
            "FREQ=MINUTELY",
        ];
        for r in rules {
            let ours = parse(r).unwrap_or_else(|e| panic!("{r}: {e}"));
            let theirs: RRule<Unvalidated> = r.trim_start_matches("RRULE:").parse().unwrap();
            assert_eq!(format!("{ours:?}"), format!("{theirs:?}"), "{r}");
        }
    }

    #[test]
    fn refuses_what_the_rrule_crate_refuses() {
        for r in [
            "", "INTERVAL=2", "FREQ=FORTNIGHTLY", "FREQ=DAILY;FREQ=WEEKLY", "FREQ=DAILY;BYDAY=XX", "FREQ=DAILY;BYMONTH=13",
            "FREQ=DAILY;BYHOUR=24", "FREQ=DAILY;COUNT=-1", "FREQ=DAILY;X-NAME=1", "FREQ=DAILY;BYDAY=MO;BYWEEKDAY=TU",
            "FREQ=DAILY;UNTIL=tomorrow", "FREQ=DAILY;INTERVAL", "FREQ=MONTHLY;BYMONTHDAY=32",
        ] {
            assert!(parse(r).is_err(), "{r} should fail");
            assert!(r.parse::<RRule<Unvalidated>>().is_err(), "{r} fails in the rrule crate too");
        }
    }
}
