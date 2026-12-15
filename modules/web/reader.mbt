///|
#external
pub type Js

///|
extern "js" fn length(files : Js) -> Int32 = "(xs)=>xs.length"

///|
extern "js" fn is_object(v : Js) -> Bool = "v=>v!==null&&typeof v==='object'&&!Array.isArray(v)"

///|
extern "js" fn keys(v : Js) -> FixedArray[String] = "Object.keys"

///|
extern "js" fn valid_budget(v : Js, k : String) -> Bool = "(v,k)=>Number.isSafeInteger(v[k])&&v[k]>=0"

///|
extern "js" fn invalid(msg : String) -> Unit = "s=>{throw new Error('Invalid read limits: '+s)}"

///|
#export_name("validateLimits")
pub fn validate_limits(limits : Js) -> Unit {
  if !is_object(limits) {
    invalid("expected an object")
  }
  for key in keys(limits) {
    match key {
      "maxEntries" | "maxEntryBytes" | "maxTotalBytes" =>
        if !valid_budget(limits, key) {
          invalid(key)
        }
      _ => invalid("unknown field " + key)
    }
  }
}
