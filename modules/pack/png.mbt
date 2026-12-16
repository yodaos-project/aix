///|
/// Select a predictor per scanline by the sum of absolute signed residuals.
fn paeth(left : Int32, above : Int32, corner : Int32) -> Int32 {
  let a = (above - corner).abs()
  let b = (left - corner).abs()
  let c = (left + above - 2 * corner).abs()
  if a <= b && a <= c {
    left
  } else if b <= c {
    above
  } else {
    corner
  }
}

///|
fn filtered_rows(pixels : Bytes, stride : Int32, step : Int32) -> Bytes {
  let out = FixedArray::make(
    pixels.length() + pixels.length() / stride,
    (0 : Byte),
  )
  // Try Up first on later rows. Similar scanlines then give a low upper
  // bound for the other filters. Equal scores still prefer the lower ID.
  let modes : FixedArray[Int32] = [0, 1, 3, 4]
  let mut best = FixedArray::make(stride, (0 : Byte))
  let mut row = FixedArray::make(stride, (0 : Byte))
  for start = 0; start < pixels.length(); start = start + stride {
    let mut minimum = 2147483647
    let mut chosen = 0
    if start > 0 {
      // The Up predictor has no horizontal dependency or per-byte branches.
      chosen = 2
      minimum = 0
      for i in 0..<stride {
        let delta = (
            pixels[start + i].to_int() - pixels[start + i - stride].to_int()
          ) &
          255
        best[i] = delta.to_byte()
        minimum += delta.min(256 - delta)
      }
    }
    for mode in modes {
      if start == 0 && mode == 4 {
        continue
      }
      let cutoff = if mode < chosen { minimum + 1 } else { minimum }
      let mut score = 0
      for i in 0..<stride {
        let pos = start + i
        let a = if i >= step { pixels[pos - step].to_int() } else { 0 }
        let b = if start > 0 { pixels[pos - stride].to_int() } else { 0 }
        let predicted = match mode {
          0 => 0
          1 => a
          3 => (a + b) / 2
          _ =>
            paeth(
              a,
              b,
              if i >= step && start > 0 {
                pixels[pos - stride - step].to_int()
              } else {
                0
              },
            )
        }
        let value = (pixels[pos].to_int() - predicted) & 255
        row[i] = value.to_byte()
        score += value.min(256 - value)
        if score >= cutoff {
          break
        }
      }
      if score < cutoff {
        minimum = score
        chosen = mode
        let tmp = best
        best = row
        row = tmp
      }
    }
    let dest = start + start / stride
    out[dest] = chosen.to_byte()
    best.blit_to(out, len=stride, dst_offset=dest + 1)
  }
  out.unsafe_reinterpret_as_bytes()
}

///|
priv suberror InvalidPng {
  InvalidPng
}

///|
/// Invert the PNG predictors on the original samples so indexed colour,
/// tRNS, colour profiles and ancillary chunks survive recompression.
fn unfilter(
  raw : Bytes,
  stride : Int32,
  step : Int32,
) -> Bytes raise InvalidPng {
  let rows = raw.length() / (stride + 1)
  let out = FixedArray::make(stride * rows, b'\x00')
  for y in 0..<rows {
    let start = (stride + 1) * y
    let mode = raw[start].to_int()
    let dest = stride * y
    if mode == 0 {
      out.blit_from_bytes(dest, raw, start + 1, stride)
      continue
    }
    for x in 0..<stride {
      let i = dest + x
      let left = if x >= step { out[i - step].to_int() } else { 0 }
      let up = if y > 0 { out[i - stride].to_int() } else { 0 }
      let predict = match mode {
        1 => left
        2 => up
        3 => (left + up) >> 1
        4 =>
          paeth(
            left,
            up,
            if y > 0 && x >= step {
              out[i - step - stride].to_int()
            } else {
              0
            },
          )
        _ => raise InvalidPng
      }
      out[i] = (raw[start + x + 1].to_int() + predict).to_byte()
    }
  }
  out.unsafe_reinterpret_as_bytes()
}

///|
/// Rebuild only IDAT. Animated, interlaced and non-8-bit files stay intact.
fn optimize_png(data : Bytes, level : Int32) -> Bytes raise {
  guard data.length() >= 33 &&
    data[:8] == b"\x89PNG\r\n\x1a\n" &&
    data[8:16] == b"\x00\x00\x00\x0dIHDR" else {
    raise InvalidPng
  }
  let width = data.unsafe_read_uint32_be(16).reinterpret_as_int()
  let height = data.unsafe_read_uint32_be(20).reinterpret_as_int()
  guard width > 0 && height > 0 && data[26] == 0 && data[27] == 0 else {
    raise InvalidPng
  }
  let channels = match data[25].to_int() {
    0 | 3 => 1
    2 => 3
    4 => 2
    6 => 4
    _ => raise InvalidPng
  }
  if data[24] != 8 || data[28] != 0 {
    return data
  }
  guard width <= 8388608 / channels else { return data }
  let stride = width * channels
  guard height <= 0x10000000 / (stride + 1) else { return data }
  let compressed = @buffer.Buffer()
  let mut begin = -1
  let mut end = -1
  let mut pos = 8
  let mut done = false
  while pos < data.length() {
    guard data.length() - pos >= 12 else { raise InvalidPng }
    let len = data.unsafe_read_uint32_be(pos).reinterpret_as_int()
    guard len >= 0 && len <= data.length() - pos - 12 else { raise InvalidPng }
    let next = pos + len + 12
    guard @checksum.crc32(data[pos + 4:next - 4]) ==
      data.unsafe_read_uint32_be(next - 4) else {
      raise InvalidPng
    }
    let tag = data[pos + 4:pos + 8]
    if tag == b"acTL" {
      return data
    }
    if tag == b"IDAT" {
      if begin < 0 {
        begin = pos
      } else if end != pos {
        raise InvalidPng
      }
      compressed.write_bytesview(data[pos + 8:next - 4])
      end = next
    }
    if tag == b"IEND" {
      guard len == 0 && next == data.length() else { raise InvalidPng }
      done = true
    }
    pos = next
  }
  guard done && begin >= 0 else { raise InvalidPng }
  let expected = height * (stride + 1)
  let raw = @zlib.decompress(compressed.to_bytes(), max_output_bytes=expected)
  guard raw.length() == expected else { raise InvalidPng }
  let pixels = unfilter(raw, stride, channels)
  let z = @zlib.compress(
    filtered_rows(pixels, stride, channels),
    strategy=Standard(
      level=match level {
        1 => 1
        3 => 9
        _ => 6
      },
    ),
  )
  if z.length() + 12 >= end - begin {
    return data
  }
  let out = @buffer.Buffer()
  out.write_bytesview(data[:begin])
  out.write_int_be(z.length())
  let chunk = b"IDAT" + z
  out.write_bytesview(chunk)
  out.write_uint_be(@checksum.crc32(chunk))
  out.write_bytesview(data[end:])
  out.to_bytes()
}
