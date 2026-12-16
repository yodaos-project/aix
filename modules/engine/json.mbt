///|
#derive(Eq)
priv enum JsonRole {
  Plain
  App
  Page
}

///|
/// The reader prefers a single-file Page over its companion JSON file.
fn page_metadata(app : Js, files : Array[File]) -> Map[String, Bool] {
  let pages : Map[String, Bool] = Map([])
  for page in app.get("pages").items() {
    if page.string() {
      pages[page.str() + ".json"] = true
    }
  }
  if pages.is_empty() {
    return pages
  }
  for f in files {
    if f.kind == 3 {
      let config = slice(f.path, 0, -4) + ".json"
      if pages.contains(config) {
        pages.remove(config)
        pages[f.path] = true
      }
    }
  }
  pages
}

///|
/// These fields are deserialized into named Rust struct fields.
/// Unrelated JSON objects and arbitrary JSON Schema maps allow repeated keys.
fn typed_field(
  role : JsonRole,
  key : String,
  depth : Int32,
  schema : Bool,
) -> Bool {
  match (role, depth, key) {
    (App, 1, "pages" | "entryPagePath" | "widgets" | "window" | "permissions") =>
      true
    (Page, 1, "description" | "navigationBarTitleText" | "target" | "schema") =>
      true
    (Page, 2, "data") => schema
    _ => false
  }
}

///|
extern "js" fn finite_number(text : String, start : Int32, end : Int32) -> Bool =
  #| (s,i,j)=>Number.isFinite(Number(s.slice(i,j)))

///|
extern "js" fn hex_escape(text : String, i : Int32) -> Int32 =
  #| (s,i)=>parseInt(s.slice(i+2,i+6),16)

///|
extern "js" fn needs_json_scan(text : String) -> Bool =
  #| s=>s.length>=256 || /\\u[dD][89a-fA-F]|\d[eE]\+?\d/.test(s)

///|
fn json_issue(message : String, offset : Int32) -> Js {
  object([("message", js(message)), ("offset", js(offset))])
}

///|
/// JSON.parse has already checked the grammar. Inspect source tokens because
/// the resulting object loses overwritten entries and escape locations.
fn reader_json_error(text : String, role : JsonRole) -> Js {
  // Reaching depth 128 needs at least 256 characters. Overflow without
  // a positive exponent needs at least 309 integer digits.
  if role == Plain && !needs_json_scan(text) {
    return missing()
  }
  let seen : Map[String, Bool] = Map([])
  let mut schema = false
  let mut depth = 0
  let mut i = 0
  while i < text.length() {
    let start = i
    let ch = text[i].to_int()
    i += 1
    match ch {
      123 | 91 => {
        depth += 1
        if depth >= 128 {
          return json_issue("recursion limit exceeded", start)
        }
      }
      125 | 93 => depth -= 1
      34 => {
        let mut escaped = false
        while text[i] != 34 {
          if text[i] != 92 {
            i += 1
            continue
          }
          escaped = true
          // Consume the entire escape, including an escaped backslash.
          if text[i + 1] != 117 {
            i += 2
            continue
          }
          let unit = hex_escape(text, i)
          i += 6
          if unit >= 0xdc00 && unit <= 0xdfff {
            return json_issue("unpaired low surrogate in hex escape", i - 1)
          }
          if unit >= 0xd800 && unit <= 0xdbff {
            if text[i] != 92 {
              return json_issue("unpaired high surrogate in hex escape", i)
            }
            if text[i + 1] != 117 {
              return json_issue("unpaired high surrogate in hex escape", i + 1)
            }
            let low = hex_escape(text, i)
            i += 6
            if low < 0xdc00 || low > 0xdfff {
              return json_issue("unpaired high surrogate in hex escape", i - 1)
            }
          }
        }
        i += 1
        if role == Plain || depth > 2 {
          continue
        }
        let end = i
        while i < text.length() && text[i] <= 32 {
          i += 1
        }
        if i < text.length() && text[i] == 58 {
          let key = if escaped {
            parse_native(slice(text, start, end)).str()
          } else {
            slice(text, start + 1, end - 1)
          }
          if depth == 1 {
            schema = key == "schema"
          }
          if typed_field(role, key, depth, schema) {
            if seen.contains(key) {
              return json_issue("duplicate field " + key, end - 1)
            }
            seen[key] = true
          }
        }
      }
      45 | 48..<=57 => {
        let mut exponent = false
        while i < text.length() {
          match text[i].to_int() {
            69 | 101 => exponent = true
            43 | 45 | 46 | 48..<=57 => ()
            _ => break
          }
          i += 1
        }
        if (exponent || i - start >= 309) && !finite_number(text, start, i) {
          return json_issue("number out of range", i - 1)
        }
      }
      _ => ()
    }
  }
  missing()
}

///|
fn parse(text : String, role~ : JsonRole = Plain) -> Js {
  let value = parse_native(text)
  if value.defined() && reader_json_error(text, role).defined() {
    return missing()
  }
  value
}

///|
fn json_error(host : Js, text : String, role~ : JsonRole = Plain) -> Js {
  let err = host.call("jsonError", [js(text)])
  if err.defined() {
    return err
  }
  reader_json_error(text, role)
}
