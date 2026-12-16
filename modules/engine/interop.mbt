///|
#external
pub type Js

///|
fn[T] js(v : T) -> Js = "%identity"

///|
fn[T] cast(v : Js) -> T = "%identity"

///|
extern "js" fn Js::get(self : Js, k : String) -> Js = "(v,k)=>v?.[k]"

///|
extern "js" fn Js::put(self : Js, k : String, v : Js) -> Unit = "(o,k,v)=>{o[k]=v}"

///|
extern "js" fn Js::str(self : Js) -> String = "v=>typeof v==='string'?v:''"

///|
extern "js" fn Js::int(self : Js) -> Int32 = "v=>v|0"

///|
extern "js" fn Js::yes(self : Js) -> Bool = "v=>!!v"

///|
extern "js" fn Js::defined(self : Js) -> Bool = "v=>v!==undefined"

///|
extern "js" fn Js::is_obj(self : Js) -> Bool = "v=>v!==null&&typeof v==='object'&&!Array.isArray(v)"

///|
extern "js" fn Js::array(self : Js) -> Bool = "Array.isArray"

///|
extern "js" fn Js::items(self : Js) -> FixedArray[Js] = "v=>Array.isArray(v)?v:[]"

///|
extern "js" fn Js::keys(self : Js) -> FixedArray[String] = "v=>Object.keys(v??{})"

///|
extern "js" fn Js::call(self : Js, k : String, args : FixedArray[Js]) -> Js = "(o,k,a)=>o[k](...a)"

///|
extern "js" fn empty() -> Js = "()=>({})"

///|
extern "js" fn missing() -> Js = "()=>undefined"

///|
extern "js" fn stringify(v : Js) -> String = "JSON.stringify"

///|
extern "js" fn parse_native(s : String) -> Js = "s=>{try{return JSON.parse(s)}catch{return undefined}}"

///|
/// A number can overflow a double only with a positive exponent or
/// at least 309 integer digits. Skip tokenization for ordinary metadata.
extern "js" fn may_overflow(s : String) -> Bool =
  #| s=>/\d[eE]\+?\d|\d{309}/.test(s)

///|
/// JSON.parse accepts Infinity on overflow. Check the original tokens so
/// duplicate keys cannot hide it, and skip quoted strings including escapes.
/// Report the last digit, matching the Rust reader's error position.
extern "js" fn overflow_offset(s : String) -> Int32 =
  #| s=>{
  #|   const tokens=/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  #|   let match;
  #|   while((match=tokens.exec(s))){
  #|     if(match[0][0]!=='"'&&!Number.isFinite(Number(match[0])))return tokens.lastIndex-1;
  #|   }
  #|   return -1;
  #| }

///|
fn parse(s : String) -> Js {
  let value = parse_native(s)
  if value.defined() && may_overflow(s) && overflow_offset(s) >= 0 {
    return missing()
  }
  value
}

///|
fn json_error(host : Js, text : String) -> Js {
  let err = host.call("jsonError", [js(text)])
  if err.defined() {
    return err
  }
  object([
    ("message", js("number out of range")),
    ("offset", js(overflow_offset(text))),
  ])
}

///|
extern "js" fn fail(s : String) -> Unit = "s=>{throw new Error(s)}"

///|
extern "js" fn encode(s : String) -> Bytes = "s=>new TextEncoder().encode(s)"

///|
extern "js" fn decode(b : Bytes) -> String = "b=>new TextDecoder().decode(b)"

///|
extern "js" fn bytes(v : Js) -> Bytes = "v=>v instanceof Uint8Array?v:Uint8Array.from(v)"

///|
fn object(fields : Array[(String, Js)]) -> Js {
  let obj = empty()
  for pair in fields {
    obj.put(pair.0, pair.1)
  }
  obj
}

///|
extern "js" fn Js::string(self : Js) -> Bool = "v=>typeof v==='string'"

///|
extern "js" fn Js::boolean(self : Js) -> Bool = "v=>typeof v==='boolean'"

///|
extern "js" fn Js::is_true(self : Js) -> Bool = "v=>v===true"

///|
extern "js" fn Js::present(self : Js) -> Bool = "v=>v!=null"

///|
extern "js" fn slice(s : String, start : Int32, end : Int32) -> String = "(s,a,b)=>s.slice(a,b)"

///|
extern "js" fn locate(s : String, token : String) -> Int32 = "(s,t)=>Math.max(0,s.indexOf(t))"

///|
extern "js" fn is_blank(s : String) -> Bool = "s=>!s.trim()"

///|
extern "js" fn dirname(path : String) -> String = "s=>s.slice(0,s.lastIndexOf('/')+1)"

///|
extern "js" fn json_type(v : Js) -> String = "v=>v===null?'null':Array.isArray(v)?'array':typeof v"

///|
extern "js" fn notify(cb : Js, event : Js) -> Unit = "(f,e)=>f?.(e)"

///|
fn stage(cb : Js, name : String) -> Unit {
  notify(cb, object([("type", js(name))]))
}

///|
fn[T] array_js(a : Array[T]) -> Js {
  js(FixedArray::from_array(a))
}
