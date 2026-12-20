//! WebAssembly bindings for the web and the Node server (D-098). Strings in, strings out: every call takes
//! a JSON request and returns `{"ok": …}` or `{"error": {"code", "message"}}`, so the hosts stay thin.
//! Built by `cal-core/tools/build-wasm.sh` (wasm-bindgen, targets `nodejs` and `web`).

use wasm_bindgen::prelude::wasm_bindgen;

use crate::api;

#[derive(serde::Deserialize)]
struct DescribeIn {
    rule: String,
    start: String,
    #[serde(default)]
    start_tz: Option<String>,
    lang: String,
}

/// Occurrences of a series in a range (`api::ExpandIn`).
#[wasm_bindgen]
pub fn expand(input: &str) -> String {
    api::envelope(api::parse_json(input).and_then(|i| api::expand(&i)))
}

/// First start and last end of a series in UTC (`api::SeriesIn`), for the server's range columns.
#[wasm_bindgen]
pub fn bounds(input: &str) -> String {
    api::envelope(api::parse_json(input).and_then(|i| api::bounds(&i)))
}

/// Checks times, zones and the rule of a series (`api::SeriesIn`).
#[wasm_bindgen]
pub fn validate(input: &str) -> String {
    api::envelope(api::parse_json(input).and_then(|i| api::validate(&i)))
}

/// Human text of a rule: `{"rule", "start", "start_tz", "lang"}`.
#[wasm_bindgen]
pub fn describe(input: &str) -> String {
    api::envelope(api::parse_json::<DescribeIn>(input).and_then(|i| api::describe(&i.rule, &i.start, i.start_tz.as_deref(), &i.lang)))
}

/// `.ics` to events: `{"ics"}` in, `ical::Parsed` out.
#[wasm_bindgen]
pub fn ics_parse(input: &str) -> String {
    api::envelope(api::parse_json(input).and_then(|i| api::ics_parse(&i)))
}

/// Events to `.ics`: `ical::WriteIn` in, the file text out.
#[wasm_bindgen]
pub fn ics_write(input: &str) -> String {
    api::envelope(api::parse_json(input).and_then(|i| api::ics_write(&i)))
}

/// Public holidays of a region: `{"region", "from", "to", "lang"}` in, `[{"date", "key", "name", "day_off"}]` out.
#[wasm_bindgen]
pub fn holidays(input: &str) -> String {
    api::envelope(api::parse_json(input).and_then(|i| api::holidays(&i)))
}

#[derive(serde::Deserialize)]
struct RegionsIn {
    lang: String,
}

/// Regions with holidays: `{"lang"}` in, `[{"code", "name"}]` out.
#[wasm_bindgen]
pub fn holiday_regions(input: &str) -> String {
    api::envelope(api::parse_json::<RegionsIn>(input).map(|i| crate::holidays::regions(crate::describe::Lang::from_tag(&i.lang))))
}
