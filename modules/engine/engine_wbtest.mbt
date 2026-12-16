///|
test "Manifest path ordering uses unsigned UTF-8 lexicographic order" {
  fn fixture(path : String) -> File {
    { path, data: b"", name: encode(path), kind: 0, role: 0, minified: None, }
  }
  let files = ["a", "𐀀", "\u{e000}", "VERSION", "apple", "ab", "META-INF"].map(
    fixture,
  )
  files.sort_by(order)
  assert_eq(
    files.map(f => f.path).join(","),
    "META-INF,VERSION,a,ab,apple,\u{e000},𐀀",
  )
}

///|
test "JSON optimization preserves integer digits and whitespace inside strings" {
  assert_eq(
    compact_json(" { \"value\" : 18446744073709551615, \"text\": \"a  b\" } "),
    "{\"value\":18446744073709551615,\"text\":\"a  b\"}",
  )
}

///|
test "JSON numbers must stay finite even when a later key overwrites them" {
  assert_false(parse("1e400").defined())
  assert_false(parse("{\"n\":-1E+400,\"n\":0}").defined())
  assert_false(parse("1" + "0".repeat(309)).defined())
  assert_true(parse("[1e-400,1e308,\"\\\"1e400\"]").defined())
  assert_true(parse("1" + "0".repeat(309) + "e-2").defined())
}

///|
test "JSON escapes distinguish UTF-16 pairs from literal backslashes" {
  for
    invalid in [
      "\\ud800",
      "\\uDfff",
      "\\uD800\\u0041",
      "\\uDBFF\\uDBFF",
      "\\\\" + "\\uD800",
    ] {
    assert_false(parse("\"" + invalid + "\"").defined())
  }
  for
    valid in [
      "\\ud800\\uDC00", "\\uDBFF\\uDfff", "\\\\uDC00", "\\u005CuD800", "😀",
    ] {
    assert_true(parse("\"" + valid + "\"").defined())
  }
}

///|
test "Progressive profile identity is independent of object insertion order" {
  assert_eq(
    canonical(parse("{\"z\":[1,2],\"a\":{\"b\":1,\"a\":2}}")),
    "{\"a\":{\"a\":2,\"b\":1},\"z\":[1,2]}",
  )
  assert_eq(
    resolve_uri("pages/home.ink", "../videos/caf%C3%A9.mp4"),
    "videos/café.mp4",
  )
}

///|
test "Logical page paths reject reserved or invalid components" {
  assert_true(valid_path("v1.2/page"))
  for
    p in [
      "", "/root", "a//b", "a/../b", "a.ink", "a b", "META-INF/aix/signature",
    ] {
    assert_false(valid_path(p))
  }
}
