///|
/// JS records are the existing CheckEngine contract in ts/check/types.ts.
priv struct Diagnostic {
  code : String
  severity : String
}

///|
priv struct Coverage {
  text_files : Int32
  structure : Bool
  scripts : Int32
  schemas : Int32
}

///|
extern "js" fn diagnostics(prepared : Js) -> FixedArray[Diagnostic] = "(p) => p.report.diagnostics"

///|
extern "js" fn coverage(prepared : Js) -> Coverage = "(p) => p.coverage"

///|
extern "js" fn begin_check(options : Js, count : Int32) -> Unit =
  #| (options, fileCount) => options?.onProgress?.({ type: 'checking_sources', fileCount })

///|
extern "js" fn checked(
  options : Js,
  id : String,
  label : String,
  errors : Int32,
  warnings : Int32,
  status : String,
  detail : String,
) -> Unit =
  #| (options, id, label, errors, warnings, status, detail) =>
  #|   options?.onProgress?.({ type: 'check_finished', check: {
  #|     id, label, errors, warnings, status, ...(detail ? {detail} : {})
  #|   }})

///|
extern "js" fn collect(options : Js, prepared : Js) -> Js =
  #| (options, p) => {
  #|   options?.onProgress?.({ type: 'collecting_diagnostics' });
  #|   return p.report;
  #| }

///|
extern "js" fn prepare_sources(engine : Js, files : Js) -> Js =
  #| (engine, files) => engine.prepare_aix_check(files)

///|
priv struct Counts {
  id : String
  mut errors : Int32
  mut warnings : Int32
}

///|
fn counts(id : String) -> Counts {
  { id, errors: 0, warnings: 0, }
}

///|
fn Counts::emit(
  self : Counts,
  options : Js,
  label : String,
  detail : String,
) -> Unit {
  let status = if self.errors > 0 {
    "failed"
  } else if self.warnings > 0 {
    "warning"
  } else if detail != "" {
    "skipped"
  } else {
    "passed"
  }
  checked(options, self.id, label, self.errors, self.warnings, status, detail)
}

///|
fn count(n : Int32, unit : String) -> String {
  n.to_string() + " " + unit + (if n == 1 { "" } else { "s" })
}

///|
/// Keep the five progress events in SDK order, including skipped checks.
#export_name("checkSource")
pub fn check_source(files : Js, engine : Js, options : Js) -> Js {
  begin_check(options, length(files))
  let prepared = prepare_sources(engine, files)
  let json = counts("json")
  let structure = counts("structure")
  let syntax = counts("syntax")
  let permissions = counts("permissions")
  let schemas = counts("schemas")
  for diagnostic in diagnostics(prepared) {
    let group = match diagnostic.code {
      "AIX001" | "AIX002" | "AIX014" => json
      "AIX006"
      | "AIX007"
      | "AIX027"
      | "AIX028"
      | "AIX033"
      | "AIX037"
      | "AIX038" => permissions
      "AIX029" => syntax
      "AIX031" | "AIX047" => schemas
      _ => structure
    }
    if diagnostic.severity == "error" {
      group.errors += 1
    } else {
      group.warnings += 1
    }
  }
  let c = coverage(prepared)
  let blocked = "app.json could not be validated"
  let parse_error = "some source files could not be parsed"
  json.emit(
    options,
    "JSON syntax and text encoding (" + count(c.text_files, "file") + ")",
    if c.text_files == 0 {
      "no text source files"
    } else {
      ""
    },
  )
  structure.emit(
    options,
    "App, Page, Widget, and component structure",
    if !c.structure {
      blocked
    } else if json.errors > 0 {
      parse_error
    } else {
      ""
    },
  )
  syntax.emit(
    options,
    "JS/TS syntax (" + count(c.scripts, "script") + ")",
    if !c.structure {
      blocked
    } else if c.scripts == 0 {
      "no scripts to check"
    } else {
      ""
    },
  )
  permissions.emit(
    options,
    "Permission declarations and direct API use",
    if !c.structure {
      blocked
    } else if json.errors + syntax.errors > 0 {
      parse_error
    } else {
      ""
    },
  )
  schemas.emit(
    options,
    "Page JSON Schemas (" + count(c.schemas, "schema") + ")",
    if !c.structure {
      blocked
    } else if c.schemas == 0 {
      "no Page schemas checked"
    } else {
      ""
    },
  )
  collect(options, prepared)
}
