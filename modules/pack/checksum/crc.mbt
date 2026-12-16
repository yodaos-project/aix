///|
// IEEE CRC32, slicing by 16 to break the per-byte dependency chain.
let crc_table : FixedArray[UInt32] = FixedArray::makei(256, fn(i) {
  let mut c = i.reinterpret_as_uint()
  for _ in 0..<8 {
    c = (c >> 1) ^ (if (c & 1) == 0 { 0U } else { 0xedb88320U })
  }
  c
})

///|
fn build_table() -> FixedArray[UInt32] {
  let t = FixedArray::make(4096, 0U)
  for k in 0..<256 {
    let mut value = crc_table[k]
    for s in 0..<16 {
      t[256 * s + k] = value
      value = (value >> 8) ^ crc_table[(value & 255).reinterpret_as_int()]
    }
  }
  t
}

///|
let tables : FixedArray[UInt32] = build_table()

///|
pub fn crc32(data : BytesView) -> UInt32 {
  let mut c = 0xffffffffU
  let mut pos = 0
  // Each index lies in its 256-element slice. The loop guard proves
  // all 16 bytes are in range, including for the final block.
  while data.length() - pos >= 16 {
    c = tables.unsafe_get(
        3840 +
        ((c & 255).reinterpret_as_int() ^ data.unsafe_get(pos + 0).to_int()),
      ) ^
      tables.unsafe_get(
        3584 +
        (
          ((c >> 8) & 255).reinterpret_as_int() ^
          data.unsafe_get(pos + 1).to_int()
        ),
      ) ^
      tables.unsafe_get(
        3328 +
        (
          ((c >> 16) & 255).reinterpret_as_int() ^
          data.unsafe_get(pos + 2).to_int()
        ),
      ) ^
      tables.unsafe_get(
        3072 +
        (
          ((c >> 24) & 255).reinterpret_as_int() ^
          data.unsafe_get(pos + 3).to_int()
        ),
      ) ^
      tables.unsafe_get(2816 + data.unsafe_get(pos + 4).to_int()) ^
      tables.unsafe_get(2560 + data.unsafe_get(pos + 5).to_int()) ^
      tables.unsafe_get(2304 + data.unsafe_get(pos + 6).to_int()) ^
      tables.unsafe_get(2048 + data.unsafe_get(pos + 7).to_int()) ^
      tables.unsafe_get(1792 + data.unsafe_get(pos + 8).to_int()) ^
      tables.unsafe_get(1536 + data.unsafe_get(pos + 9).to_int()) ^
      tables.unsafe_get(1280 + data.unsafe_get(pos + 10).to_int()) ^
      tables.unsafe_get(1024 + data.unsafe_get(pos + 11).to_int()) ^
      tables.unsafe_get(768 + data.unsafe_get(pos + 12).to_int()) ^
      tables.unsafe_get(512 + data.unsafe_get(pos + 13).to_int()) ^
      tables.unsafe_get(256 + data.unsafe_get(pos + 14).to_int()) ^
      tables.unsafe_get(0 + data.unsafe_get(pos + 15).to_int())
    pos = pos + 16
  }
  while pos < data.length() {
    c = (c >> 8) ^
      crc_table[((c ^ data[pos].to_uint()) & 255).reinterpret_as_int()]
    pos = pos + 1
  }
  c ^ 0xffffffffU
}
