//! Human description of a recurrence rule in Czech and English (D-101), the same text on every client.
//! Rules that do not fit a sentence get a generic "Custom" label; the editor shows the details.

use chrono::{Datelike, Weekday};
use rrule::{Frequency, NWeekday, RRule, Unvalidated};

use crate::recur::parse_rule;
use crate::time::{local_in, EventTime};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Lang {
    Cs,
    En,
}

impl Lang {
    /// "cs", "cs-CZ" and the like are Czech, everything else English.
    pub fn from_tag(tag: &str) -> Lang {
        if tag.to_ascii_lowercase().starts_with("cs") { Lang::Cs } else { Lang::En }
    }
}

const ORDER: [Weekday; 7] = [Weekday::Mon, Weekday::Tue, Weekday::Wed, Weekday::Thu, Weekday::Fri, Weekday::Sat, Weekday::Sun];

fn day_en(d: Weekday) -> &'static str {
    ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][d.num_days_from_monday() as usize]
}
/// accusative: "v pondělí", "ve středu"
fn day_cs_acc(d: Weekday) -> &'static str {
    ["pondělí", "úterý", "středu", "čtvrtek", "pátek", "sobotu", "neděli"][d.num_days_from_monday() as usize]
}
fn day_cs_nom(d: Weekday) -> &'static str {
    ["pondělí", "úterý", "středa", "čtvrtek", "pátek", "sobota", "neděle"][d.num_days_from_monday() as usize]
}
/// 0 neuter, 1 feminine, 2 masculine (for the ordinal before the day)
fn day_cs_gender(d: Weekday) -> usize {
    [0, 0, 1, 2, 2, 1, 1][d.num_days_from_monday() as usize]
}
fn ordinal_cs(n: i16, d: Weekday) -> Option<String> {
    let g = day_cs_gender(d);
    let w = match n {
        1 => "první",
        2 => ["druhé", "druhá", "druhý"][g],
        3 => "třetí",
        4 => ["čtvrté", "čtvrtá", "čtvrtý"][g],
        5 => ["páté", "pátá", "pátý"][g],
        -1 => "poslední",
        -2 => ["předposlední"; 3][g],
        _ => return None,
    };
    Some(w.to_string())
}
fn ordinal_en(n: i16) -> Option<&'static str> {
    Some(match n {
        1 => "first",
        2 => "second",
        3 => "third",
        4 => "fourth",
        5 => "fifth",
        -1 => "last",
        -2 => "second to last",
        _ => return None,
    })
}
const MONTHS_CS_GEN: [&str; 12] = ["ledna", "února", "března", "dubna", "května", "června", "července", "srpna", "září", "října", "listopadu", "prosince"];
const MONTHS_EN: [&str; 12] = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/// Czech plural: 1 den, 2–4 dny, 5+ dní
fn cs_plural<'a>(n: u16, one: &'a str, few: &'a str, many: &'a str) -> &'a str {
    match n {
        1 => one,
        2..=4 => few,
        _ => many,
    }
}

fn join(items: &[String], lang: Lang) -> String {
    let and = if lang == Lang::Cs { " a " } else { " and " };
    match items.len() {
        0 => String::new(),
        1 => items[0].clone(),
        n => format!("{}{}{}", items[..n - 1].join(", "), and, items[n - 1]),
    }
}

fn custom(lang: Lang) -> String {
    (if lang == Lang::Cs { "Vlastní opakování" } else { "Custom" }).to_string()
}

/// One sentence for the rule of a series that starts at `start`.
pub fn describe(rule: &str, start: &EventTime, lang: Lang) -> String {
    // validated: proves the rule is sound and turns UNTIL into an instant
    let Ok(valid) = parse_rule(rule, start) else { return custom(lang) };
    let Ok(raw) = rule.trim().trim_start_matches("RRULE:").parse::<RRule<Unvalidated>>()
        .or_else(|_| "FREQ=DAILY".parse::<RRule<Unvalidated>>()) else { return custom(lang) };
    let cs = lang == Lang::Cs;
    let n = raw.get_interval().max(1);
    let days = raw.get_by_weekday();
    let set_pos = valid.get_by_set_pos();
    if !raw.get_by_year_day().is_empty() || !raw.get_by_week_no().is_empty() || raw.get_by_hour().len() > 1 || set_pos.len() > 1 {
        return custom(lang);
    }

    let every = |cs_one: &str, cs_few: &str, cs_many: &str, en_one: &str, en_many: &str| -> String {
        if cs {
            if n == 1 { format!("Každý {cs_one}") } else { format!("Každé {n} {}", cs_plural(n, cs_one, cs_few, cs_many)) }
        } else if n == 1 {
            format!("Every {en_one}")
        } else {
            format!("Every {n} {en_many}")
        }
    };

    let mut text = match raw.get_freq() {
        Frequency::Hourly => {
            if cs {
                if n == 1 { "Každou hodinu".into() } else { format!("Každé {n} {}", cs_plural(n, "hodinu", "hodiny", "hodin")) }
            } else if n == 1 { "Every hour".into() } else { format!("Every {n} hours") }
        }
        Frequency::Daily if days.is_empty() => every("den", "dny", "dní", "day", "days"),
        Frequency::Daily | Frequency::Weekly => {
            let plain: Vec<Weekday> = days.iter().filter_map(|d| if let NWeekday::Every(w) = d { Some(*w) } else { None }).collect();
            if plain.len() != days.len() {
                return custom(lang);
            }
            let mut sorted: Vec<Weekday> = ORDER.iter().copied().filter(|d| plain.contains(d)).collect();
            sorted.dedup();
            let workdays = sorted == ORDER[..5];
            let base = every("týden", "týdny", "týdnů", "week", "weeks");
            if workdays && n == 1 {
                (if cs { "Každý pracovní den" } else { "Every weekday" }).to_string()
            } else if sorted.is_empty() || (sorted.len() == 1 && start_weekday(start) == Some(sorted[0]) && n == 1) {
                base
            } else if cs {
                let first = sorted[0];
                let prep = if matches!(first, Weekday::Wed | Weekday::Thu) { "ve" } else { "v" };
                format!("{base} {prep} {}", join(&sorted.iter().map(|d| day_cs_acc(*d).to_string()).collect::<Vec<_>>(), lang))
            } else {
                format!("{base} on {}", join(&sorted.iter().map(|d| day_en(*d).to_string()).collect::<Vec<_>>(), lang))
            }
        }
        Frequency::Monthly => {
            let base = every("měsíc", "měsíce", "měsíců", "month", "months");
            let mdays = raw.get_by_month_day();
            match (days, mdays) {
                ([], []) => match start_day(start) {
                    Some(d) => if cs { format!("{base} {d}. dne") } else { format!("{base} on day {d}") },
                    None => base,
                },
                ([], [d]) if *d > 0 => if cs { format!("{base} {d}. dne") } else { format!("{base} on day {d}") },
                ([], [-1]) => if cs { format!("{base} poslední den") } else { format!("{base} on the last day") },
                ([one], []) => {
                    let (k, w) = match one {
                        NWeekday::Nth(k, w) => (*k, *w),
                        NWeekday::Every(w) if set_pos.len() == 1 => (set_pos[0] as i16, *w),
                        _ => return custom(lang),
                    };
                    match (cs, ordinal_cs(k, w), ordinal_en(k)) {
                        (true, Some(o), _) => format!("{base}, {o} {}", day_cs_nom(w)),
                        (false, _, Some(o)) => format!("{base} on the {o} {}", day_en(w)),
                        _ => return custom(lang),
                    }
                }
                _ => return custom(lang),
            }
        }
        Frequency::Yearly => {
            let base = every("rok", "roky", "let", "year", "years");
            let months = raw.get_by_month();
            let mdays = raw.get_by_month_day();
            let (m, d) = match (months, mdays) {
                ([], []) => match start_month_day(start) {
                    Some(md) => md,
                    None => return base,
                },
                ([m], [d]) if *d > 0 => (*m as u32, *d as u32),
                _ if days.is_empty() => return custom(lang),
                _ => return custom(lang),
            };
            if !days.is_empty() {
                return custom(lang);
            }
            let mi = (m as usize).wrapping_sub(1).min(11);
            if cs { format!("{base} {d}. {}", MONTHS_CS_GEN[mi]) } else { format!("{base} on {} {d}", MONTHS_EN[mi]) }
        }
        _ => return custom(lang),
    };

    if let Some(c) = valid.get_count() {
        if cs { text.push_str(&format!(", celkem {c}×")) } else { text.push_str(&format!(", {c} {}", if c == 1 { "time" } else { "times" })) }
    } else if let Some(u) = valid.get_until() {
        let d = match start {
            EventTime::Zoned(_, tz) => local_in(*tz, u.with_timezone(&chrono::Utc)).date(),
            _ => u.naive_utc().date(),
        };
        if cs {
            text.push_str(&format!(", do {}. {}. {}", d.day(), d.month(), d.year()));
        } else {
            text.push_str(&format!(", until {} {}, {}", &MONTHS_EN[d.month0() as usize][..3], d.day(), d.year()));
        }
    }
    text
}

fn start_weekday(start: &EventTime) -> Option<Weekday> {
    Some(start.naive().weekday())
}
fn start_day(start: &EventTime) -> Option<u32> {
    Some(start.naive().day())
}
fn start_month_day(start: &EventTime) -> Option<(u32, u32)> {
    Some((start.naive().month(), start.naive().day()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(rule: &str, start: &str, lang: Lang) -> String {
        describe(rule, &EventTime::parse(start, Some("Europe/Prague")).unwrap(), lang)
    }

    #[test]
    fn czech_and_english() {
        let s = "2026-12-16T09:00:00"; // a Wednesday
        let cases = [
            ("FREQ=DAILY", "Každý den", "Every day"),
            ("FREQ=DAILY;INTERVAL=3", "Každé 3 dny", "Every 3 days"),
            ("FREQ=DAILY;INTERVAL=7", "Každé 7 dní", "Every 7 days"),
            ("FREQ=WEEKLY", "Každý týden", "Every week"),
            ("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", "Každý pracovní den", "Every weekday"),
            ("FREQ=WEEKLY;INTERVAL=2;BYDAY=WE,MO", "Každé 2 týdny v pondělí a středu", "Every 2 weeks on Monday and Wednesday"),
            ("FREQ=WEEKLY;BYDAY=WE,TH", "Každý týden ve středu a čtvrtek", "Every week on Wednesday and Thursday"),
            ("FREQ=MONTHLY", "Každý měsíc 16. dne", "Every month on day 16"),
            ("FREQ=MONTHLY;BYDAY=2WE", "Každý měsíc, druhá středa", "Every month on the second Wednesday"),
            ("FREQ=MONTHLY;BYDAY=-1FR", "Každý měsíc, poslední pátek", "Every month on the last Friday"),
            ("FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1", "Každý měsíc, první pondělí", "Every month on the first Monday"),
            ("FREQ=MONTHLY;BYMONTHDAY=-1", "Každý měsíc poslední den", "Every month on the last day"),
            ("FREQ=YEARLY", "Každý rok 16. prosince", "Every year on December 16"),
            ("FREQ=WEEKLY;COUNT=10", "Každý týden, celkem 10×", "Every week, 10 times"),
            ("FREQ=DAILY;UNTIL=20261231T225959Z", "Každý den, do 31. 12. 2026", "Every day, until Dec 31, 2026"),
            ("FREQ=YEARLY;BYWEEKNO=20", "Vlastní opakování", "Custom"),
        ];
        for (rule, cs, en) in cases {
            assert_eq!(d(rule, s, Lang::Cs), cs, "{rule}");
            assert_eq!(d(rule, s, Lang::En), en, "{rule}");
        }
    }

    #[test]
    fn broken_rule_is_custom() {
        assert_eq!(d("FREQ=NEVER", "2026-12-16T09:00:00", Lang::Cs), "Vlastní opakování");
    }
}
