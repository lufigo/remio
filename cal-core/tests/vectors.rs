//! Runs the shared vectors in tests/vectors through the JSON API, the same path the bindings use.

use cal_core::api::{self, BoundsOut, ExpandIn, ExpandOut, SeriesIn};
use serde::Deserialize;

#[derive(Deserialize)]
struct ExpandCase { name: String, input: ExpandIn, output: ExpandOut }
#[derive(Deserialize)]
struct ErrorCase { name: String, input: ExpandIn, error: String }
#[derive(Deserialize)]
struct BoundsCase { name: String, input: SeriesIn, output: BoundsOut }
#[derive(Deserialize)]
struct File { expand: Vec<ExpandCase>, expand_errors: Vec<ErrorCase>, bounds: Vec<BoundsCase> }

fn load() -> File {
    serde_json::from_str(include_str!("vectors/recurrence.json")).expect("vectors parse")
}

#[test]
fn expand_vectors() {
    for c in load().expand {
        let got = api::expand(&c.input).unwrap_or_else(|e| panic!("{}: {e}", c.name));
        assert_eq!(got, c.output, "{}", c.name);
    }
}

#[test]
fn expand_errors() {
    for c in load().expand_errors {
        let got = api::expand(&c.input).err().unwrap_or_else(|| panic!("{}: expected an error", c.name));
        assert_eq!(got.code(), c.error, "{}", c.name);
    }
}

#[test]
fn bounds_vectors() {
    for c in load().bounds {
        let got = api::bounds(&c.input).unwrap_or_else(|e| panic!("{}: {e}", c.name));
        assert_eq!(got, c.output, "{}", c.name);
    }
}
