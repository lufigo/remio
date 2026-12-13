//! Thin UniFFI wrapper over yrs: just what the remio notes editor needs (D-064).
//! The document layout mirrors the web: XmlFragment "default" (Tiptap schema) and Map "props".

use std::sync::Arc;
use yrs::types::text::YChange;
use yrs::types::xml::XmlOut;
use yrs::updates::decoder::Decode;
use yrs::updates::encoder::Encode;
use yrs::branch::BranchPtr;
use yrs::{
    Any, Assoc, Doc, GetString, IndexedSequence, Out, Map, ReadTxn, StateVector, StickyIndex, Text, Transact, Update, Xml,
    XmlElementPrelim, XmlFragment, XmlTextPrelim,
};
use serde_json::{json, Map as JsonMap, Value};

uniffi::setup_scaffolding!();

static NEXT_SUB: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[derive(Debug, thiserror::Error, uniffi::Error)]
pub enum YrsError {
    #[error("decode: {0}")]
    Decode(String),
    #[error("apply: {0}")]
    Apply(String),
    #[error("bad path or index")]
    BadPath,
}

/// Receives every local or remote update as a Yjs v1 binary update.
#[uniffi::export(with_foreign)]
pub trait UpdateListener: Send + Sync {
    fn on_update(&self, update: Vec<u8>);
}

#[derive(uniffi::Object)]
pub struct Subscription {
    doc: Doc,
    key: String,
}

#[uniffi::export]
impl Subscription {
    pub fn cancel(&self) {
        let _ = self.doc.unobserve_update_v1(self.key.as_str());
    }
}

#[derive(uniffi::Object)]
pub struct YrsDoc {
    doc: Doc,
}

#[uniffi::export]
impl YrsDoc {
    #[uniffi::constructor]
    pub fn new() -> Arc<Self> {
        // Yjs counts text offsets in UTF-16 code units, which is also what Kotlin strings use; yrs defaults to bytes.
        let doc = Doc::with_options(yrs::Options { offset_kind: yrs::OffsetKind::Utf16, ..Default::default() });
        Arc::new(Self { doc })
    }

    pub fn apply_update(&self, update: Vec<u8>) -> Result<(), YrsError> {
        let u = Update::decode_v1(&update).map_err(|e| YrsError::Decode(e.to_string()))?;
        self.doc
            .transact_mut()
            .apply_update(u)
            .map_err(|e| YrsError::Apply(e.to_string()))
    }

    pub fn encode_state_vector(&self) -> Vec<u8> {
        self.doc.transact().state_vector().encode_v1()
    }

    pub fn encode_diff(&self, state_vector: Vec<u8>) -> Result<Vec<u8>, YrsError> {
        let sv = StateVector::decode_v1(&state_vector).map_err(|e| YrsError::Decode(e.to_string()))?;
        Ok(self.doc.transact().encode_diff_v1(&sv))
    }

    pub fn encode_state(&self) -> Vec<u8> {
        self.encode_diff(StateVector::default().encode_v1()).unwrap_or_default()
    }

    pub fn observe_updates(&self, listener: Arc<dyn UpdateListener>) -> Arc<Subscription> {
        let key = format!("listener-{}", NEXT_SUB.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
        self.doc
            .observe_update_v1(key.as_str(), move |_, e| listener.on_update(e.update.clone()))
            .expect("observe_update_v1");
        Arc::new(Subscription { doc: self.doc.clone(), key })
    }

    /// The whole fragment as JSON: elements `{t:"el",tag,attrs,children}`, text `{t:"text",runs:[{text,attrs}]}`.
    pub fn fragment_json(&self, name: String) -> String {
        let frag = self.doc.get_or_insert_xml_fragment(name.as_str());
        let txn = self.doc.transact();
        let kids: Vec<Value> = frag.children(&txn).map(|c| xml_json(&txn, c)).collect();
        Value::Array(kids).to_string()
    }

    /// The map as JSON (values become JSON, shared types are rendered recursively).
    pub fn map_json(&self, name: String) -> String {
        let map = self.doc.get_or_insert_map(name.as_str());
        let txn = self.doc.transact();
        let mut o = JsonMap::new();
        for (k, v) in map.iter(&txn) {
            o.insert(k.to_string(), out_json(&txn, v));
        }
        Value::Object(o).to_string()
    }

    /// Sets a map entry from a JSON value (props editing).
    pub fn map_set(&self, name: String, key: String, json_value: String) -> Result<(), YrsError> {
        let any = parse_any(&json_value)?;
        let map = self.doc.get_or_insert_map(name.as_str());
        map.insert(&mut self.doc.transact_mut(), key, any);
        Ok(())
    }

    /// Removes a map entry (the row of a property leaves the note).
    pub fn map_remove(&self, name: String, key: String) {
        let map = self.doc.get_or_insert_map(name.as_str());
        map.remove(&mut self.doc.transact_mut(), &key);
    }

    /// Inserts an empty element at `index` under the node at `path` (child indices from the fragment root).
    pub fn insert_element(
        &self,
        fragment: String,
        path: Vec<u32>,
        index: u32,
        tag: String,
        attrs: Vec<AttrKv>,
    ) -> Result<(), YrsError> {
        let frag = self.doc.get_or_insert_xml_fragment(fragment.as_str());
        let mut txn = self.doc.transact_mut();
        let el = XmlElementPrelim::empty(tag);
        let inserted = match resolve(&txn, &frag, &path)? {
            Node::Frag(f) => f.insert(&mut txn, index, el),
            Node::El(e) => e.insert(&mut txn, index, el),
            Node::Text(_) => return Err(YrsError::BadPath),
        };
        for a in attrs {
            inserted.insert_attribute(&mut txn, a.key, parse_any(&a.value)?);
        }
        Ok(())
    }

    /// Inserts an empty text node at `index` under the node at `path`.
    pub fn insert_text_node(&self, fragment: String, path: Vec<u32>, index: u32) -> Result<(), YrsError> {
        let frag = self.doc.get_or_insert_xml_fragment(fragment.as_str());
        let mut txn = self.doc.transact_mut();
        match resolve(&txn, &frag, &path)? {
            Node::Frag(f) => f.insert(&mut txn, index, XmlTextPrelim::new("")),
            Node::El(e) => e.insert(&mut txn, index, XmlTextPrelim::new("")),
            Node::Text(_) => return Err(YrsError::BadPath),
        };
        Ok(())
    }

    /// Inserts `text` at character `offset` into the text node at `path`, with formatting attributes (marks).
    pub fn text_insert(&self, fragment: String, path: Vec<u32>, offset: u32, text: String, marks: Vec<AttrKv>) -> Result<(), YrsError> {
        let frag = self.doc.get_or_insert_xml_fragment(fragment.as_str());
        let mut txn = self.doc.transact_mut();
        let Node::Text(t) = resolve(&txn, &frag, &path)? else { return Err(YrsError::BadPath) };
        if marks.is_empty() {
            t.insert(&mut txn, offset, &text);
        } else {
            let attrs = marks
                .into_iter()
                .map(|m| Ok((m.key.into(), parse_any(&m.value)?)))
                .collect::<Result<_, YrsError>>()?;
            t.insert_with_attributes(&mut txn, offset, &text, attrs);
        }
        Ok(())
    }

    /// Sets or clears formatting attributes (marks) over `len` characters from `offset`: a `null` value removes the mark.
    pub fn text_format(&self, fragment: String, path: Vec<u32>, offset: u32, len: u32, marks: Vec<AttrKv>) -> Result<(), YrsError> {
        let attrs = marks
            .into_iter()
            .map(|m| Ok((m.key.into(), parse_any(&m.value)?)))
            .collect::<Result<_, YrsError>>()?;
        let frag = self.doc.get_or_insert_xml_fragment(fragment.as_str());
        let mut txn = self.doc.transact_mut();
        let Node::Text(t) = resolve(&txn, &frag, &path)? else { return Err(YrsError::BadPath) };
        t.format(&mut txn, offset, len, attrs);
        Ok(())
    }

    pub fn text_remove(&self, fragment: String, path: Vec<u32>, offset: u32, len: u32) -> Result<(), YrsError> {
        let frag = self.doc.get_or_insert_xml_fragment(fragment.as_str());
        let mut txn = self.doc.transact_mut();
        let Node::Text(t) = resolve(&txn, &frag, &path)? else { return Err(YrsError::BadPath) };
        t.remove_range(&mut txn, offset, len);
        Ok(())
    }

    /// Removes `len` children starting at `index` under the node at `path`.
    pub fn remove_children(&self, fragment: String, path: Vec<u32>, index: u32, len: u32) -> Result<(), YrsError> {
        let frag = self.doc.get_or_insert_xml_fragment(fragment.as_str());
        let mut txn = self.doc.transact_mut();
        match resolve(&txn, &frag, &path)? {
            Node::Frag(f) => f.remove_range(&mut txn, index, len),
            Node::El(e) => e.remove_range(&mut txn, index, len),
            Node::Text(_) => return Err(YrsError::BadPath),
        };
        Ok(())
    }

    pub fn set_attribute(&self, fragment: String, path: Vec<u32>, key: String, json_value: String) -> Result<(), YrsError> {
        let value = parse_any(&json_value)?;
        let frag = self.doc.get_or_insert_xml_fragment(fragment.as_str());
        let mut txn = self.doc.transact_mut();
        match resolve(&txn, &frag, &path)? {
            Node::El(e) => {
                e.insert_attribute(&mut txn, key, value);
            }
            _ => return Err(YrsError::BadPath),
        }
        Ok(())
    }

    /// A position that moves with concurrent edits, as the JSON of a Yjs `RelativePosition` (what the web editor puts
    /// into the awareness `cursor`). `index` counts UTF-16 units in the text node at `path`, or children of the element
    /// there. `before`: stick to what precedes the index (Yjs assoc -1, the web's choice inside text).
    pub fn sticky_index(&self, fragment: String, path: Vec<u32>, index: u32, before: bool) -> Result<String, YrsError> {
        let frag = self.doc.get_or_insert_xml_fragment(fragment.as_str());
        let txn = self.doc.transact();
        let assoc = if before { Assoc::Before } else { Assoc::After };
        let s = match resolve(&txn, &frag, &path)? {
            Node::Frag(f) => f.sticky_index(&txn, index, assoc),
            Node::El(e) => e.sticky_index(&txn, index, assoc),
            Node::Text(t) => t.sticky_index(&txn, index, assoc),
        }
        .ok_or(YrsError::BadPath)?;
        serde_json::to_string(&s).map_err(|e| YrsError::Decode(e.to_string()))
    }

    /// Where a relative position (JSON from `sticky_index` or from Yjs) is now: the node it lies in and the index
    /// there. None when it cannot be read or points outside the fragment.
    pub fn sticky_resolve(&self, fragment: String, json: String) -> Option<StickyPos> {
        let s: StickyIndex = serde_json::from_str(&json).ok()?;
        let frag = self.doc.get_or_insert_xml_fragment(fragment.as_str());
        let txn = self.doc.transact();
        let off = s.get_offset(&txn)?;
        let mut path = Vec::new();
        find_branch(&txn, Node::Frag(frag), off.branch, &mut path).then_some(StickyPos { path, index: off.index })
    }
}

#[derive(uniffi::Record)]
pub struct StickyPos {
    pub path: Vec<u32>,
    pub index: u32,
}

fn branch_of(n: &Node) -> BranchPtr {
    match n {
        Node::Frag(f) => BranchPtr::from(AsRef::<yrs::branch::Branch>::as_ref(f)),
        Node::El(e) => BranchPtr::from(AsRef::<yrs::branch::Branch>::as_ref(e)),
        Node::Text(t) => BranchPtr::from(AsRef::<yrs::branch::Branch>::as_ref(t)),
    }
}

/// Depth-first search for the node that is `target`, leaving its child indices in `path`.
fn find_branch<T: ReadTxn>(txn: &T, n: Node, target: BranchPtr, path: &mut Vec<u32>) -> bool {
    if branch_of(&n) == target {
        return true;
    }
    let children: Vec<XmlOut> = match &n {
        Node::Frag(f) => f.children(txn).collect(),
        Node::El(e) => e.children(txn).collect(),
        Node::Text(_) => return false,
    };
    for (i, c) in children.into_iter().enumerate() {
        path.push(i as u32);
        let child = match c {
            XmlOut::Element(e) => Node::El(e),
            XmlOut::Fragment(f) => Node::Frag(f),
            XmlOut::Text(t) => Node::Text(t),
        };
        if find_branch(txn, child, target, path) {
            return true;
        }
        path.pop();
    }
    false
}

/// `value` is a JSON document (`{}`, `2`, `true`, `"x"`): the web stores marks and node attributes as JSON values, not strings.
#[derive(uniffi::Record)]
pub struct AttrKv {
    pub key: String,
    pub value: String,
}

fn parse_any(json_value: &str) -> Result<Any, YrsError> {
    serde_json::from_str::<Any>(json_value).map_err(|e| YrsError::Decode(e.to_string()))
}

enum Node {
    Frag(yrs::XmlFragmentRef),
    El(yrs::XmlElementRef),
    Text(yrs::XmlTextRef),
}

fn resolve<T: ReadTxn>(txn: &T, root: &yrs::XmlFragmentRef, path: &[u32]) -> Result<Node, YrsError> {
    let mut cur = Node::Frag(root.clone());
    for &i in path {
        let child = match &cur {
            Node::Frag(f) => f.get(txn, i),
            Node::El(e) => e.get(txn, i),
            Node::Text(_) => None,
        };
        cur = match child.ok_or(YrsError::BadPath)? {
            XmlOut::Element(e) => Node::El(e),
            XmlOut::Fragment(f) => Node::Frag(f),
            XmlOut::Text(t) => Node::Text(t),
        };
    }
    Ok(cur)
}

fn xml_json<T: ReadTxn>(txn: &T, n: XmlOut) -> Value {
    match n {
        XmlOut::Element(e) => {
            let attrs: JsonMap<String, Value> =
                e.attributes(txn).map(|(k, v)| (k.to_string(), out_json(txn, v))).collect();
            let children: Vec<Value> = e.children(txn).map(|c| xml_json(txn, c)).collect();
            json!({ "t": "el", "tag": e.tag().to_string(), "attrs": attrs, "children": children })
        }
        XmlOut::Fragment(f) => {
            let children: Vec<Value> = f.children(txn).map(|c| xml_json(txn, c)).collect();
            json!({ "t": "frag", "children": children })
        }
        XmlOut::Text(t) => {
            let runs: Vec<Value> = t
                .diff(txn, YChange::identity)
                .into_iter()
                .map(|d| {
                    let attrs: JsonMap<String, Value> = d
                        .attributes
                        .map(|a| a.iter().map(|(k, v)| (k.to_string(), any_json(v))).collect())
                        .unwrap_or_default();
                    json!({ "text": out_json(txn, d.insert), "attrs": attrs })
                })
                .collect();
            json!({ "t": "text", "runs": runs })
        }
    }
}

fn out_json<T: ReadTxn>(txn: &T, v: Out) -> Value {
    match v {
        Out::Any(a) => any_json(&a),
        Out::YText(t) => Value::String(t.get_string(txn)),
        Out::YMap(m) => Value::Object(m.iter(txn).map(|(k, v)| (k.to_string(), out_json(txn, v))).collect()),
        Out::YArray(_) | Out::YXmlElement(_) | Out::YXmlFragment(_) | Out::YXmlText(_) | Out::YDoc(_) | Out::UndefinedRef(_) => Value::Null,
    }
}

fn any_json(a: &Any) -> Value {
    let mut s = String::new();
    a.to_json(&mut s);
    serde_json::from_str(&s).unwrap_or(Value::Null)
}
