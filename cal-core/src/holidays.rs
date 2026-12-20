//! Public holidays (D-093, stage 2): generated from the rules of each country, no download and no third party.
//! Only nationwide holidays: regional ones (German Länder, US states, Scotland) are left out. A holiday that is
//! not a day off (Slovakia keeps some state holidays as working days) comes with `day_off: false`. Where a
//! country moves the day off from a weekend (UK substitute days, US observed days), both days are listed.
//!
//! Rules follow the laws as of 2026; changes before 2000 are not tracked.

use chrono::{Datelike, Duration, NaiveDate, Weekday};
use serde::Serialize;

use crate::describe::Lang;
use crate::Error;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "uniffi", derive(uniffi::Record))]
pub struct Holiday {
    /// `YYYY-MM-DD`
    pub date: String,
    /// Stable within a region and year, e.g. `easter_monday`, `christmas_substitute`.
    pub key: String,
    pub name: String,
    pub day_off: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "uniffi", derive(uniffi::Record))]
pub struct Region {
    pub code: String,
    pub name: String,
}

/// Regions with their names in the given language, Czech and Slovak first.
const REGIONS: &[(&str, &str, &str)] = &[
    ("CZ", "Česko", "Czechia"),
    ("SK", "Slovensko", "Slovakia"),
    ("PL", "Polsko", "Poland"),
    ("DE", "Německo (celostátní)", "Germany (nationwide)"),
    ("AT", "Rakousko", "Austria"),
    ("GB", "Spojené království (Anglie a Wales)", "United Kingdom (England and Wales)"),
    ("US", "Spojené státy (federální)", "United States (federal)"),
];

pub fn regions(lang: Lang) -> Vec<Region> {
    REGIONS.iter().map(|(c, cs, en)| Region { code: c.to_string(), name: pick(lang, cs, en).to_string() }).collect()
}

pub fn is_region(code: &str) -> bool {
    REGIONS.iter().any(|(c, _, _)| *c == code)
}

/// Holidays of a region for the years `from..=to` (at most 50 years, 1900 to 2200), sorted by date.
pub fn holidays(region: &str, from: i32, to: i32, lang: Lang) -> Result<Vec<Holiday>, Error> {
    if !is_region(region) {
        return Err(Error::InvalidInput(format!("unknown region {region}")));
    }
    if from > to || from < 1900 || to > 2200 || to - from >= 50 {
        return Err(Error::InvalidInput("years must be within 1900 to 2200, at most 50 at once".into()));
    }
    let mut out = Vec::new();
    for y in from..=to {
        let mut year = Year { y, lang, out: Vec::new() };
        match region {
            "CZ" => cz(&mut year),
            "SK" => sk(&mut year),
            "PL" => pl(&mut year),
            "DE" => de(&mut year),
            "AT" => at(&mut year),
            "GB" => gb(&mut year),
            "US" => us(&mut year),
            _ => unreachable!(),
        }
        year.out.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
        out.extend(year.out.into_iter().map(|(d, key, name, day_off)| Holiday {
            date: d.format("%Y-%m-%d").to_string(),
            key,
            name,
            day_off,
        }));
    }
    Ok(out)
}

fn pick<'a>(lang: Lang, cs: &'a str, en: &'a str) -> &'a str {
    match lang {
        Lang::Cs => cs,
        Lang::En => en,
    }
}

struct Year {
    y: i32,
    lang: Lang,
    out: Vec<(NaiveDate, String, String, bool)>,
}

impl Year {
    fn ymd(&self, m: u32, d: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(self.y, m, d).expect("valid holiday date")
    }
    fn add(&mut self, date: NaiveDate, key: &str, cs: &str, en: &str, day_off: bool) {
        self.out.push((date, key.to_string(), pick(self.lang, cs, en).to_string(), day_off));
    }
    fn fixed(&mut self, m: u32, d: u32, key: &str, cs: &str, en: &str) {
        let date = self.ymd(m, d);
        self.add(date, key, cs, en, true);
    }
    /// Days from Easter Sunday.
    fn easter(&mut self, offset: i64, key: &str, cs: &str, en: &str) {
        let date = easter(self.y) + Duration::days(offset);
        self.add(date, key, cs, en, true);
    }
}

/// Easter Sunday of the Gregorian calendar (the anonymous algorithm, Meeus/Jones/Butcher).
pub fn easter(y: i32) -> NaiveDate {
    let a = y % 19;
    let b = y / 100;
    let c = y % 100;
    let d = b / 4;
    let e = b % 4;
    let f = (b + 8) / 25;
    let g = (b - f + 1) / 3;
    let h = (19 * a + b - d - g + 15) % 30;
    let i = c / 4;
    let k = c % 4;
    let l = (32 + 2 * e + 2 * i - h - k) % 7;
    let m = (a + 11 * h + 22 * l) / 451;
    let month = (h + l - 7 * m + 114) / 31;
    let day = (h + l - 7 * m + 114) % 31 + 1;
    NaiveDate::from_ymd_opt(y, month as u32, day as u32).expect("easter")
}

/// The `n`-th weekday of a month (1-based), or the last one with `n = -1`.
fn nth(y: i32, m: u32, wd: Weekday, n: i32) -> NaiveDate {
    if n > 0 {
        let first = NaiveDate::from_ymd_opt(y, m, 1).unwrap();
        let shift = (7 + wd.num_days_from_monday() as i64 - first.weekday().num_days_from_monday() as i64) % 7;
        first + Duration::days(shift + 7 * (n as i64 - 1))
    } else {
        let next = if m == 12 { NaiveDate::from_ymd_opt(y + 1, 1, 1) } else { NaiveDate::from_ymd_opt(y, m + 1, 1) }.unwrap();
        let last = next - Duration::days(1);
        let back = (7 + last.weekday().num_days_from_monday() as i64 - wd.num_days_from_monday() as i64) % 7;
        last - Duration::days(back)
    }
}

const NEW_YEAR: (&str, &str) = ("Nový rok", "New Year's Day");
const GOOD_FRIDAY: (&str, &str) = ("Velký pátek", "Good Friday");
const EASTER_SUNDAY: (&str, &str) = ("Velikonoční neděle", "Easter Sunday");
const EASTER_MONDAY: (&str, &str) = ("Velikonoční pondělí", "Easter Monday");
const LABOUR: (&str, &str) = ("Svátek práce", "Labour Day");
const ASCENSION: (&str, &str) = ("Nanebevstoupení Páně", "Ascension Day");
const WHIT_SUNDAY: (&str, &str) = ("Letnice", "Whit Sunday");
const WHIT_MONDAY: (&str, &str) = ("Svatodušní pondělí", "Whit Monday");
const CORPUS: (&str, &str) = ("Boží tělo", "Corpus Christi");
const EPIPHANY: (&str, &str) = ("Tři králové", "Epiphany");
const ASSUMPTION: (&str, &str) = ("Nanebevzetí Panny Marie", "Assumption Day");
const ALL_SAINTS: (&str, &str) = ("Všech svatých", "All Saints' Day");
const XMAS_EVE: (&str, &str) = ("Štědrý den", "Christmas Eve");
const XMAS: (&str, &str) = ("1. svátek vánoční", "Christmas Day");
const XMAS_2: (&str, &str) = ("2. svátek vánoční", "St Stephen's Day");

/// Czechia, law 245/2000 Coll.; Good Friday since 2016.
fn cz(y: &mut Year) {
    y.fixed(1, 1, "new_year", "Nový rok, Den obnovy samostatného českého státu", "New Year's Day, Restoration Day of the Independent Czech State");
    if y.y >= 2016 {
        y.easter(-2, "good_friday", GOOD_FRIDAY.0, GOOD_FRIDAY.1);
    }
    y.easter(1, "easter_monday", EASTER_MONDAY.0, EASTER_MONDAY.1);
    y.fixed(5, 1, "labour", LABOUR.0, LABOUR.1);
    y.fixed(5, 8, "victory", "Den vítězství", "Victory in Europe Day");
    y.fixed(7, 5, "cyril_methodius", "Den slovanských věrozvěstů Cyrila a Metoděje", "Saints Cyril and Methodius Day");
    y.fixed(7, 6, "jan_hus", "Den upálení mistra Jana Husa", "Jan Hus Day");
    y.fixed(9, 28, "statehood", "Den české státnosti", "St Wenceslas Day (Czech Statehood Day)");
    y.fixed(10, 28, "independence", "Den vzniku samostatného československého státu", "Independent Czechoslovak State Day");
    y.fixed(11, 17, "freedom", "Den boje za svobodu a demokracii", "Struggle for Freedom and Democracy Day");
    y.fixed(12, 24, "christmas_eve", XMAS_EVE.0, XMAS_EVE.1);
    y.fixed(12, 25, "christmas", XMAS.0, XMAS.1);
    y.fixed(12, 26, "st_stephen", XMAS_2.0, XMAS_2.1);
}

/// Slovakia, law 241/1993 Coll. as amended to 2026: 1 Sep is no day off since 2024, 17 Nov since 2025, 28 Oct
/// (a state holiday since 2021) never was; in 2026 also 8 May and 15 Sep are working days.
fn sk(y: &mut Year) {
    let yr = y.y;
    let state = |y: &mut Year, m: u32, d: u32, key: &str, cs: &str, en: &str, off: bool| {
        let date = y.ymd(m, d);
        y.add(date, key, cs, en, off)
    };
    state(y, 1, 1, "republic", "Den vzniku Slovenské republiky", "Day of the Establishment of the Slovak Republic", true);
    y.fixed(1, 6, "epiphany", EPIPHANY.0, EPIPHANY.1);
    y.easter(-2, "good_friday", GOOD_FRIDAY.0, GOOD_FRIDAY.1);
    y.easter(1, "easter_monday", EASTER_MONDAY.0, EASTER_MONDAY.1);
    y.fixed(5, 1, "labour", LABOUR.0, LABOUR.1);
    state(y, 5, 8, "victory", "Den vítězství nad fašismem", "Day of Victory over Fascism", yr != 2026);
    state(y, 7, 5, "cyril_methodius", "Svatý Cyril a Metoděj", "Saints Cyril and Methodius Day", true);
    state(y, 8, 29, "uprising", "Výročí Slovenského národního povstání", "Slovak National Uprising Anniversary", true);
    state(y, 9, 1, "constitution", "Den Ústavy Slovenské republiky", "Constitution Day", yr < 2024);
    state(y, 9, 15, "our_lady", "Sedmibolestná Panna Maria", "Our Lady of Sorrows", yr != 2026);
    if yr >= 2021 {
        state(y, 10, 28, "czechoslovak_state", "Den vzniku samostatného česko-slovenského státu", "Day of the Establishment of the Independent Czech-Slovak State", false);
    }
    y.fixed(11, 1, "all_saints", ALL_SAINTS.0, ALL_SAINTS.1);
    state(y, 11, 17, "freedom", "Den boje za svobodu a demokracii", "Struggle for Freedom and Democracy Day", yr < 2025);
    y.fixed(12, 24, "christmas_eve", XMAS_EVE.0, XMAS_EVE.1);
    y.fixed(12, 25, "christmas", XMAS.0, XMAS.1);
    y.fixed(12, 26, "st_stephen", XMAS_2.0, XMAS_2.1);
}

/// Poland: Epiphany since 2011, Christmas Eve since 2025.
fn pl(y: &mut Year) {
    y.fixed(1, 1, "new_year", NEW_YEAR.0, NEW_YEAR.1);
    if y.y >= 2011 {
        y.fixed(1, 6, "epiphany", EPIPHANY.0, EPIPHANY.1);
    }
    y.easter(0, "easter_sunday", EASTER_SUNDAY.0, EASTER_SUNDAY.1);
    y.easter(1, "easter_monday", EASTER_MONDAY.0, EASTER_MONDAY.1);
    y.fixed(5, 1, "labour", LABOUR.0, LABOUR.1);
    y.fixed(5, 3, "constitution", "Den ústavy 3. května", "Constitution Day");
    y.easter(49, "whit_sunday", WHIT_SUNDAY.0, WHIT_SUNDAY.1);
    y.easter(60, "corpus_christi", CORPUS.0, CORPUS.1);
    y.fixed(8, 15, "assumption", ASSUMPTION.0, ASSUMPTION.1);
    y.fixed(11, 1, "all_saints", ALL_SAINTS.0, ALL_SAINTS.1);
    y.fixed(11, 11, "independence", "Den nezávislosti", "Independence Day");
    if y.y >= 2025 {
        y.fixed(12, 24, "christmas_eve", XMAS_EVE.0, XMAS_EVE.1);
    }
    y.fixed(12, 25, "christmas", XMAS.0, XMAS.1);
    y.fixed(12, 26, "st_stephen", XMAS_2.0, XMAS_2.1);
}

/// Germany, the holidays of every Land (and the one-off Reformation Day of 2017).
fn de(y: &mut Year) {
    y.fixed(1, 1, "new_year", NEW_YEAR.0, NEW_YEAR.1);
    y.easter(-2, "good_friday", GOOD_FRIDAY.0, GOOD_FRIDAY.1);
    y.easter(1, "easter_monday", EASTER_MONDAY.0, EASTER_MONDAY.1);
    y.fixed(5, 1, "labour", LABOUR.0, LABOUR.1);
    y.easter(39, "ascension", ASCENSION.0, ASCENSION.1);
    y.easter(50, "whit_monday", WHIT_MONDAY.0, WHIT_MONDAY.1);
    y.fixed(10, 3, "unity", "Den německé jednoty", "German Unity Day");
    if y.y == 2017 {
        y.fixed(10, 31, "reformation", "Den reformace", "Reformation Day");
    }
    y.fixed(12, 25, "christmas", XMAS.0, XMAS.1);
    y.fixed(12, 26, "st_stephen", XMAS_2.0, XMAS_2.1);
}

fn at(y: &mut Year) {
    y.fixed(1, 1, "new_year", NEW_YEAR.0, NEW_YEAR.1);
    y.fixed(1, 6, "epiphany", EPIPHANY.0, EPIPHANY.1);
    y.easter(1, "easter_monday", EASTER_MONDAY.0, EASTER_MONDAY.1);
    y.fixed(5, 1, "labour", "Státní svátek", "National Holiday (Labour Day)");
    y.easter(39, "ascension", ASCENSION.0, ASCENSION.1);
    y.easter(50, "whit_monday", WHIT_MONDAY.0, WHIT_MONDAY.1);
    y.easter(60, "corpus_christi", CORPUS.0, CORPUS.1);
    y.fixed(8, 15, "assumption", ASSUMPTION.0, ASSUMPTION.1);
    y.fixed(10, 26, "national", "Rakouský národní svátek", "Austrian National Day");
    y.fixed(11, 1, "all_saints", ALL_SAINTS.0, ALL_SAINTS.1);
    y.fixed(12, 8, "immaculate", "Neposkvrněné početí Panny Marie", "Immaculate Conception");
    y.fixed(12, 25, "christmas", XMAS.0, XMAS.1);
    y.fixed(12, 26, "st_stephen", XMAS_2.0, XMAS_2.1);
}

fn weekend(d: NaiveDate) -> bool {
    matches!(d.weekday(), Weekday::Sat | Weekday::Sun)
}

/// England and Wales bank holidays, with substitute days and the one-off ones since 2000.
fn gb(y: &mut Year) {
    let yr = y.y;
    let sub = |y: &mut Year, d: NaiveDate, key: &str, cs: &str, en: &str| {
        y.add(d, &format!("{key}_substitute"), &format!("{cs} (náhradní volno)"), &format!("{en} (substitute day)"), true);
    };
    let ny = y.ymd(1, 1);
    y.fixed(1, 1, "new_year", NEW_YEAR.0, NEW_YEAR.1);
    if weekend(ny) {
        sub(y, nth(yr, 1, Weekday::Mon, 1), "new_year", NEW_YEAR.0, NEW_YEAR.1);
    }
    y.easter(-2, "good_friday", GOOD_FRIDAY.0, GOOD_FRIDAY.1);
    y.easter(1, "easter_monday", EASTER_MONDAY.0, EASTER_MONDAY.1);
    // moved to VE Day in 2020 (75th anniversary)
    let early_may = if yr == 2020 { y.ymd(5, 8) } else { nth(yr, 5, Weekday::Mon, 1) };
    y.add(early_may, "early_may", "Květnový státní svátek", "Early May bank holiday", true);
    let spring = match yr {
        2002 => y.ymd(6, 4),
        2012 => y.ymd(6, 4),
        2022 => y.ymd(6, 2),
        _ => nth(yr, 5, Weekday::Mon, -1),
    };
    y.add(spring, "spring", "Jarní státní svátek", "Spring bank holiday", true);
    let summer = nth(yr, 8, Weekday::Mon, -1);
    y.add(summer, "summer", "Letní státní svátek", "Summer bank holiday", true);
    for (date, key, cs, en) in [
        ((2002, 6, 3), "golden_jubilee", "Zlaté jubileum královny", "Golden Jubilee of Elizabeth II"),
        ((2011, 4, 29), "royal_wedding", "Královská svatba", "Wedding of Prince William and Catherine Middleton"),
        ((2012, 6, 5), "diamond_jubilee", "Diamantové jubileum královny", "Diamond Jubilee of Elizabeth II"),
        ((2022, 6, 3), "platinum_jubilee", "Platinové jubileum královny", "Platinum Jubilee of Elizabeth II"),
        ((2022, 9, 19), "state_funeral", "Státní pohřeb královny Alžběty II.", "State Funeral of Queen Elizabeth II"),
        ((2023, 5, 8), "coronation", "Korunovace krále Karla III.", "Coronation of King Charles III"),
    ] {
        if date.0 == yr {
            let d = y.ymd(date.1, date.2);
            y.add(d, key, cs, en, true);
        }
    }
    let xmas = y.ymd(12, 25);
    y.fixed(12, 25, "christmas", XMAS.0, XMAS.1);
    y.fixed(12, 26, "boxing_day", "Druhý svátek vánoční (Boxing Day)", "Boxing Day");
    match xmas.weekday() {
        // Christmas on Saturday: Monday for Christmas, Tuesday for Boxing Day
        Weekday::Sat => {
            sub(y, y.ymd(12, 27), "christmas", XMAS.0, XMAS.1);
            sub(y, y.ymd(12, 28), "boxing_day", "Druhý svátek vánoční (Boxing Day)", "Boxing Day");
        }
        // on Sunday: Boxing Day stays on Monday, Christmas moves to Tuesday
        Weekday::Sun => sub(y, y.ymd(12, 27), "christmas", XMAS.0, XMAS.1),
        // Boxing Day on Saturday
        Weekday::Fri => sub(y, y.ymd(12, 28), "boxing_day", "Druhý svátek vánoční (Boxing Day)", "Boxing Day"),
        _ => {}
    }
}

/// US federal holidays; a fixed one on Saturday is observed the Friday before, on Sunday the Monday after.
fn us(y: &mut Year) {
    let yr = y.y;
    let fixed_observed = |y: &mut Year, m: u32, d: u32, key: &str, cs: &str, en: &str| {
        let date = y.ymd(m, d);
        y.add(date, key, cs, en, true);
        let observed = match date.weekday() {
            Weekday::Sat => Some(date - Duration::days(1)),
            Weekday::Sun => Some(date + Duration::days(1)),
            _ => None,
        };
        if let Some(o) = observed {
            y.add(o, &format!("{key}_observed"), &format!("{cs} (náhradní volno)"), &format!("{en} (observed)"), true);
        }
    };
    fixed_observed(y, 1, 1, "new_year", NEW_YEAR.0, NEW_YEAR.1);
    y.add(nth(yr, 1, Weekday::Mon, 3), "mlk", "Den Martina Luthera Kinga", "Martin Luther King Jr. Day", true);
    y.add(nth(yr, 2, Weekday::Mon, 3), "washington", "Washingtonovy narozeniny", "Washington's Birthday", true);
    y.add(nth(yr, 5, Weekday::Mon, -1), "memorial", "Den obětí války", "Memorial Day", true);
    if yr >= 2021 {
        fixed_observed(y, 6, 19, "juneteenth", "Juneteenth", "Juneteenth National Independence Day");
    }
    fixed_observed(y, 7, 4, "independence", "Den nezávislosti", "Independence Day");
    y.add(nth(yr, 9, Weekday::Mon, 1), "labor", "Svátek práce", "Labor Day", true);
    y.add(nth(yr, 10, Weekday::Mon, 2), "columbus", "Kolumbův den", "Columbus Day", true);
    fixed_observed(y, 11, 11, "veterans", "Den veteránů", "Veterans Day");
    y.add(nth(yr, 11, Weekday::Thu, 4), "thanksgiving", "Díkůvzdání", "Thanksgiving Day", true);
    fixed_observed(y, 12, 25, "christmas", "Vánoce", "Christmas Day");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn days(region: &str, y: i32) -> Vec<(String, bool)> {
        holidays(region, y, y, Lang::Cs).unwrap().into_iter().map(|h| (h.date, h.day_off)).collect()
    }

    #[test]
    fn easter_dates() {
        for (y, m, d) in [(2000, 4, 23), (2016, 3, 27), (2019, 4, 21), (2024, 3, 31), (2025, 4, 20), (2026, 4, 5), (2027, 3, 28), (2038, 4, 25), (2285, 3, 22)] {
            assert_eq!(easter(y), NaiveDate::from_ymd_opt(y, m, d).unwrap(), "{y}");
        }
    }

    #[test]
    fn czech_2026() {
        let got: Vec<String> = holidays("CZ", 2026, 2026, Lang::Cs).unwrap().into_iter().map(|h| h.date).collect();
        assert_eq!(got, ["2026-01-01", "2026-04-03", "2026-04-06", "2026-05-01", "2026-05-08", "2026-07-05", "2026-07-06",
            "2026-09-28", "2026-10-28", "2026-11-17", "2026-12-24", "2026-12-25", "2026-12-26"]);
        assert!(!days("CZ", 2015).iter().any(|d| d.0 == "2015-04-03"), "no Good Friday before 2016");
        assert_eq!(holidays("CZ", 2026, 2026, Lang::En).unwrap()[2].name, "Easter Monday");
    }

    #[test]
    fn slovak_days_off_follow_the_law() {
        let d = days("SK", 2026);
        let off = |date: &str| d.iter().find(|x| x.0 == date).map(|x| x.1);
        assert_eq!(off("2026-01-06"), Some(true));
        assert_eq!(off("2026-04-03"), Some(true));
        assert_eq!(off("2026-05-08"), Some(false));
        assert_eq!(off("2026-09-01"), Some(false));
        assert_eq!(off("2026-09-15"), Some(false));
        assert_eq!(off("2026-10-28"), Some(false));
        assert_eq!(off("2026-11-17"), Some(false));
        assert_eq!(d.iter().filter(|x| x.1).count(), 11);
        let d27 = days("SK", 2027);
        assert_eq!(d27.iter().filter(|x| x.1).count(), 13);
        assert_eq!(days("SK", 2023).iter().filter(|x| x.1).count(), 15);
    }

    #[test]
    fn moving_and_substitute_days() {
        let pl = days("PL", 2026);
        assert!(pl.iter().any(|x| x.0 == "2026-06-04"), "Corpus Christi");
        assert!(pl.iter().any(|x| x.0 == "2026-12-24"));
        let de: Vec<String> = days("DE", 2026).into_iter().map(|x| x.0).collect();
        assert!(de.contains(&"2026-05-14".to_string()) && de.contains(&"2026-05-25".to_string()));
        // UK 2021: Christmas Saturday, Boxing Day Sunday, substitutes on 27 and 28 Dec; 2022 Jan 1 Saturday, substitute 3 Jan
        let gb21: Vec<String> = days("GB", 2021).into_iter().map(|x| x.0).collect();
        assert!(gb21.contains(&"2021-12-27".to_string()) && gb21.contains(&"2021-12-28".to_string()));
        let gb22: Vec<String> = days("GB", 2022).into_iter().map(|x| x.0).collect();
        assert!(gb22.contains(&"2022-01-03".to_string()) && gb22.contains(&"2022-06-02".to_string()) && gb22.contains(&"2022-09-19".to_string()));
        assert_eq!(gb22.iter().filter(|d| d.as_str() == "2022-05-30").count(), 0, "spring holiday moved");
        // US 2026: Independence Day on Saturday, observed Friday 3 July; Thanksgiving 26 Nov
        let us: Vec<String> = days("US", 2026).into_iter().map(|x| x.0).collect();
        assert!(us.contains(&"2026-07-03".to_string()) && us.contains(&"2026-11-26".to_string()) && us.contains(&"2026-01-19".to_string()));
    }

    #[test]
    fn keys_are_unique_within_a_year_and_input_is_checked() {
        for (r, _, _) in REGIONS {
            for y in 2000..=2040 {
                let h = holidays(r, y, y, Lang::En).unwrap();
                let mut keys: Vec<&str> = h.iter().map(|x| x.key.as_str()).collect();
                keys.sort();
                keys.dedup();
                assert_eq!(keys.len(), h.len(), "{r} {y}");
            }
        }
        assert!(holidays("XX", 2026, 2026, Lang::En).is_err());
        assert!(holidays("CZ", 2026, 2100, Lang::En).is_err());
        assert!(holidays("CZ", 2027, 2026, Lang::En).is_err());
        assert_eq!(regions(Lang::Cs)[0].name, "Česko");
    }
}
