//! The content-line layer of RFC 5545 (3.1): unfolding, properties with parameters, nested components,
//! TEXT escaping, and folding at 75 octets on write.

/// One property: `NAME;PARAM=a,b:value`. Names and parameter names are upper case; values stay raw.
#[derive(Debug, Clone)]
pub struct Prop {
    pub name: String,
    pub params: Vec<(String, String)>,
    pub value: String,
}

impl Prop {
    pub fn param(&self, name: &str) -> Option<&str> {
        self.params.iter().find(|(n, _)| n == name).map(|(_, v)| v.as_str())
    }
}

/// A component (`BEGIN:X` … `END:X`) with its properties and children. `raw` holds the unfolded lines of a
/// VEVENT, kept as the original event (D-090).
#[derive(Debug, Clone)]
pub struct Comp {
    pub name: String,
    pub props: Vec<Prop>,
    pub comps: Vec<Comp>,
    pub raw: Vec<String>,
}

impl Comp {
    fn new(name: String) -> Self {
        Comp { name, props: Vec::new(), comps: Vec::new(), raw: Vec::new() }
    }
    pub fn prop(&self, name: &str) -> Option<&Prop> {
        self.props.iter().find(|p| p.name == name)
    }
    pub fn props<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a Prop> + 'a {
        self.props.iter().filter(move |p| p.name == name)
    }
    pub fn value(&self, name: &str) -> Option<&str> {
        self.prop(name).map(|p| p.value.as_str())
    }
}

/// Joins folded lines: a line that starts with a space or a tab continues the previous one. Accepts CRLF
/// and bare LF, which exporters use as often as not.
pub fn unfold(input: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for line in input.trim_start_matches('\u{feff}').split('\n') {
        let line = line.strip_suffix('\r').unwrap_or(line);
        if line.starts_with([' ', '\t']) {
            if let Some(last) = out.last_mut() {
                last.push_str(&line[1..]);
                continue;
            }
        }
        if !line.trim().is_empty() {
            out.push(line.to_string());
        }
    }
    out
}

/// Parses one unfolded line; `None` for a line that is not a property (it is skipped).
pub fn parse_line(line: &str) -> Option<Prop> {
    let end = line.find([';', ':'])?;
    let name = line[..end].trim().to_ascii_uppercase();
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return None;
    }
    let mut params = Vec::new();
    let mut rest = &line[end..];
    while let Some(r) = rest.strip_prefix(';') {
        let eq = r.find('=')?;
        if r[..eq].contains(':') {
            return None;
        }
        let pname = r[..eq].trim().to_ascii_uppercase();
        let mut value = String::new();
        let mut quoted = false;
        let mut stop = None;
        for (i, c) in r[eq + 1..].char_indices() {
            match c {
                '"' => quoted = !quoted,
                ';' | ':' if !quoted => {
                    stop = Some(eq + 1 + i);
                    break;
                }
                _ => value.push(c),
            }
        }
        params.push((pname, value));
        rest = &r[stop?..];
    }
    let value = rest.strip_prefix(':')?;
    Some(Prop { name, params, value: value.to_string() })
}

/// Builds the component tree. Unbalanced END lines close the nearest open component of that name; what is
/// still open at the end is closed there.
pub fn components(lines: &[String]) -> Vec<Comp> {
    const MAX_DEPTH: usize = 8;
    let mut stack: Vec<Comp> = Vec::new();
    let mut roots: Vec<Comp> = Vec::new();
    let mut skipped_depth = 0usize; // BEGINs below MAX_DEPTH are ignored with everything inside them
    fn close(stack: &mut Vec<Comp>, roots: &mut Vec<Comp>) {
        if let Some(c) = stack.pop() {
            match stack.last_mut() {
                Some(parent) => parent.comps.push(c),
                None => roots.push(c),
            }
        }
    }
    for line in lines {
        let Some(p) = parse_line(line) else { continue };
        if skipped_depth > 0 {
            match p.name.as_str() {
                "BEGIN" => skipped_depth += 1,
                "END" => skipped_depth -= 1,
                _ => {}
            }
            continue;
        }
        match p.name.as_str() {
            "BEGIN" => {
                if stack.len() >= MAX_DEPTH {
                    skipped_depth = 1;
                    continue;
                }
                stack.push(Comp::new(p.value.trim().to_ascii_uppercase()));
                keep_raw(&mut stack, line);
            }
            "END" => {
                let name = p.value.trim().to_ascii_uppercase();
                if let Some(pos) = stack.iter().rposition(|c| c.name == name) {
                    keep_raw(&mut stack, line);
                    while stack.len() > pos {
                        close(&mut stack, &mut roots);
                    }
                }
            }
            _ => {
                keep_raw(&mut stack, line);
                if let Some(c) = stack.last_mut() {
                    c.props.push(p);
                }
            }
        }
    }
    while !stack.is_empty() {
        close(&mut stack, &mut roots);
    }
    roots
}

fn keep_raw(stack: &mut [Comp], line: &str) {
    for c in stack.iter_mut().filter(|c| c.name == "VEVENT") {
        c.raw.push(line.to_string());
    }
}

/// TEXT value (3.3.11) to plain text.
pub fn unescape(v: &str) -> String {
    let mut out = String::with_capacity(v.len());
    let mut chars = v.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        match chars.next() {
            Some('n') | Some('N') => out.push('\n'),
            Some(o) => out.push(o),
            None => {}
        }
    }
    out
}

pub fn escape(v: &str) -> String {
    let mut out = String::with_capacity(v.len());
    for c in v.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            ';' => out.push_str("\\;"),
            ',' => out.push_str("\\,"),
            '\n' => out.push_str("\\n"),
            '\r' => {}
            c => out.push(c),
        }
    }
    out
}

/// One content line folded to at most 75 octets per line (3.1), never inside a UTF-8 character, with CRLF.
pub fn fold(line: &str, out: &mut String) {
    let mut width = 0;
    let mut limit = 75;
    for c in line.chars() {
        let n = c.len_utf8();
        if width + n > limit {
            out.push_str("\r\n ");
            width = 0;
            limit = 74; // the leading space counts
        }
        out.push(c);
        width += n;
    }
    out.push_str("\r\n");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unfolds_and_parses_params() {
        let l = unfold("BEGIN:VEVENT\r\nDESCRIPTION;LANGUAGE=cs:Dlouhý\r\n  text\r\nDTSTART;TZID=\"Europe/Prague\";X-A=\"a:b;c\":20261216T103000\nEND:VEVENT\n");
        assert_eq!(l.len(), 4);
        let d = parse_line(&l[1]).unwrap();
        assert_eq!((d.name.as_str(), d.value.as_str(), d.param("LANGUAGE")), ("DESCRIPTION", "Dlouhý text", Some("cs")));
        let s = parse_line(&l[2]).unwrap();
        assert_eq!(s.param("TZID"), Some("Europe/Prague"));
        assert_eq!(s.param("X-A"), Some("a:b;c"));
        assert_eq!(s.value, "20261216T103000");
        assert!(parse_line("not a property").is_none());
    }

    #[test]
    fn builds_tree_with_broken_ends() {
        let l = unfold("BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:1\nBEGIN:VALARM\nACTION:DISPLAY\nEND:VEVENT\nBEGIN:VEVENT\nUID:2\n");
        let roots = components(&l);
        assert_eq!(roots.len(), 1);
        let evs = &roots[0].comps;
        assert_eq!(evs.len(), 2);
        assert_eq!(evs[0].comps[0].name, "VALARM");
        assert_eq!(evs[0].raw.first().map(String::as_str), Some("BEGIN:VEVENT"));
        assert_eq!(evs[1].value("UID"), Some("2"));
    }

    #[test]
    fn escapes_and_folds() {
        let t = "Porada; sklad, kancelář\\2\nDruhý řádek";
        assert_eq!(unescape(&escape(t)), t);
        let mut out = String::new();
        let long = format!("SUMMARY:{}", "ř".repeat(100));
        fold(&long, &mut out);
        for l in out.split("\r\n").filter(|l| !l.is_empty()) {
            assert!(l.len() <= 75, "{} octets", l.len());
        }
        assert_eq!(unfold(&out), vec![long]);
    }
}
