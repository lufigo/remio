// Writes a Rust-edited document to $DUMP_OUT as hex so tools/check-rust-to-yjs.mjs can read it with real Yjs.
use yrs_bridge::{AttrKv, YrsDoc};

#[test]
fn dump_rust_edited_doc() {
    let Ok(out) = std::env::var("DUMP_OUT") else { return };
    let d = YrsDoc::new();
    d.apply_update(hex(include_str!("vector1.json"))).unwrap();
    d.text_insert("default".into(), vec![0, 0], 5, "!".into(), vec![]).unwrap();
    d.insert_element("default".into(), vec![], 1, "paragraph".into(), vec![]).unwrap();
    d.insert_text_node("default".into(), vec![1], 0).unwrap();
    d.text_insert("default".into(), vec![1, 0], 0, "new".into(), vec![AttrKv { key: "bold".into(), value: "{}".into() }]).unwrap();
    let s: String = d.encode_state().iter().map(|b| format!("{b:02x}")).collect();
    std::fs::write(out, s).unwrap();
}

fn hex(json: &str) -> Vec<u8> {
    let v: serde_json::Value = serde_json::from_str(json).unwrap();
    let s = v["update"].as_str().unwrap();
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
}
