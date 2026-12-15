///|
test "CRC32 standard vectors" {
  assert_eq(crc32(b""), 0U)
  assert_eq(crc32(b"123456789"), 0xcbf43926U)
}

///|
test "sliced CRC32 agrees with the byte recurrence on unaligned tails" {
  let input = Bytes::makei(513, i => (i * 43).to_byte())
  for n in 0..<513 {
    let mut c = 0xffffffffU
    for b in input[1:1 + n] {
      c = (c >> 8) ^ crc_table[((c ^ b.to_uint()) & 255).reinterpret_as_int()]
    }
    assert_eq(crc32(input[1:1 + n]), c ^ 0xffffffffU)
  }
}
