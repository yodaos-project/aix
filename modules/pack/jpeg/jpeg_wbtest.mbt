///|
test "Huffman lookahead handles signed payloads and long codes" {
  // A one-bit code for category 1, a 16-bit code for category 10.
  let book = codebook(
    2, b"\x01\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x01\x01\x2a",
  )
  let output = FixedArray::make(64, (0 : Byte))
  let writer : Scan = {
    input: b"",
    end_bit: 0,
    bit: 0,
    output,
    pos: 0,
    pending: 0,
    bits: 0,
  }
  for v in [-1, 1, -1023, 777] {
    writer.emit(book, if v.abs() > 1 { 2 } else { 0 }, v)
  }
  assert_eq(writer.pending, 0)
  output[writer.pos] = 255
  output[writer.pos + 1] = 217
  let reader = read_scan(Bytes::from_array(output[:writer.pos + 2]), 0)
  for v in [-1, 1, -1023, 777] {
    let entry = reader.take(book)
    assert_eq(entry >> 10, v)
    assert_eq((entry >> 5) & 15, if v.abs() > 1 { 2 } else { 0 })
  }
  assert_eq(reader.bit, reader.end_bit)
}

///|
test "Reject invalid Huffman definitions and out-of-range coefficients" {
  let book = codebook(0, b"\x01" + Bytes::make(16, 0))
  let scan = read_scan(b"\x80\xff\xd9", 0)
  fn fallback(run : () -> Unit raise UsePixelCodec) -> Bool {
    try {
      run()
      false
    } catch {
      UsePixelCodec => true
    }
  }
  assert_true(fallback(() => ignore(scan.take(book))))
  assert_true(fallback(() => scan.emit(book, 0, 2048)))
  assert_true(fallback(() => scan.emit(book, 0, 1)))
  assert_true(fallback(() => ignore(codebook(0, b"\x02" + Bytes::make(17, 0)))))
  assert_true(
    fallback(() => ignore(codebook(0, b"\x01" + Bytes::make(15, 0) + b"\x0c"))),
  )
}

///|
test "Baseline JPEG rejects invalid tables, block runs and padding" {
  // A single 8x8 MCU. DC zero has code 0. AC codes 00, 01, 10 denote
  // EOB, sixteen zeros and a run of fifteen zeros followed by magnitude 1.
  let soi = b"\xff\xd8"
  let ones = Bytes::make(64, 1)
  let tables = b"\xff\xdb\x00\x84\x00" + ones + b"\x01" + ones
  let frame = b"\xff\xc0\x00\x11\x08\x00\x08\x00\x08\x03\x01\x11\x00\x02\x11\x01\x03\x11\x01"
  let dc = b"\x01" + Bytes::make(16, 0)
  let ac = b"\x00\x03" + Bytes::make(14, 0) + b"\x00\xf0\xf1"
  let books = b"\xff\xc4\x00\x4e\x00" +
    dc +
    b"\x01" +
    dc +
    b"\x10" +
    ac +
    b"\x11" +
    ac
  let sos = b"\xff\xda\x00\x0c\x03\x01\x00\x02\x11\x03\x11\x00\x3f\x00"
  let prefix = soi + tables + frame + books + sos
  let tail = b"\x00\x7f\xff\xd9"
  assert_eq(requantize(prefix + tail, 100), prefix + tail)
  for
    data in [
      soi + ones,
      soi + b"\xff\xdb\x00\x03\x00" + ones,
      soi + b"\xff\xc4\x00\x14\x02" + dc,
      soi + books + books,
      soi + b"\xff\xc4\x00\x14" + Bytes::make(18, 0),
      soi + frame + frame,
      soi + b"\xff\xc0\x00\x11\x08\x00\x00" + frame[7:].to_owned(),
      soi + sos,
      soi + b"\xff\xc2\x00\x02" + ones,
      soi +
      b"\xff\xdb\x00\x84\x00" +
      Bytes::make(64, 0) +
      b"\x01" +
      ones +
      frame +
      books +
      sos +
      tail,
      prefix + b"\x00\x7f",
      prefix + b"\x00\x00\xff\xd9",
      prefix + b"\x2a\x80\xff\xd9", // DC, four 16-zero runs
      prefix + b"\x2b\x40\xff\xd9", // DC, three 16-zero runs and a nonzero past k=63
    ] {
    let rejected = try {
      ignore(requantize(data, 90))
      false
    } catch {
      UsePixelCodec => true
    }
    assert_true(rejected)
  }
}
