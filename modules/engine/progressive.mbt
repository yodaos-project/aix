///|
const Profile = "fmp4-h264-aac-v1"

///|
priv struct Session {
  files : Array[File]
  engine : Js
  candidates : FixedArray[Js]
  keep : Map[String, Bool]
  prepared : Map[String, Js]
  media : Map[String, Js]
}

///|
priv struct Change {
  start : Int32
  end : Int32
  text : String
}

///|
extern "js" fn attempt(run : () -> Js) -> Js =
  #| run=>{try{return run()}catch(e){return {error:String(e)}}}

///|
extern "js" fn ordered(v : Js) -> FixedArray[String] = "o=>Object.keys(o).sort()"

///|
extern "js" fn canonical(v : Js) -> String =
  #| v=>{function write(x){return Array.isArray(x)?'['+x.map(write).join(',')+']':
  #| x&&typeof x==='object'?'{'+Object.keys(x).filter(k=>x[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+write(x[k])).join(',')+'}':JSON.stringify(x)}
  #| return write(v)}

///|
extern "js" fn resolve_uri(owner : String, uri : String) -> String =
  #| (owner,uri)=>{
  #|   const parts = uri.startsWith('/')?[]:owner.split('/').slice(0,-1);
  #|   const decoded = decodeURIComponent(uri.replace(/^\//,''));
  #|   if (/[:\\?#\0]/.test(decoded)) throw new Error('unsupported local resource URI');
  #|   for (const p of decoded.split('/')) {
  #|     if (!p) throw new Error('empty resource path segment');
  #|     if (p==='..') {if (!parts.pop()) throw new Error('resource escapes the package root')}
  #|     else if (p!=='.') parts.push(p);
  #|   }
  #|   return parts.join('/');
  #| }

///|
extern "js" fn extension(path : String) -> String = "s=>s.split('.').pop().toLowerCase()"

///|
extern "js" fn parents(path : String) -> String = "s=>'../'.repeat(s.split('/').length-1)||'./'"

///|
extern "js" fn immutable_url(s : String) -> String =
  #| s=>{const u=new URL(s);if(u.protocol!=='https:'||!u.hostname||u.username||u.password||/[?#]/.test(u.href))
  #| throw new Error('upload locators must be immutable HTTPS addresses without credentials, query or fragment');return u.href}

///|
extern "js" fn append_item(items : Js, item : Js) -> Unit = "(a,x)=>a.push(x)"

///|
extern "js" fn equal(a : Js, b : Js) -> Bool = "(a,b)=>a===b"

///|
fn list() -> Js {
  js(([] : FixedArray[Js]))
}

///|
fn digest(host : Js, a : String, b : String) -> String {
  hash(host, encode(stringify(js(([a, b] : FixedArray[String])))))
}

///|
fn scan_imports(
  host : Js,
  p : String,
  source : String,
  body : String,
  base : Int32,
  lang : String,
  changes : Array[Change],
  refs : Js,
  keep : Map[String, Bool],
) -> String? {
  let print = lang == p
  if print && previous_script(host, p, body) is Some(code) {
    return Some(code)
  }
  let script = host.call("script", [js(body), js(lang), js(print)])
  if script.get("error").yes() {
    if print || body.contains("progressive") {
      fail("Failed to minify " + p + ": " + script.get("error").str())
    }
    return None
  }
  for node in script.get("imports").items() {
    let dynamic = node.get("type").str() == "ImportExpression"
    let options = node.get("options")
    let src = node.get("source")
    let uri = src.get("value").str()
    let attrs = if dynamic {
      let props = options.get("properties")
      let mut with_prop = missing()
      for prop in props.items() {
        if property(prop) == "with" {
          with_prop = prop
        }
      }
      if property(with_prop) == "with" {
        with_prop.get("value").get("properties")
      } else {
        missing()
      }
    } else {
      node.get("attributes")
    }
    let mut progress = missing()
    let mut kind = ""
    for attr in attrs.items() {
      let value = attr.get("value").get("value")
      match property(attr) {
        "progressive" => progress = if value.defined() { value } else { js("") }
        "type" => kind = value.str()
        _ => ()
      }
    }
    if !progress.defined() {
      if uri != "" {
        let resource = attempt(fn() { js(resolve_uri(p, uri)) })
        if resource.string() {
          keep[resource.str()] = true
        }
      }
      continue
    }
    let pos = position(
      source,
      base + (if dynamic { node } else { src }).get("start").int(),
    )
    let location = p +
      ":" +
      pos.get("line").int().to_string() +
      ":" +
      pos.get("column").int().to_string() +
      ": "
    if dynamic &&
      (
        options.get("properties").items().length() != 1 ||
        attrs.items().length() != 2 ||
        kind == ""
      ) {
      fail(
        location +
        "progressive import options must be a literal with object containing only type and progressive",
      )
    }
    if attrs.items().length() != 2 {
      fail("expected only type and progressive import attributes")
    }
    if progress.str() != "prefer" {
      fail("expected progressive: 'prefer'")
    }
    if kind != "audio" && kind != "video" {
      fail("progressive import requires type 'audio' or 'video'")
    }
    if uri == "" {
      fail(location + "progressive import requires a literal path")
    }
    if !(uri.has_prefix("/") || uri.has_prefix("./") || uri.has_prefix("../")) {
      fail("progressive imports require a package-root or module-relative path")
    }
    let path = resolve_uri(p, uri)
    if path == "" {
      fail("resource path is empty")
    }
    if path.has_prefix("META-INF/") || path.has_prefix(Refs) {
      fail("resource points to generated metadata")
    }
    let id = digest(host, path, kind)
    let start = base + (if dynamic { node } else { src }).get("start").int()
    let mut end = base + node.get("end").int()
    if !dynamic && slice(source, end - 1, end) == ";" {
      end -= 1
    }
    let spec = stringify(js(parents(p) + Refs + id + ".js"))
    changes.push({
      start,
      end,
      text: if dynamic {
        "import(" + spec + ")"
      } else {
        spec
      },
    })
    if !refs.get(id).defined() {
      refs.put(
        id,
        object([
          ("id", js(id)),
          ("sourcePath", js(path)),
          ("kind", js(kind)),
          ("references", list()),
          ("format", js(extension(path))),
          ("dependencies", list()),
        ]),
      )
    }
    let reference = position(source, start)
    reference.put("path", js(p))
    append_item(refs.get(id).get("references"), reference)
  }
  if print && changes.is_empty() {
    Some(print_script(p, body, script))
  } else {
    None
  }
}

///|
fn discover_files(host : Js, files : Array[File], engine : Js) -> Session {
  let refs = empty()
  let keep : Map[String, Bool] = Map([])
  let media : Map[String, Js] = Map([])
  let output = []
  let data : Map[String, Bytes] = Map([])
  for f in files {
    let p = f.path
    if p == "VERSION" {
      fail("VERSION is generated by the packer")
    }
    if p.has_prefix(Assets) || p.has_prefix(Refs) {
      fail("generated package path: " + p)
    }
    if p.has_prefix(Metadata) {
      fail("invalid package path: " + p)
    }
    data[p] = f.data
    let changes = []
    if f.kind == 2 || f.kind == 3 {
      let text = text_required(host, f)
      if f.kind == 3 {
        for block in host.call("blocks", [js(text)]).items() {
          let attrs = block.get("1")
          if block.get("0").str() == "script" && !attrs.get("def").defined() {
            let lang = attrs.get("lang").str()
            ignore(
              scan_imports(
                host,
                p,
                text,
                block.get("2").str(),
                code_units(text, block.get("3").int()),
                if lang.to_lower() == "ts" || lang.to_lower() == "typescript" {
                  "inline.ts"
                } else {
                  "inline.js"
                },
                changes,
                refs,
                keep,
              ),
            )
          }
        }
      } else {
        // Reuse the parse during packing. Rewritten sources must be parsed anew.
        let minified = scan_imports(
          host, p, text, text, 0, p, changes, refs, keep,
        )
        if changes.is_empty() {
          output.push({ ..f, minified, })
          continue
        }
      }
      if !changes.is_empty() {
        changes.sort_by(fn(a, b) { b.start - a.start })
        let mut rewritten = text
        for change in changes {
          rewritten = slice(rewritten, 0, change.start) +
            change.text +
            slice(rewritten, change.end, rewritten.length())
        }
        output.push({ ..f, data: encode(rewritten), })
        continue
      }
    }
    output.push(f)
  }
  let candidates = []
  for id in ordered(refs) {
    let candidate = refs.get(id)
    let path = candidate.get("sourcePath").str()
    if !data.contains(path) {
      fail("missing progressive source '" + path + "'")
    }
    let bytes = data[path]
    let parsed = host.call("readMedia", [js(bytes)])
    let result = attempt(fn() {
      timeline(host, parsed, bytes, candidate.get("kind").str())
    })
    let ok = !result.get("error").defined()
    if ok {
      media[id] = result
    }
    let support = object([
      ("supported", js(ok)),
      ("requiredCapabilities", array_js([Profile])),
      (
        "features",
        if ok {
          array_js(["random-access-fragments"])
        } else {
          list()
        },
      ),
      ("reason", result.get("error")),
    ])
    if ok {
      support.put("profile", js(Profile))
    }
    candidate.put("progressiveSupport", support)
    candidate.put("sourceSize", js(bytes.length()))
    candidate.put("sourceSha256", js(hash(host, bytes)))
    candidates.push(candidate)
    output.push(
      file(
        host,
        Refs + id + ".js",
        encode("export default 'aix-asset:" + id + "';"),
        false,
      ),
    )
  }
  {
    files: output,
    engine,
    candidates: FixedArray::from_array(candidates),
    keep,
    prepared: {},
    media,
  }
}

///|
#export_name("discover")
pub fn discover(host : Js, raw : Js, source : Bool, engine : Js) -> Js {
  js(discover_files(host, collect(host, raw, source), engine))
}

///|
#export_name("prepare")
pub fn prepare_media(host : Js, state : Js, id : String) -> Js {
  let session : Session = cast(state)
  if session.prepared.contains(id) {
    return session.prepared[id].get("plan")
  }
  if !session.media.contains(id) {
    for c in session.candidates {
      if c.get("id").str() == id {
        fail(
          c.get("sourcePath").str() +
          ": " +
          c.get("progressiveSupport").get("reason").str(),
        )
      }
    }
    fail("unknown asset candidate")
  }
  let media = session.media[id]
  let mut init = bytes(media.get("init"))
  let layout = media.get("layout")
  let chunks = media.get("objects")
  let first = bytes(
    chunks
    .get(layout.get("fragments").get("0").get("object").str())
    .get("bytes"),
  )
  let (_, engine) = engine_range(host, session.files, session.engine)
  let mut prefix = missing()
  if host.call("supportsPrefix", [js(engine)]).yes() &&
    init.length() + first.length() <= 65536 {
    prefix = object([
      ("init_size", js(init.length())),
      ("fragment_count", js(1)),
    ])
    init = init + first
  }
  let metadata = object([
    (
      "init.mp4",
      object([("size", js(init.length())), ("sha256", js(hash(host, init)))]),
    ),
  ])
  let objects = empty()
  let remote = []
  for key in ordered(chunks) {
    let chunk = chunks.get(key)
    objects.put(key, object([("size", chunk.get("size")), ("sha256", js(key))]))
    remote.push(chunk)
  }
  let profile = object([
    ("profile", js(Profile)),
    ("required_capabilities", array_js([Profile])),
    ("local_metadata", metadata),
    ("embedded_prefix", prefix),
    ("objects", objects),
    ("layout", layout),
  ])
  let version = hash(host, encode(canonical(profile)))
  let plan = object([
    ("id", js(digest(host, id, version))),
    ("assetVersion", js(version)),
    ("profile", js(Profile)),
    ("localMetadata", metadata),
    ("layout", layout),
    ("remoteObjects", array_js(remote)),
  ])
  session.prepared[id] = object([
    ("plan", plan),
    ("profile", profile),
    ("init", js(init)),
  ])
  plan
}

///|
fn verify(prepared : Js, choice : Js) -> Js {
  let receipt = choice.get("receipt")
  let plan = prepared.get("plan")
  if !equal(choice.get("planId"), plan.get("id")) ||
    !equal(receipt.get("assetVersion"), plan.get("assetVersion")) ||
    is_blank(receipt.get("uploadId").str()) {
    fail("upload receipt does not match the prepared plan")
  }
  let objects = prepared.get("profile").get("objects")
  let locators = empty()
  for o in receipt.get("objects").items() {
    let id = o.get("id").str()
    let expected = objects.get(id)
    if !expected.is_obj() {
      fail("unexpected upload receipt object")
    }
    if !equal(expected.get("size"), o.get("size")) ||
      !equal(expected.get("sha256"), o.get("sha256")) {
      fail("upload receipt object length or hash mismatch")
    }
    if locators.get(id).defined() {
      fail("duplicate upload receipt object")
    }
    locators.put(id, object([("url", js(immutable_url(o.get("url").str())))]))
  }
  if locators.keys().length() != objects.keys().length() {
    fail("missing upload receipt objects")
  }
  locators
}

///|
#export_name("finalize")
pub fn finish(host : Js, state : Js, decisions : Js, options : Js) -> Js {
  let session : Session = cast(state)
  let files = session.files.copy()
  let index = empty()
  let reports = []
  let omit : Map[String, Bool] = Map([])
  let keep = session.keep.copy()
  let versions : Map[String, Bytes] = Map([])
  if !options.get("engine").present() {
    options.put("engine", session.engine)
  }
  for candidate in session.candidates {
    let id = candidate.get("id").str()
    let path = candidate.get("sourcePath").str()
    let kind = candidate.get("kind")
    let choice = decisions.get(id)
    let report = object([
      ("id", js(id)),
      ("kind", kind),
      ("sourcePath", js(path)),
      ("delivery", js("embedded")),
      ("retainedSourceBytes", candidate.get("sourceSize")),
    ])
    if !choice.defined() || choice.get("delivery").str() == "embedded" {
      keep[path] = true
      index.put(
        id,
        object([
          ("delivery", js("embedded")),
          ("kind", kind),
          ("path", js(path)),
        ]),
      )
    } else {
      if choice.get("delivery").str() != "progressive" {
        fail("invalid asset delivery")
      }
      if !session.prepared.contains(id) {
        fail("progressive decision has no prepared plan")
      }
      let prepared = session.prepared[id]
      let profile = prepared.get("profile")
      let engine = options.get("engine")
      if profile.get("embedded_prefix").defined() &&
        engine.present() &&
        !host.call("supportsPrefix", [engine]).yes() {
        fail(
          "the final engine range does not support the prepared media prefix",
        )
      }
      let locators = verify(prepared, choice)
      let version = prepared.get("plan").get("assetVersion").str()
      let desc = object([
        ("schema_version", js(1)),
        ("asset_version", js(version)),
        ("kind", kind),
        ("delivery", js("progressive")),
      ])
      for k in profile.keys() {
        desc.put(k, profile.get(k))
      }
      desc.put("locators", locators)
      let encoded = encode(stringify(desc))
      let dir = Assets + version + "/"
      if versions.contains(version) {
        if versions[version] != encoded {
          fail("conflicting receipts for asset version " + version)
        }
      } else {
        versions[version] = encoded
        files.push(file(host, dir + "asset.json", encoded, false))
        files.push(
          file(host, dir + "init.mp4", bytes(prepared.get("init")), false),
        )
      }
      index.put(
        id,
        object([
          ("delivery", js("progressive")),
          ("kind", kind),
          ("path", js(dir + "asset.json")),
          ("sha256", js(hash(host, encoded))),
        ]),
      )
      report.put("delivery", js("progressive"))
      report.put("assetVersion", js(version))
      omit[path] = true
    }
    reports.push(report)
  }
  for id in decisions.keys() {
    if !index.get(id).defined() {
      fail("decision supplied for an unknown asset")
    }
  }
  if !reports.is_empty() {
    files.push(
      file(
        host,
        Assets + "index.json",
        encode(
          stringify(object([("schema_version", js(1)), ("assets", index)])),
        ),
        false,
      ),
    )
  }
  for report in reports {
    let path = report.get("sourcePath").str()
    if omit.contains(path) && !keep.contains(path) {
      report.put("retainedSourceBytes", js(0))
    }
  }
  pack_files(
    host,
    files.filter(fn(f) { !omit.contains(f.path) || keep.contains(f.path) }),
    options,
    array_js(reports),
  )
}
