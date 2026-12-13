use std::sync::{Arc, Mutex};
use yrs_bridge::{AttrKv, UpdateListener, YrsDoc};

fn vector() -> (Vec<u8>, Vec<u8>) {
    let v: serde_json::Value = serde_json::from_str(include_str!("vector1.json")).unwrap();
    let hex = |k: &str| {
        let s = v[k].as_str().unwrap();
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    };
    (hex("update"), hex("stateVector"))
}

fn tree(d: &YrsDoc) -> serde_json::Value {
    serde_json::from_str(&d.fragment_json("default".into())).unwrap()
}

#[test]
fn reads_a_document_written_by_yjs() {
    let (update, _) = vector();
    let d = YrsDoc::new();
    d.apply_update(update).unwrap();
    let t = tree(&d);
    assert_eq!(t[0]["tag"], "heading");
    assert_eq!(t[0]["attrs"]["level"], 2);
    assert_eq!(t[0]["children"][0]["runs"][0]["text"], "Title");
    let runs = &t[1]["children"][0]["runs"];
    assert_eq!(runs[1]["text"], "bold");
    assert_eq!(runs[1]["attrs"]["bold"], serde_json::json!({}));
    assert_eq!(runs[3]["attrs"]["link"]["href"], "https://x.cz");
    assert_eq!(t[2]["tag"], "taskList");
    assert_eq!(t[2]["children"][0]["attrs"]["checked"], true);
    assert_eq!(t[3]["children"][1]["tag"], "noteLink");
    assert_eq!(t[3]["children"][1]["attrs"]["title"], "Other");
    let props: serde_json::Value = serde_json::from_str(&d.map_json("props".into())).unwrap();
    assert_eq!(props["tags"], serde_json::json!(["a", "b"]));
    assert_eq!(props["done"], true);
}

struct Collect(Mutex<Vec<Vec<u8>>>);
impl UpdateListener for Collect {
    fn on_update(&self, u: Vec<u8>) {
        self.0.lock().unwrap().push(u);
    }
}

#[test]
fn local_edits_emit_updates_that_converge_on_another_doc() {
    let (update, sv) = vector();
    let a = YrsDoc::new();
    a.apply_update(update).unwrap();
    let got = Arc::new(Collect(Mutex::new(vec![])));
    let _sub = a.observe_updates(got.clone());

    // type into the "Title" text node, add a new paragraph with bold text
    a.text_insert("default".into(), vec![0, 0], 5, "!".into(), vec![]).unwrap();
    a.insert_element("default".into(), vec![], 1, "paragraph".into(), vec![]).unwrap();
    a.insert_text_node("default".into(), vec![1], 0).unwrap();
    a.text_insert("default".into(), vec![1, 0], 0, "new".into(), vec![AttrKv { key: "bold".into(), value: "{}".into() }]).unwrap();
    a.map_set("props".into(), "done".into(), "false".into()).unwrap();
    a.map_set("props".into(), "tmp".into(), "1".into()).unwrap();
    a.map_remove("props".into(), "tmp".into());
    assert!(!a.map_json("props".into()).contains("tmp"));

    let b = YrsDoc::new();
    b.apply_update(a.encode_diff(vec![0]).unwrap()).unwrap(); // sv "0" = empty state vector
    assert_eq!(tree(&a), tree(&b));
    assert_eq!(tree(&b)[0]["children"][0]["runs"][0]["text"], "Title!");
    assert_eq!(tree(&b)[1]["children"][0]["runs"][0]["text"], "new");
    assert!(got.0.lock().unwrap().len() >= 5);

    // incremental diff against a peer that has the original state
    let c = YrsDoc::new();
    c.apply_update(vector().0).unwrap();
    c.apply_update(a.encode_diff(sv).unwrap()).unwrap();
    assert_eq!(tree(&a), tree(&c));
}

#[test]
fn bad_path_and_bad_update_are_errors() {
    let d = YrsDoc::new();
    assert!(d.apply_update(vec![255, 255, 255]).is_err());
    assert!(d.text_insert("default".into(), vec![3], 0, "x".into(), vec![]).is_err());
}

#[test]
fn offsets_are_utf16_not_bytes() {
    let d = YrsDoc::new();
    d.insert_element("default".into(), vec![], 0, "paragraph".into(), vec![]).unwrap();
    d.insert_text_node("default".into(), vec![0], 0).unwrap();
    d.text_insert("default".into(), vec![0, 0], 0, "čau 😀".into(), vec![]).unwrap();
    // "čau " is 4 units and the emoji 2 (surrogate pair): offset 4 is before the emoji, 6 the end
    d.text_insert("default".into(), vec![0, 0], 4, "!".into(), vec![]).unwrap();
    d.text_remove("default".into(), vec![0, 0], 0, 1).unwrap();
    assert_eq!(tree(&d)[0]["children"][0]["runs"][0]["text"], "au !😀");
}

#[test]
fn format_sets_and_clears_marks() {
    let d = YrsDoc::new();
    let f = || "default".to_string();
    d.insert_element(f(), vec![], 0, "paragraph".into(), vec![]).unwrap();
    d.insert_text_node(f(), vec![0], 0).unwrap();
    d.text_insert(f(), vec![0, 0], 0, "one two".into(), vec![]).unwrap();
    d.text_format(f(), vec![0, 0], 4, 3, vec![AttrKv { key: "bold".into(), value: "{}".into() }]).unwrap();
    let runs = tree(&d)[0]["children"][0]["runs"].clone();
    assert_eq!(runs[0]["text"], "one ");
    assert_eq!(runs[1]["text"], "two");
    assert_eq!(runs[1]["attrs"]["bold"], serde_json::json!({}));
    d.text_format(f(), vec![0, 0], 0, 7, vec![AttrKv { key: "bold".into(), value: "null".into() }]).unwrap();
    let runs = tree(&d)[0]["children"][0]["runs"].clone();
    assert_eq!(runs.as_array().unwrap().len(), 1);
    assert_eq!(runs[0]["text"], "one two");
    assert!(d.text_format(f(), vec![0], 0, 1, vec![]).is_err());
}

#[test]
fn sticky_positions_follow_concurrent_edits_and_read_yjs_json() {
    let a = YrsDoc::new();
    a.insert_element("default".into(), vec![], 0, "paragraph".into(), vec![]).unwrap();
    a.insert_text_node("default".into(), vec![0], 0).unwrap();
    a.text_insert("default".into(), vec![0, 0], 0, "hello world".into(), vec![]).unwrap();
    // the caret after "hello"
    let json = a.sticky_index("default".into(), vec![0, 0], 5, true).unwrap();
    let v: serde_json::Value = serde_json::from_str(&json).unwrap();
    assert_eq!(v["assoc"], -1);
    assert!(v["item"]["client"].is_u64());
    // someone types before it: the position moves with the text
    let b = YrsDoc::new();
    b.apply_update(a.encode_state()).unwrap();
    b.text_insert("default".into(), vec![0, 0], 0, ">> ".into(), vec![]).unwrap();
    a.apply_update(b.encode_diff(a.encode_state_vector()).unwrap()).unwrap();
    let p = a.sticky_resolve("default".into(), json.clone()).unwrap();
    assert_eq!((p.path, p.index), (vec![0, 0], 8));
    // the shape Yjs writes (`type` and `tname` present, null or not) reads the same
    let yjs = format!(r#"{{"type":null,"tname":null,"item":{},"assoc":-1}}"#, v["item"]);
    assert_eq!(a.sticky_resolve("default".into(), yjs).unwrap().index, 8);
    // a position at the start of the fragment (Yjs: tname only)
    let root = a.sticky_resolve("default".into(), r#"{"type":null,"tname":"default","item":null,"assoc":-1}"#.into()).unwrap();
    assert_eq!((root.path, root.index), (vec![], 0));
    // between children of an element
    let el = a.sticky_index("default".into(), vec![0], 0, false).unwrap();
    let p = a.sticky_resolve("default".into(), el).unwrap();
    assert_eq!((p.path, p.index), (vec![0], 0));
    assert!(a.sticky_resolve("default".into(), "nonsense".into()).is_none());
}
