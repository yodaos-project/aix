///|
test "Image signatures recognize common formats without decoding them" {
  for
    (path, header, format) in [
      ("a.GIF", b"GIF87a", "GIF"),
      ("b.gif", b"GIF89a", "GIF"),
      ("c.webp", b"RIFF\x00\x00\x00\x00WEBP", "WebP"),
      ("d.bmp", b"BM", "BMP"),
      ("e.avif", b"\x00\x00\x00\x20ftypavif", "AVIF"),
      ("f.tif", b"II\x2a\x00", "TIFF"),
      ("g.tiff", b"MM\x00\x2a", "TIFF"),
      ("h.ico", b"\x00\x00\x01\x00", "ICO"),
      ("i.svg", b"<?xml version='1.0'?>\n<!-- icon --><svg/>", "SVG"),
    ] {
    let file : File = {
      path,
      data: header,
      name: encode(path),
      kind: 0,
      role: 0,
      minified: None,
    }
    let image = image_info(file).unwrap()
    assert_eq(image.detected, Some(format))
    assert_eq(image.warning(path), None)
  }
  for data in [b"", b"\x89PNG", b"\xff\xd8", b"RIFF1234WAVE", b"<svgx/>"] {
    assert_eq(image_signature(data), None)
  }
}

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
test "reader boundary rounds the significand before applying the exponent" {
  for sign in ["", "-"] {
    for literal in ["1.7976931348623158e308", "17976931348623158E+292"] {
      assert_false(parse(sign + literal).defined())
    }
    let text = "[" +
      sign +
      "1.79769313486231581e308," +
      sign +
      "1.7976931348623157e308]"
    let parsed = parse(text)
    assert_true(parsed.defined())
    assert_eq(stringify(parsed.get("0")), stringify(parsed.get("1")))
  }
}

///|
test "field uniqueness follows object roles and resets on each array element" {
  for key in ["path", "placement", "family", "description", "displayName"] {
    let field = "\"" + key + "\":\"a\""
    assert_false(
      parse("{\"widgets\":[{" + field + "," + field + "}]}", role=App).defined(),
    )
    assert_true(
      parse("{\"widgets\":[{" + field + "},{" + field + "}]}", role=App).defined(),
    )
  }
  let map = "{\"description\":\"x\",\"description\":\"y\"}"
  assert_true(parse("{\"schema\":{\"data\":" + map + "}}", role=Page).defined())
  assert_true(
    parse("{\"widgets\":{\"card\":" + map + "}}", role=Plain).defined(),
  )
  assert_false(
    parse("{\"widgets\":{\"card\":" + map + "}}", role=Locale).defined(),
  )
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

///|
test "Page locales validate both page and translation fields" {
  let pages : Map[String, Bool] = { "app.en.json": true }
  let role = json_role("app.en.json", pages)
  assert_false(
    parse("{\"description\" : \"x\", \"description\": \"y\"}", role~).defined(),
  )
  assert_false(
    parse(
      "{\"widgets\":{\"card\":{\"displayName\":\"a\",\"displayName\":\"b\"}}}",
      role~,
    ).defined(),
  )
  assert_false(parse("\"\\ud800\\n\"").defined())
}

///|
test "Small magnitudes cannot trigger the reader overflow guard" {
  assert_eq(reader_magnitude("0e500"), 0.0)
  assert_eq(reader_magnitude("1e-500"), 0.0)
  assert_eq(reader_magnitude("0.25"), 0.0)
}

///|
test "The archive writer rejects reserved entries even if discovery is bypassed" {
  for name in ["VERSION", "META-INF/aix/manifest.json"] {
    let entry : File = {
      path: name,
      data: b"",
      name: encode(name),
      kind: 0,
      role: 0,
      minified: None,
    }
    let result = attempt(fn() {
      pack_files(empty(), [entry], object([("id", js("build"))]), list())
    })
    assert_true(result.get("error").str().contains(name))
  }
}
