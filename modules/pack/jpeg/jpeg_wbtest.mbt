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
