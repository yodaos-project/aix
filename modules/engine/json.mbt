///|
#derive(Eq)
priv enum JsonRole {
  Plain
  App
  Page
  Locale
  PageLocale
  PageSchema
  Window
  Widgets
  Widget
  Translations
  Translation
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
    // File kinds fold ASCII case for encodings. Archive lookups do not.
    if f.path.has_suffix(".ink") {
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
fn json_role(path : String, pages : Map[String, Bool]) -> JsonRole {
  if path == "app.json" {
    return App
  }
  let locale = path.has_prefix("app.") &&
    path.has_suffix(".json") &&
    path.length() > 9
  if pages.contains(path) {
    if locale {
      PageLocale
    } else {
      Page
    }
  } else if locale {
    Locale
  } else {
    Plain
  }
}

///|
/// Some(Plain) is a named field with no further typed descendants. None
/// means the key is not a struct field and can occur more than once.
fn typed_field(role : JsonRole, key : String) -> JsonRole? {
  match (role, key) {
    (App, "pages" | "entryPagePath" | "permissions") => Some(Plain)
    (App, "window") => Some(Window)
    (Window, "navigationBarTitleText") => Some(Plain)
    (App, "widgets") => Some(Widgets)
    (Widget, "path" | "family" | "placement") => Some(Plain)
    (Widget | Translation, "displayName" | "description") => Some(Plain)
    (Locale | PageLocale, "widgets") => Some(Translations)
    (Page | PageLocale, "description" | "navigationBarTitleText" | "target") =>
      Some(Plain)
    (Page | PageLocale, "schema") => Some(PageSchema)
    (PageSchema, "data") => Some(Plain)
    _ => None
  }
}

///|
priv struct JsonScope {
  role : JsonRole
  seen : Map[String, Bool]
  mut child : JsonRole
}

///|
fn json_scope(role : JsonRole) -> JsonScope {
  { role, seen: Map([]), child: if role == Widgets { Widget } else { Plain }, }
}

///|
extern "js" fn number_value(s : String) -> Double = "Number"

///|
/// serde_json stores the longest leading significand that fits u64, then
/// rounds it to f64 before scaling. One-step decimal conversion can round
/// the other way at the finite/infinite boundary.
fn reader_magnitude(token : String) -> Double {
  let mut digits = 0UL
  let mut power = 0
  let mut fraction = false
  let mut full = false
  for i in 0..<token.length() {
    match token[i].to_int() {
      45 => continue
      46 => fraction = true
      69 | 101 => {
        let exponent = number_value(slice(token, i + 1, token.length()))
        let scaled = power.to_double() + exponent
        if digits == 0UL || scaled < 0.0 {
          return 0.0
        }
        if scaled > 308.0 {
          return number_value("Infinity")
        }
        power = scaled.to_int()
        break
      }
      digit => {
        let d = (digit - 48).to_uint64()
        if full || digits > (18446744073709551615UL - d) / 10UL {
          full = true
          if !fraction {
            power += 1
          }
        } else {
          digits = digits * 10UL + d
          if fraction {
            power -= 1
          }
        }
      }
    }
  }
  if digits == 0UL || power < 0 {
    return 0.0
  }
  number_value(digits.to_string()) * number_value("1e" + power.to_string())
}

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
fn reader_json_error(
  text : String,
  role : JsonRole,
  corrections : Array[Change],
) -> Js {
  // Reaching depth 128 needs at least 256 characters. Overflow without
  // a positive exponent needs at least 309 integer digits.
  if role == Plain && !needs_json_scan(text) {
    return missing()
  }
  let scopes : Array[JsonScope] = []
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
        // Stop tracking roles once inside an untyped map or array.
        if depth == scopes.length() + 1 {
          let next = if depth == 1 { role } else { scopes[depth - 2].child }
          if next != Plain && (next == Widgets) == (ch == 91) {
            scopes.push(json_scope(next))
          }
        }
      }
      125 | 93 => {
        if depth == scopes.length() {
          ignore(scopes.pop())
        }
        depth -= 1
      }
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
        if depth == 0 || depth != scopes.length() {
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
          let scope = scopes[depth - 1]
          if scope.role == Translations {
            // Locale overlays are maps from arbitrary paths to typed values.
            scope.child = Translation
          } else {
            match typed_field(scope.role, key) {
              Some(child) => {
                if scope.seen.contains(key) {
                  return json_issue("duplicate field " + key, end - 1)
                }
                scope.seen[key] = true
                scope.child = child
              }
              None => scope.child = Plain
            }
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
        if exponent || i - start >= 309 {
          let token = slice(text, start, i)
          let n = number_value(token)
          if n >= 1.0e308 || n <= -1.0e308 {
            let magnitude = reader_magnitude(token)
            if !magnitude.is_finite() {
              return json_issue("number out of range", i - 1)
            }
            if !n.is_finite() {
              let sign = if n < 0.0 { "-" } else { "" }
              corrections.push({
                start,
                end: i,
                text: sign + magnitude.to_string(),
              })
            }
          }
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
  let corrections = []
  if !value.defined() || reader_json_error(text, role, corrections).defined() {
    return missing()
  }
  if corrections.is_empty() {
    return value
  }
  // Only the checker needs a finite JS view. Pack the original tokens.
  let out = StringBuilder()
  let mut offset = 0
  for edit in corrections {
    out.write_string(slice(text, offset, edit.start))
    out.write_string(edit.text)
    offset = edit.end
  }
  out.write_string(slice(text, offset, text.length()))
  parse_native(out.to_string())
}

///|
fn json_error(host : Js, text : String, role~ : JsonRole = Plain) -> Js {
  let err = host.call("jsonError", [js(text)])
  if err.defined() {
    return err
  }
  reader_json_error(text, role, [])
}
