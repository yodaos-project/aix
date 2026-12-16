///|
/// ASI and restricted productions depend on line terminators, including
/// those in block comments. Do not join operators, words or regexp flags.
fn gap(text : String, start : Int32, end : Int32) -> String {
  for i in start..<end {
    match text[i].to_int() {
      10 | 13 | 0x2028 | 0x2029 => return "\n"
      _ => ()
    }
  }
  let a = text[start - 1].to_int()
  let b = text[end].to_int()
  if delimiter(a) ||
    delimiter(b) ||
    (operator(a) && word(b)) ||
    (operator(b) && word(a)) {
    ""
  } else {
    " "
  }
}

///|
fn delimiter(c : Int32) -> Bool {
  // ( ) [ ] { } , : ;
  match c {
    40 | 41 | 91 | 93 | 123 | 125 | 44 | 58 | 59 => true
    _ => false
  }
}

///|
fn word(c : Int32) -> Bool {
  (c >= 48 && c <= 57) ||
  (c >= 65 && c <= 90) ||
  (c >= 97 && c <= 122) ||
  c == 95 ||
  c == 36
}

///|
fn operator(c : Int32) -> Bool {
  match c {
    33 | 37 | 38 | 42 | 43 | 45 | 60 | 61 | 62 | 63 | 94 | 124 => true
    _ => false
  }
}

///|
/// Copy original token text, preserving raw strings, templates, regexps
/// and TypeScript syntax. Only the parser decides what is a comment.
fn compact_script(
  text : String,
  parsed : Js,
  units : FixedArray[Declaration],
) -> String {
  let spans : FixedArray[Int32] = cast(parsed.get("spans"))
  let folds : FixedArray[Change] = cast(parsed.get("folds"))
  let out = StringBuilder()
  let mut index = 0
  let mut last = 0
  let mut fold = 0
  if text.has_prefix("#!") {
    let mut end = 2
    while end < text.length() && text[end] != 10 && text[end] != 13 {
      end += 1
    }
    out.write_string(slice(text, 0, end))
    out.write_char('\n')
  }
  for i = 0; i < spans.length(); i = i + 2 {
    let start = spans[i]
    let end = spans[i + 1]
    if start < last {
      continue
    }
    if last > 0 && start > last {
      out.write_string(gap(text, last, start))
    }
    if index < units.length() && start == units[index].start {
      units[index].printedStart = out.to_string().length()
    }
    if fold < folds.length() && folds[fold].start == start {
      // A leading-dot literal can touch a keyword, but its integer
      // replacement would turn e.g. "return.5+.5" into "return1".
      if start == last && start > 0 && text[start] == 46 {
        out.write_char(' ')
      }
      out.write_string(folds[fold].text)
      last = folds[fold].end
      fold += 1
    } else {
      out.write_string(slice(text, start, end))
      last = end
    }
    if index < units.length() && last == units[index].end {
      units[index].printedEnd = out.to_string().length()
      index += 1
    }
  }
  out.to_string()
}

///|
/// Acorn source spans and the corresponding compact output ranges.
priv struct Declaration {
  mut start : Int32
  mut end : Int32
  mut printedStart : Int32
  mut printedEnd : Int32
  key : String
}

///|
priv struct PrintedScript {
  mut original : String
  mut code : String
  units : FixedArray[Declaration]
}

///|
let printed_scripts : Map[String, PrintedScript] = Map([])

///|
const MaxChangedDeclarations = 8

///|
/// Reparse a complete top-level declaration. The binding, export and
/// statement boundaries must survive, including the explicit semicolon.
fn reprint(
  host : Js,
  path : String,
  text : String,
  unit : Declaration,
  end : Int32,
) -> String? {
  guard unit.printedEnd > unit.printedStart else { return None }
  let changed = slice(text, unit.start, end)
  let parsed = host.call("script", [js(changed), js(path), js(true)])
  guard parsed.get("units").items().length() == 1 else { return None }
  let replacement = parsed.get("units").items()[0]
  guard replacement.get("key").str() == unit.key &&
    replacement.get("start").int() == 0 &&
    replacement.get("end").int() == changed.length() else {
    return None
  }
  Some(compact_script(changed, parsed, []))
}

///|
/// A single edit may change length. For several edits, reuse only unchanged
/// source boundaries. Validate every replacement before updating any cache
/// entry, so a later failed parse cannot leave a partially edited script.
fn previous_script(host : Js, path : String, text : String) -> String? {
  guard printed_scripts.get(path) is Some(old) else { return None }
  if old.original == text {
    return Some(old.code)
  }
  guard path.length() + text.length() <= 16384 else { return None }
  let units = old.units
  let delta = text.length() - old.original.length()
  let edits : Array[(Int32, String)] = []
  let mut lo = 0
  let mut confirmed = 0
  while true {
    // Skip runs of unchanged declarations and the gaps between them.
    let mut hi = units.length()
    while lo < hi {
      let mid = (lo + hi) / 2
      let limit = units[mid].end
      if limit <= text.length() &&
        slice(text, confirmed, limit) == slice(old.original, confirmed, limit) {
        confirmed = limit
        lo = mid + 1
      } else {
        hi = mid
      }
    }
    guard lo < units.length() else { return None }
    let unit = units[lo]
    let end = unit.end + delta
    guard end > unit.start &&
      slice(text, confirmed, unit.start) ==
      slice(old.original, confirmed, unit.start) &&
      text[unit.start] == old.original[unit.start] else {
      return None
    }
    let last = slice(text, end, text.length()) ==
      slice(old.original, unit.end, old.original.length())
    // Bound repeated parsing and suffix copies on widespread edits.
    if !last && (delta != 0 || edits.length() + 1 >= MaxChangedDeclarations) {
      return None
    }
    guard reprint(host, path, text, unit, end) is Some(code) else {
      return None
    }
    edits.push((lo, code))
    if last {
      break
    }
    confirmed = end
    lo += 1
  }
  // Apply from right to left so pending ranges retain their original offsets.
  for i = edits.length() - 1; i >= 0; i = i - 1 {
    let (index, code) = edits[i]
    let unit = units[index]
    let shift = code.length() - (unit.printedEnd - unit.printedStart)
    old.code = slice(old.code, 0, unit.printedStart) +
      code +
      slice(old.code, unit.printedEnd, old.code.length())
    unit.end += delta
    unit.printedEnd += shift
    if delta != 0 || shift != 0 {
      for j in (index + 1)..<units.length() {
        let next = units[j]
        next.start += delta
        next.end += delta
        next.printedStart += shift
        next.printedEnd += shift
      }
    }
  }
  old.original = text
  Some(old.code)
}

///|
fn print_script(path : String, text : String, parsed : Js) -> String {
  let units : FixedArray[Declaration] = parsed
    .get("units")
    .items()
    .map(unit => {
      start: unit.get("start").int(),
      end: unit.get("end").int(),
      printedStart: 0,
      printedEnd: 0,
      key: unit.get("key").str(),
    })
  let code = compact_script(text, parsed, units)
  if parsed.get("imports").items().is_empty() &&
    path.length() + text.length() <= 16384 {
    if printed_scripts.length() >= 16 {
      printed_scripts.clear()
    }
    printed_scripts[path] = { original: text, code, units, }
  }
  code
}
