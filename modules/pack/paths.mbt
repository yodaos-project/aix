///|
/// Compute the normalized start and check components without allocating.
/// An error is encoded as -start - 1 to retain the original diagnostic.
#export_name("aix_mbt_path")
pub fn path(length : Int32, source : Int32) -> Int32 {
  let mut start = 0
  if source != 0 {
    while start + 1 < length &&
          at(start) == b'.'.to_int() &&
          at(start + 1) == b'/'.to_int() {
      start = start + 2
    }
    while start < length && at(start) == b'/'.to_int() {
      start = start + 1
    }
  }
  let mut part = start
  for i = start; i <= length; i = i + 1 {
    let c = if i == length { b'/'.to_int() } else { at(i) }
    if c == b'/'.to_int() {
      if i == part ||
        (i == part + 1 && at(part) == b'.'.to_int()) ||
        (
          i == part + 2 &&
          at(part) == b'.'.to_int() &&
          at(part + 1) == b'.'.to_int()
        ) {
        return -start - 1
      }
      part = i + 1
    } else if c == b'\\'.to_int() {
      return -start - 1
    }
  }
  start
}

///|
/// ASCII case-insensitive extension matching, sharing the same classification
/// between file preparation and compression. Hex values are packed ASCII.
#export_name("aix_mbt_kind")
pub fn kind(length : Int32) -> Int32 {
  let mut suffix = 0U
  let mut shift = 0
  for i = length - 1; i >= 0 && shift <= 24; i = i - 1 {
    let c = at(i)
    if c == b'.'.to_int() {
      break
    }
    if c < 65 || c > 122 {
      return 0
    }
    suffix = suffix | ((c | 32).reinterpret_as_uint() << shift)
    shift = shift + 8
  }
  if length <= shift / 8 || at(length - shift / 8 - 1) != 46 {
    return 0
  }
  match suffix {
    0x6a736f6eU => 1 // json
    0x6a73U | 0x7473U => 2 // js, ts
    0x696e6bU => 3 // ink
    0x706e67U => 4 // png
    0x6a7067U | 0x6a706567U => 5 // jpg, jpeg
    _ => 0
  }
}

///|
/// A .aix path component excludes its descendants, including their rules.
/// Only a final .aixignore component defines rules for its parent directory.
#export_name("aix_mbt_role")
pub fn role(length : Int32) -> Int32 {
  let mut part = 0
  for i in 0..<length {
    if at(i) == b'/'.to_int() {
      if i == part + 4 &&
        at(part) == b'.'.to_int() &&
        at(part + 1) == b'a'.to_int() &&
        at(part + 2) == b'i'.to_int() &&
        at(part + 3) == b'x'.to_int() {
        return 1
      }
      part = i + 1
    }
  }
  if length == part + 10 &&
    at(part) == b'.'.to_int() &&
    at(part + 1) == b'a'.to_int() &&
    at(part + 2) == b'i'.to_int() &&
    at(part + 3) == b'x'.to_int() &&
    at(part + 4) == b'i'.to_int() &&
    at(part + 5) == b'g'.to_int() &&
    at(part + 6) == b'n'.to_int() &&
    at(part + 7) == b'o'.to_int() &&
    at(part + 8) == b'r'.to_int() &&
    at(part + 9) == b'e'.to_int() {
    return 2
  }
  0
}
