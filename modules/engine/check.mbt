///|
priv struct Check {
  host : Js
  texts : Map[String, String]
  configs : Map[String, Js]
  blocks : Map[String, FixedArray[Js]]
  permissions : Map[String, Bool]
  diagnostics : Array[Js]
  declared : Map[String, Bool]
  visiting : Map[String, Bool]
  visited : Map[String, Bool]
  mut scripts : Int32
  mut schemas : Int32
}

///|
extern "js" fn position(text : String, i : Int32) -> Js =
  #| (s,i)=>{const lines=s.slice(0,i).split('\n'); return {line:lines.length,column:[...lines.at(-1)].length+1}}

///|
extern "js" fn code_units(text : String, byte_offset : Int32) -> Int32 =
  #| (s,n)=>new TextDecoder().decode(new TextEncoder().encode(s).subarray(0,n)).length

///|
extern "js" fn valid_path(path : String) -> Bool =
  #| s=>!/[\x00-\x20\x7f-\x9f\\]/.test(s)&&!s.startsWith('META-INF/aix/')&&!/\.(ink|json|wxml|wxss|wcss)$/.test(s)&&s.split('/').every(p=>p&&p!=='.'&&p!=='..')

///|
extern "js" fn script_path(path : String) -> Bool = "s=>/[.][cm]?[jt]s$/.test(s)"

///|
extern "js" fn unique_diagnostics(items : Js) -> Js =
  #| a=>a.sort((x,y)=>(x.path>y.path)-(x.path<y.path)||x.line-y.line||x.column-y.column||(x.code>y.code)-(x.code<y.code))
  #|   .filter((v,i,a)=>!i||JSON.stringify(v)!==JSON.stringify(a[i-1]))

///|
fn Check::text(c : Check, p : String) -> String {
  c.texts.get(p).unwrap_or("")
}

///|
fn Check::config(c : Check, p : String) -> Js {
  c.configs.get(p).unwrap_or(missing())
}

///|
fn Check::definition(c : Check, p : String) -> (String, Int32) {
  for block in c.blocks.get(p).unwrap_or([]) {
    if block.get("0").str() == "script" && block.get("1").get("def").defined() {
      return (block.get("2").str(), block.get("3").int())
    }
  }
  (c.text(p), 0)
}

///|
fn Check::issue(
  c : Check,
  p : String,
  code : String,
  msg : String,
  field~ : String = "",
  pointer~ : String = "",
  at~ : Int32 = -1,
) -> Unit {
  let text = c.text(p)
  let offset = if at >= 0 {
    at
  } else if pointer != "" {
    let (body, start) = c.definition(p)
    let base = if start == 0 { 0 } else { code_units(text, start) }
    base + c.host.call("jsonOffset", [js(body), js(pointer)]).int()
  } else if field == "" {
    0
  } else {
    locate(text, stringify(js(field)))
  }
  let pos = position(text, offset)
  let severity = match code {
    "AIX006"
    | "AIX007"
    | "AIX021"
    | "AIX022"
    | "AIX028"
    | "AIX033"
    | "AIX051" => "warning"
    _ => "error"
  }
  c.diagnostics.push(
    object([
      ("code", js(code)),
      ("severity", js(severity)),
      ("path", js(p)),
      ("line", pos.get("line")),
      ("column", pos.get("column")),
      ("message", js(msg)),
    ]),
  )
}

///|
fn Check::markup(c : Check, p : String, body : String, offset : Int32) -> Unit {
  let error = c.host.call("xml_error", [js(body)])
  if error.defined() {
    c.issue(p, "AIX036", "Invalid markup: " + error.str(), at=offset)
  }
}

///|
fn Check::ink(c : Check, p : String, kind : String) -> Js {
  let mut count = 0
  let mut defs = 0
  let mut value = missing()
  let mut body = ""
  let mut offset = 0
  for block in c.blocks.get(p).unwrap_or([]) {
    let tag = block.get("0").str()
    if tag == "script" && block.get("1").get("def").defined() {
      defs += 1
      body = block.get("2").str()
      offset = code_units(c.text(p), block.get("3").int())
    }
    if tag == kind {
      count += 1
      c.markup(
        p,
        block.get("2").str(),
        code_units(c.text(p), block.get("3").int()),
      )
    }
    if tag == "page" && kind == "widget" {
      c.issue(p, "AIX046", "Widget cannot contain a <page> block")
    }
    if tag == "widget" && kind == "page" {
      c.issue(p, "AIX041", "Page cannot contain a <widget> block")
    }
  }
  if defs == 0 && kind == "page" {
    c.issue(
      p, "AIX050", "Add a <script def> block with a non-empty string for description or navigationBarTitleText",
    )
  } else if defs == 0 && kind == "template" {
    return missing()
  } else if defs != 1 {
    c.issue(p, "AIX013", "Expected exactly one <script def> block")
  } else {
    let role = if kind == "page" { Page } else { Plain }
    value = parse(body, role~)
    if !value.defined() {
      let err = json_error(c.host, body, role~)
      c.issue(
        p,
        "AIX014",
        "Invalid <script def> JSON: " + err.get("message").str(),
        at=offset + err.get("offset").int(),
      )
    }
  }
  if count != 1 {
    match kind {
      "page" =>
        c.issue(p, "AIX015", "Page must contain exactly one <page> block")
      "widget" =>
        c.issue(p, "AIX018", "Widget must contain exactly one <widget> block")
      _ =>
        if value.get("component").is_true() {
          c.issue(
            p, "AIX025", "Component must contain exactly one <template> block",
          )
        }
    }
  }
  value
}

///|
extern "js" fn relative_path(p : String) -> String = "s=>s.replace(/^[/]+/, '')"

///|
fn Check::components(c : Check, p : String, config : Js) -> Unit {
  let refs = config.get("usingComponents")
  if !refs.defined() || c.visited.contains(p) {
    return
  }
  if !refs.is_obj() {
    c.issue(
      p,
      "AIX020",
      "usingComponents must be an object",
      field="usingComponents",
    )
    return
  }
  c.visiting[p] = true
  for tag in refs.keys() {
    let path = refs.get(tag)
    if !path.string() {
      c.issue(
        p,
        "AIX045",
        "Component " + tag + " path must be a string",
        field=tag,
      )
      continue
    }
    if !tag.contains("-") {
      c.issue(
        p,
        "AIX021",
        "Custom component tag " + tag + " should contain a hyphen",
        field=tag,
      )
    }
    let source = relative_path(path.str())
    if path.str().has_prefix("@") {
      c.issue(
        p,
        "AIX022",
        "Host component " + source + " cannot be verified locally",
        field=tag,
      )
      continue
    }
    if !valid_path(source) {
      c.issue(p, "AIX023", "Invalid component path " + source, field=tag)
      continue
    }
    let ink = source + ".ink"
    let legacy = source + ".json"
    let target = if c.texts.contains(ink) { ink } else { legacy }
    if !c.texts.contains(target) {
      c.issue(
        p,
        "AIX024",
        "Component entry " + ink + " or " + legacy + " is missing",
        field=tag,
      )
      continue
    }
    if c.visiting.contains(target) {
      c.issue(
        p,
        "AIX032",
        "Component reference cycle through " + target,
        field=tag,
      )
      continue
    }
    if target == legacy {
      let markup = source + ".wxml"
      if !c.texts.contains(markup) {
        c.issue(
          p,
          "AIX042",
          "Component markup file " + markup + " is missing",
          field=tag,
        )
      } else {
        c.markup(markup, c.text(markup), 0)
      }
    }
    let def = c.config(target)
    if def.defined() && !def.get("component").is_true() {
      c.issue(
        target,
        "AIX026",
        "Component config component field must be true",
        field="component",
      )
    }
    c.components(target, def)
  }
  c.visiting.remove(p)
  c.visited[p] = true
}

///|
fn Check::page(c : Check, path : String) -> Unit {
  let ink = path + ".ink"
  let p = if c.texts.contains(ink) { ink } else { path + ".json" }
  let def = if p == ink {
    c.ink(p, "page")
  } else {
    let markup = path + ".wxml"
    if !c.texts.contains(p) {
      c.issue(p, "AIX016", "Page config file is missing")
    }
    if !c.texts.contains(markup) {
      c.issue(markup, "AIX016", "Page markup file is missing")
    } else {
      c.markup(markup, c.text(markup), 0)
    }
    c.config(p)
  }
  if !def.defined() {
    return
  }
  if !def.is_obj() {
    c.issue(p, "AIX030", "Page config must be an object")
    return
  }
  if is_blank(def.get("description").str()) &&
    is_blank(def.get("navigationBarTitleText").str()) {
    c.issue(
      p,
      "AIX050",
      "Page must define description or navigationBarTitleText as a non-empty string",
      field=if def.get("description").defined() {
        "description"
      } else {
        "navigationBarTitleText"
      },
    )
  }
  let target = def.get("target")
  if target.present() &&
    !["_blank", "_inline", "_current", "blank", "current", "inline"].contains(
      target.str(),
    ) {
    c.issue(
      p,
      "AIX049",
      "Invalid page target: expected _blank, _inline, or _current",
      field="target",
    )
  }
  let schema = def.get("schema")
  if schema.present() && !schema.is_obj() {
    c.issue(
      p,
      "AIX031",
      "Page schema must be an object or null",
      field="schema",
    )
  }
  let data = schema.get("data")
  if data.present() {
    c.schemas += 1
    let (body, _) = c.definition(p)
    let error = c.host.call("schema", [data, js(body)])
    if error.defined() {
      let pointer = error.get("path").str()
      c.issue(
        p,
        "AIX047",
        "Invalid JSON Schema at /schema/data" +
        pointer +
        ": " +
        error.get("message").str(),
        pointer="/schema/data" + pointer,
      )
    }
  }
  c.components(p, def)
}

///|
fn Check::structure(c : Check, app : Js) -> Unit {
  let p = "app.json"
  let engine = app.get("engine")
  if engine.defined() &&
    (!engine.string() || !c.host.call("valid_engine", [engine]).yes()) {
    c.issue(p, "AIX005", "Invalid engine range", field="engine")
  }
  if app.get("window").defined() && !app.get("window").is_obj() {
    c.issue(p, "AIX034", "window must be an object", field="window")
  }
  let permissions = app.get("permissions")
  if permissions.defined() && !permissions.array() {
    c.issue(
      p,
      "AIX038",
      "permissions must be an array of strings",
      field="permissions",
    )
  }
  for i, v in permissions.items() {
    let pointer = "/permissions/" + i.to_string()
    if !v.string() {
      c.issue(p, "AIX037", "permissions must contain only strings", pointer~)
      continue
    }
    let name = v.str()
    match name {
      "INTERNET"
      | "GEOLOCATION"
      | "CAMERA"
      | "RECORD_AUDIO"
      | "READ_MEDIA_IMAGES"
      | "CREATE_MEDIA_IMAGES"
      | "READ_MEDIA_AUDIO"
      | "CREATE_MEDIA_AUDIO"
      | "READ_DEVICE_SERIAL_NUMBER_LEGACY" => ()
      _ => c.issue(p, "AIX006", "Unknown Ink permission " + name, pointer~)
    }
    if c.permissions.contains(name) {
      c.issue(p, "AIX007", "Duplicate permission " + name, pointer~)
    }
    c.permissions[name] = true
  }
  let pages = app.get("pages")
  if !pages.array() {
    c.issue(p, "AIX008", "pages must be an array of paths", field="pages")
  }
  let valid_pages = []
  for i, page in pages.items() {
    let pointer = "/pages/" + i.to_string()
    let path = page.str()
    if !page.string() {
      c.issue(p, "AIX040", "Page entry must be a string path", pointer~)
    } else if !valid_path(path) {
      c.issue(p, "AIX039", "Invalid page path " + path, pointer~)
    } else if c.declared.contains(path) {
      c.issue(p, "AIX009", "Duplicate entry path " + path, pointer~)
    } else {
      c.declared[path] = true
      valid_pages.push(path)
    }
  }
  let entry = app.get("entryPagePath")
  if pages.array() && entry.present() && !c.declared.contains(entry.str()) {
    c.issue(
      p,
      "AIX048",
      "entryPagePath must be a path declared in pages",
      field="entryPagePath",
    )
  }
  let widgets = app.get("widgets")
  if widgets.defined() && !widgets.array() {
    c.issue(p, "AIX010", "widgets must be an array", field="widgets")
  }
  let valid_widgets : Array[Js] = []
  for i, w in widgets.items() {
    let pointer = "/widgets/" + i.to_string()
    let path = w.get("path").str()
    if !w.is_obj() {
      c.issue(p, "AIX043", "Widget must be an object", pointer~)
      continue
    }
    if !valid_path(path) {
      c.issue(
        p,
        "AIX044",
        "Widget path must be a non-empty extensionless relative path",
        pointer=pointer + "/path",
      )
      continue
    }
    if c.declared.contains(path) {
      c.issue(
        p,
        "AIX009",
        "Duplicate entry path " + path,
        pointer=pointer + "/path",
      )
      continue
    }
    c.declared[path] = true
    valid_widgets.push(w)
    let family = w.get("family").str()
    if family != "1x1" && family != "1x2" {
      c.issue(
        p,
        "AIX011",
        "Unsupported Widget family " + family,
        pointer=pointer + "/family",
      )
    }
    let placement = w.get("placement")
    if placement.defined() &&
      !["persistent", "overlay"].contains(placement.str()) {
      c.issue(
        p,
        "AIX012",
        "Widget placement must be persistent or overlay",
        pointer=pointer + "/placement",
      )
    }
    for key in ["displayName", "description"] {
      if w.get(key).present() && !w.get(key).string() {
        c.issue(
          p,
          "AIX035",
          "Widget " + key + " must be a string or null",
          pointer=pointer + "/" + key,
        )
      }
    }
  }
  for path, _ in c.blocks {
    if !c.declared.contains(slice(path, 0, -4)) {
      c.configs[path] = c.ink(path, "template")
    }
  }
  c.components(p, app)
  for path in valid_pages {
    c.page(path)
  }
  for w in valid_widgets {
    let path = w.get("path").str() + ".ink"
    if !c.texts.contains(path) {
      c.issue(path, "AIX017", "Widget .ink entry is missing")
      continue
    }
    let def = c.ink(path, "widget")
    if def.defined() &&
      def.get("widget").get("family").str() != w.get("family").str() {
      c.issue(
        path,
        "AIX019",
        "Widget family must match app.json",
        field="family",
      )
    }
    c.components(path, def)
  }
  for path, config in c.configs {
    if config.get("component").is_true() {
      c.components(path, config)
    }
  }
}

///|
fn Check::require(c : Check, p : String, at : Int32, name : String) -> Unit {
  if c.permissions.contains(name) {
    return
  }
  if name == "INTERNET" {
    c.issue(
      p,
      "AIX033",
      "Network API is used without INTERNET in app.json.permissions; Ink does not currently gate every network API",
      at~,
    )
  } else {
    c.issue(
      p,
      "AIX027",
      "API use requires app.json.permissions to include " + name,
      at~,
    )
  }
}

///|
fn property(prop : Js) -> String {
  let key = prop.get("key")
  if key.get("name").defined() {
    key.get("name").str()
  } else {
    key.get("value").str()
  }
}

///|
fn Check::script(
  c : Check,
  p : String,
  body : String,
  base : Int32,
  lang : String,
) -> Unit {
  c.scripts += 1
  let ast = c.host.call("script", [js(body), js(lang), js(false)])
  if ast.get("error").yes() {
    c.issue(
      p,
      "AIX029",
      ast.get("error").str(),
      at=base + ast.get("offset").int(),
    )
    return
  }
  for call in ast.get("calls").items() {
    let at = base + call.get("offset").int()
    let name = call.get("name").str()
    let args = call.get("args")
    let mut unknown = ""
    match name {
      "navigator.geolocation.getCurrentPosition"
      | "navigator.geolocation.watchPosition" => c.require(p, at, "GEOLOCATION")
      "fetch" | "wx.request" | "wx.downloadFile" | "wx.uploadFile" =>
        c.require(p, at, "INTERNET")
      "WebSocket" | "EventSource" | "XMLHttpRequest" =>
        if call.get("construct").yes() {
          c.require(p, at, "INTERNET")
        }
      "navigator.mediaDevices.getUserMedia" => {
        let arg = args.get("0")
        let mut known = false
        for prop in arg.get("properties").items() {
          let key = property(prop)
          let v = prop.get("value")
          if key == "audio" || key == "video" {
            known = true
            let permission = if key == "audio" {
              "RECORD_AUDIO"
            } else {
              "CAMERA"
            }
            match v.get("type").str() {
              "Literal" if v.get("value").boolean() =>
                if v.get("value").is_true() {
                  c.require(p, at, permission)
                }
              "ObjectExpression" => c.require(p, at, permission)
              _ => unknown = "getUserMedia constraints"
            }
          }
        }
        if !known {
          unknown = "getUserMedia constraints"
        }
      }
      "navigator.mediaLibrary.save" =>
        unknown = "mediaLibrary.save() Blob MIME type"
      "navigator.mediaLibrary.get" | "navigator.mediaLibrary.list" => {
        let arg = args.get(if name.has_suffix(".get") { "1" } else { "0" })
        let mut media = if !arg.defined() ||
          arg.get("type").str() == "ObjectExpression" {
          "image"
        } else {
          ""
        }
        for prop in arg.get("properties").items() {
          if property(prop) == "mediaType" {
            media = prop.get("value").get("value").str()
          }
        }
        match media {
          "image" => c.require(p, at, "READ_MEDIA_IMAGES")
          "audio" => c.require(p, at, "READ_MEDIA_AUDIO")
          _ => unknown = "mediaLibrary mediaType"
        }
      }
      _ => ()
    }
    if unknown != "" {
      c.issue(
        p,
        "AIX028",
        "Cannot determine " +
        unknown +
        " statically; verify app.json.permissions",
        at~,
      )
    }
  }
}

///|
#export_name("check")
pub fn check(host : Js, inputs : Js) -> Js {
  let c : Check = {
    host,
    texts: {},
    configs: {},
    blocks: {},
    diagnostics: [],
    permissions: {},
    declared: {},
    visiting: {},
    visited: {},
    scripts: 0,
    schemas: 0,
  }
  let mut app_found = false
  let mut count = 0
  let files = collect(host, inputs, true)
  for f in files {
    let p = f.path
    if image_info(f) is Some(image) && image.warning(p) is Some(message) {
      c.issue(p, "AIX051", message)
    }
    if p == "app.json" {
      app_found = true
    }
    if !(p.has_suffix(".json") ||
      p.has_suffix(".ink") ||
      p.has_suffix(".wxml") ||
      script_path(p)) {
      continue
    }
    count += 1
    let source = text_of(host, f)
    if !source.defined() {
      c.issue(p, "AIX002", "Failed to decode " + p + " as UTF-8")
      continue
    }
    let text = source.str()
    c.texts[p] = text
    if p == "app.json" {
      c.read_config(p, text, App)
    } else if p.has_suffix(".ink") {
      c.blocks[p] = host.call("blocks", [source]).items()
    }
  }
  let app = c.config("app.json")
  let pages = page_metadata(app, files)
  for path, text in c.texts {
    if path != "app.json" && path.has_suffix(".json") {
      c.read_config(path, text, json_role(path, pages))
    }
  }
  if !app_found {
    c.issue("app.json", "AIX003", "app.json is required")
  } else if app.defined() && !app.is_obj() {
    c.issue("app.json", "AIX004", "app.json must be an object")
  } else if app.is_obj() {
    c.structure(app)
    for p, text in c.texts {
      if script_path(p) {
        c.script(p, text, 0, p)
      }
      for b in c.blocks.get(p).unwrap_or([]) {
        let attrs = b.get("1")
        if b.get("0").str() == "script" && !attrs.get("def").defined() {
          c.script(
            p,
            b.get("2").str(),
            code_units(text, b.get("3").int()),
            if attrs.get("lang").str() == "ts" {
              "inline.ts"
            } else {
              "inline.js"
            },
          )
        }
      }
    }
  }
  let coverage = object([
    ("text_files", js(count)),
    ("structure", js(app.is_obj())),
    ("scripts", js(c.scripts)),
    ("schemas", js(c.schemas)),
  ])
  let report = object([
    ("diagnostics", unique_diagnostics(array_js(c.diagnostics))),
  ])
  object([("report", report), ("coverage", coverage)])
}

///|
fn Check::read_config(
  c : Check,
  path : String,
  text : String,
  role : JsonRole,
) -> Unit {
  let value = parse(text, role~)
  if value.defined() {
    c.configs[path] = value
  } else {
    let error = json_error(c.host, text, role~)
    c.issue(
      path,
      "AIX001",
      "Invalid JSON: " + error.get("message").str(),
      at=error.get("offset").int(),
    )
  }
}
