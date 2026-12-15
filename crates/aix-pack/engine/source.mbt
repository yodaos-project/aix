///|
priv struct File {
  path : String
  data : Bytes
  name : Bytes
  kind : Int32
  role : Int32
  minified : String?
}

///|
fn file(host : Js, path : String, data : Bytes, source : Bool) -> File {
  let path = if source { path.replace_all(old="\\", new="/") } else { path }
  let raw = encode(path)
  let info = host.call("classify", [js(raw), js(source)])
  let offset = info.get("offset").int()
  if offset < 0 {
    fail("invalid package path: " + slice(path, -offset - 1, path.length()))
  }
  let path = slice(path, offset, path.length())
  {
    path,
    data,
    name: if offset == 0 {
      raw
    } else {
      encode(path)
    },
    kind: info.get("kind").int(),
    role: info.get("role").int(),
    minified: None,
  }
}

///|
fn order(a : File, b : File) -> Int32 {
  for i in 0..<a.name.length().min(b.name.length()) {
    if a.name[i] != b.name[i] {
      return a.name[i].to_int() - b.name[i].to_int()
    }
  }
  a.name.length() - b.name.length()
}

///|
fn collect(host : Js, raw : Js, source : Bool) -> Array[File] {
  if !raw.array() {
    fail("Expected an array of input files")
  }
  let files : Array[File] = []
  let seen : Map[String, Bool] = Map([])
  let rules : Array[(String, Js)] = []
  for input in raw.items() {
    if !input.get("path").string() || !valid_data(input.get("data")) {
      fail("Expected {path: string, data: Uint8Array}")
    }
    let f = file(
      host,
      input.get("path").str(),
      bytes(input.get("data")),
      source,
    )
    if source && f.role == 1 {
      continue
    }
    if seen.contains(f.path) {
      fail("duplicate package path: " + f.path)
    }
    seen[f.path] = true
    if source && f.role == 2 {
      rules.push((dirname(f.path), host.call("ignore", [js(decode(f.data))])))
    } else {
      files.push(f)
    }
  }
  files.sort_by(order)
  rules.sort_by(fn(a, b) { a.0.length() - b.0.length() })
  if rules.is_empty() {
    return files
  }
  files.filter(fn(f) {
    let mut excluded = false
    for rule in rules {
      if f.path.has_prefix(rule.0) {
        let result = rule.1.call("test", [
          js(slice(f.path, rule.0.length(), f.path.length())),
        ])
        if result.get("ignored").yes() {
          excluded = true
        }
        if result.get("unignored").yes() {
          excluded = false
        }
      }
    }
    !excluded
  })
}

///|
extern "js" fn transcode(data : Bytes, charset : String) -> Js =
  #| (data,charset)=>{try{return new TextDecoder(charset,{fatal:true}).decode(data)}catch{return undefined}}

///|
fn text_of(host : Js, f : File) -> Js {
  let d = f.data
  if d.length() >= 2 {
    if d[0] == 0xff && d[1] == 0xfe {
      return transcode(d, "utf-16le")
    }
    if d[0] == 0xfe && d[1] == 0xff {
      return transcode(d, "utf-16be")
    }
  }
  let utf = transcode(d, "utf-8")
  if utf.defined() ||
    (d.length() >= 3 && d[0] == 0xef && d[1] == 0xbb && d[2] == 0xbf) {
    return utf
  }
  let gb = transcode(d, "gb18030")
  if gb.defined() {
    return gb
  }
  transcode(d, host.call("detect", [js(d)]).str())
}

///|
fn text_required(host : Js, f : File) -> String {
  let value = text_of(host, f)
  if !value.defined() {
    fail("Failed to decode " + f.path + " as UTF-8")
  }
  value.str()
}

///|
#export_name("snapshot")
pub fn snapshot(host : Js, inputs : Js) -> Js {
  let out : Array[Js] = []
  for f in collect(host, inputs, true) {
    let data = if f.kind >= 1 && f.kind <= 3 {
      encode(text_required(host, f))
    } else {
      f.data
    }
    out.push(object([("path", js(f.path)), ("data", byte_list(data))]))
  }
  array_js(out)
}

///|
extern "js" fn byte_list(data : Bytes) -> Js = "v=>Array.from(v)"

///|
extern "js" fn valid_data(data : Js) -> Bool =
  #| d=>d instanceof Uint8Array || Array.isArray(d)&&d.every(n=>Number.isInteger(n)&&n>=0&&n<=255)
