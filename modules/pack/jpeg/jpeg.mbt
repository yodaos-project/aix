// Single-scan baseline JPEG can be optimized without an IDCT, RGB
// conversion and second DCT. Requantize the zigzag coefficients in place
// in the scan order, retaining component sampling and Huffman definitions.
// Other layouts and unsupported tables use the general mizchi/image codec.

///|
pub suberror UsePixelCodec {
  UsePixelCodec
}

///|
// ITU-T T.81 Annex K luminance and chrominance tables in zigzag order.
let base_quant : FixedArray[FixedArray[Int32]] = [
  [
    16, 11, 12, 14, 12, 10, 16, 14, 13, 14, 18, 17, 16, 19, 24, 40, 26, 24, 22, 22,
    24, 49, 35, 37, 29, 40, 58, 51, 61, 60, 57, 51, 56, 55, 64, 72, 92, 78, 64, 68,
    87, 69, 55, 56, 80, 109, 81, 87, 95, 98, 103, 104, 103, 62, 77, 113, 121, 112,
    100, 120, 92, 101, 103, 99,
  ],
  [
    17, 18, 18, 24, 21, 24, 47, 26, 26, 47, 99, 66, 56, 66, 99, 99, 99, 99, 99, 99,
    99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
    99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
    99, 99, 99, 99,
  ],
]

///|
priv struct Codebook {
  definition : Bytes
  decode : FixedArray[Int32]
  extended : FixedArray[Int32]
  encode : FixedArray[Int32]
}

///|
// Retain four codebooks and their short definitions, never the image bytes.
// Most codes and amplitudes fit a 12-bit prefix. Longer codes use
// a compact second table with the remaining four bits.
let books : FixedArray[Codebook?] = FixedArray::make(4, None)

///|
fn codebook(
  slot : Int32,
  definition : BytesView,
) -> Codebook raise UsePixelCodec {
  if books[slot] is Some(book) && definition.equal_to_bytes(book.definition) {
    return book
  }
  let decode = FixedArray::make(4096, 0)
  // Canonical codes of lengths 13..16 occupy consecutive prefixes.
  // At most 256 codes of at most eight entries, plus a partial prefix.
  let extended = FixedArray::make(2064, 0)
  let mut offset = 0
  let encode = FixedArray::make(256, 0)
  let mut code = 0
  let mut index = 16
  for width in 1..<=16 {
    code = code << 1
    let count = definition[width - 1].to_int()
    guard code + count < 1 << width else { raise UsePixelCodec }
    for _ in 0..<count {
      let symbol = definition[index].to_int()
      index += 1
      guard encode[symbol] == 0 &&
        (if slot < 2 {
          symbol <= 11
        } else {
          symbol == 0 ||
          symbol == 240 ||
          ((symbol & 15) >= 1 && (symbol & 15) <= 10)
        }) else {
        raise UsePixelCodec
      }
      encode[symbol] = (code << 5) | width
      // Pack the run, consumed bit count and signed amplitude together.
      // Bit 9 marks the uncommon symbols that need a second lookahead.
      let size = symbol & 15
      let length = width + size
      let entry = (symbol >> 4 << 5) | length
      if width > 12 {
        let start = code << (16 - width)
        let index = start >> 4
        if decode[index] == 0 {
          decode[index] = (offset + 16) << 5 // zero length marks a secondary table
          offset += 16
        }
        let base = (decode[index] >> 5) - 16
        let symbol = if size == 0 { entry } else { entry | 512 | (width << 10) }
        for j in 0..<(1 << (16 - width)) {
          extended[base + (start & 15) + j] = symbol
        }
      } else {
        for j in (code << (12 - width))..<((code + 1) << (12 - width)) {
          decode[j] = if size == 0 {
            entry
          } else if length > 12 {
            entry | 512 | (width << 10)
          } else {
            let mag = (j >> (12 - length)) & ((1 << size) - 1)
            let v = if mag < 1 << (size - 1) {
              mag + 1 - (1 << size)
            } else {
              mag
            }
            entry | (v << 10)
          }
        }
      }
      code += 1
    }
  }
  let book = { definition: definition.to_owned(), decode, extended, encode, }
  books[slot] = Some(book)
  book
}

///|
priv struct Scan {
  input : Bytes
  end_bit : Int32
  mut bit : Int32
  output : FixedArray[Byte]
  mut pos : Int32
  mut pending : Int32
  mut bits : Int32
}

///|
// Remove byte stuffing and pad the final lookahead. The decoder checks
// every code and amplitude against end_bit, excluding the padding.
fn read_scan(data : Bytes, start : Int32) -> Scan raise UsePixelCodec {
  let end = data.length() - 2
  guard end > start && data[end:] == b"\xff\xd9" else { raise UsePixelCodec }
  let raw = FixedArray::make(end - start + 4, (0 : Byte))
  let mut n = 0
  let mut i = start
  while i < end {
    raw[n] = data[i]
    n += 1
    if data[i] == 255 {
      i += 1
      guard data[i] == 0 else { raise UsePixelCodec }
    }
    i += 1
  }
  let output = FixedArray::make(data.length(), (0 : Byte))
  output.blit_from_bytes(0, data, 0, start)
  {
    input: Bytes::from_array(raw[:n + 4]),
    end_bit: n * 8,
    bit: 0,
    output,
    pos: start,
    pending: 0,
    bits: 0,
  }
}

///|
#inline
fn Scan::take(self : Scan, table : Codebook) -> Int32 raise UsePixelCodec {
  let pos = self.bit
  let prefix = self.input.unsafe_read_uint32_be(pos >> 3) << (pos & 7) >> 16
  let index = prefix.reinterpret_as_int()
  let head = table.decode[index >> 4]
  let entry = if (head & 31) == 0 && head != 0 {
    table.extended[(head >> 5) - 16 + (index & 15)]
  } else {
    head
  }
  let length = entry & 31
  guard length != 0 && pos + length <= self.end_bit else { raise UsePixelCodec }
  self.bit = pos + length
  if (entry & 512) == 0 {
    return entry
  }
  let width = entry >> 10
  let size = length - width
  let next = pos + width
  let bits = self.input.unsafe_read_uint32_be(next >> 3) << (next & 7)
  let x = (bits >> (32 - size)).reinterpret_as_int()
  let v = if x < 1 << (size - 1) { x + 1 - (1 << size) } else { x }
  (entry & 511) | (v << 10)
}

///|
fn Scan::put(
  self : Scan,
  value : Int32,
  count : Int32,
) -> Unit raise UsePixelCodec {
  // At most 24 new bits and seven pending bits.
  self.bits = (self.bits << count) | value
  self.pending += count
  while self.pending >= 8 {
    self.pending -= 8
    let b = (self.bits >> self.pending).to_byte()
    guard self.pos < self.output.length() - 2 else { raise UsePixelCodec }
    self.output[self.pos] = b
    self.pos += 1
    if b == 255 {
      self.output[self.pos] = 0
      self.pos += 1
    }
  }
}

///|
#inline
fn Scan::emit(
  self : Scan,
  table : Codebook,
  run : Int32,
  v : Int32,
) -> Unit raise UsePixelCodec {
  let size = 32 - v.abs().clz()
  guard size <= 11 else { raise UsePixelCodec }
  let code = table.encode[(run << 4) | size]
  guard code != 0 else { raise UsePixelCodec }
  let payload = if v < 0 { v + (1 << size) - 1 } else { v }
  let width = code & 31
  if width + size <= 24 {
    self.put((code >> 5 << size) | payload, width + size)
  } else {
    self.put(code >> 5, width)
    self.put(payload, size)
  }
}

///|
priv struct Component {
  dc : Codebook
  ac : Codebook
  old_q : BytesView
  new_q : FixedArray[Int32]
  mut last_in : Int32
  mut last_out : Int32
}

///|
#inline
fn Component::scale(self : Component, k : Int32, v : Int32) -> Int32 {
  let step = self.new_q[k]
  let abs = (v.abs() * self.old_q[k].to_int() + (step >> 1)) / step
  if v < 0 {
    -abs
  } else {
    abs
  }
}

///|
fn Scan::block(self : Scan, c : Component) -> Unit raise UsePixelCodec {
  let delta = self.take(c.dc) >> 10
  c.last_in += delta
  guard c.last_in.abs() <= 2047 else { raise UsePixelCodec }
  let dc = c.scale(0, c.last_in)
  self.emit(c.dc, 0, dc - c.last_out)
  c.last_out = dc
  let mut k = 1
  let mut written = 1
  while k < 64 {
    let symbol = self.take(c.ac)
    let zeros = (symbol >> 5) & 15
    let value = symbol >> 10
    if value == 0 {
      if zeros == 0 {
        break
      }
      k += 16
      guard k <= 64 else { raise UsePixelCodec }
      continue
    }
    k += zeros
    guard k < 64 else { raise UsePixelCodec }
    let v = c.scale(k, value)
    if v != 0 {
      while k - written >= 16 {
        self.emit(c.ac, 15, 0)
        written += 16
      }
      self.emit(c.ac, k - written, v)
      written = k + 1
    }
    k += 1
  }
  if written < 64 {
    self.emit(c.ac, 0, 0)
  }
}

///|
pub fn requantize(data : Bytes, quality : Int32) -> Bytes raise UsePixelCodec {
  guard data.length() >= 16 &&
    data.length() <= 0x4000000 &&
    data[:2] == b"\xff\xd8" &&
    quality >= 50 &&
    quality <= 100 else {
    raise UsePixelCodec
  }
  let qpos = [-1, -1]
  let mut mask = 0
  let mut cols = 0
  let mut rows = 0
  let mut y_blocks = 0
  let mut pos = 2
  while true {
    guard pos <= data.length() - 4 && data[pos] == 255 else {
      raise UsePixelCodec
    }
    let marker = data[pos + 1].to_int()
    let length = data.unsafe_read_uint16_be(pos + 2).to_int()
    let end = pos + 2 + length
    guard length >= 2 && end <= data.length() else { raise UsePixelCodec }
    pos += 4
    match marker {
      0xdb => // 8-bit DQT, one or more tables per segment
        while pos < end {
          let id = data[pos].to_int()
          guard id <= 1 && qpos[id] < 0 && end - pos >= 65 else {
            raise UsePixelCodec
          }
          qpos[id] = pos + 1
          pos += 65
        }
      0xc4 => // DC and AC tables, with separate luminance and chrominance
        while pos < end {
          guard end - pos >= 17 else { raise UsePixelCodec }
          let slot = match data[pos].to_int() {
            0 => 0
            1 => 1
            16 => 2
            17 => 3
            _ => raise UsePixelCodec
          }
          guard (mask & (1 << slot)) == 0 else { raise UsePixelCodec }
          mask = mask | (1 << slot)
          pos += 1
          let mut count = 0
          for i in 0..<16 {
            count += data[pos + i].to_int()
          }
          guard count > 0 && count <= 256 && end - pos >= 16 + count else {
            raise UsePixelCodec
          }
          ignore(codebook(slot, data[pos:pos + 16 + count]))
          pos += 16 + count
        }
      0xc0 => { // interleaved YCbCr, 4:4:4, 4:2:2 or 4:2:0
        guard y_blocks == 0 &&
          length == 17 &&
          data[pos] == 8 &&
          data[pos + 5:pos + 7] == b"\x03\x01" &&
          data[pos + 8:end] == b"\x00\x02\x11\x01\x03\x11\x01" else {
          raise UsePixelCodec
        }
        let h = data.unsafe_read_uint16_be(pos + 1).to_int()
        let w = data.unsafe_read_uint16_be(pos + 3).to_int()
        let hv = data[pos + 7].to_int()
        guard w > 0 && h > 0 && (hv == 17 || hv == 33 || hv == 34) else {
          raise UsePixelCodec
        }
        let x = hv >> 4
        let y = hv & 15
        y_blocks = x * y
        cols = (w + 8 * x - 1) / (8 * x)
        rows = (h + 8 * y - 1) / (8 * y)
      }
      0xda => {
        guard mask == 15 &&
          y_blocks > 0 &&
          qpos[0] >= 0 &&
          qpos[1] >= 0 &&
          data[pos:end] == b"\x03\x01\x00\x02\x11\x03\x11\x00\x3f\x00" else {
          raise UsePixelCodec
        }
        pos = end
        break
      }
      _ => {
        guard (marker >= 0xe0 && marker <= 0xef) || marker == 0xfe else {
          raise UsePixelCodec
        }
      }
    }
    pos = end
  }
  let scan = read_scan(data, pos)
  let channels : Array[Component] = []
  for i in 0..<3 {
    let id = i.min(1)
    let start = qpos[id]
    let new_q = FixedArray::make(64, 0)
    for k in 0..<64 {
      let target = ((base_quant[id][k] * (200 - 2 * quality) + 50) / 100).max(1)
      let old = data[start + k].to_int()
      guard old > 0 else { raise UsePixelCodec }
      // Avoid amplifying noise in a source that was already more heavily quantized.
      new_q[k] = target.max(old)
      scan.output[start + k] = new_q[k].to_byte()
    }
    guard books[id] is Some(dc) && books[id + 2] is Some(ac) else {
      raise UsePixelCodec
    }
    channels.push({
      dc,
      ac,
      old_q: data[start:start + 64],
      new_q,
      last_in: 0,
      last_out: 0,
    })
  }
  for _ in 0..<(cols * rows) {
    for _ in 0..<y_blocks {
      scan.block(channels[0])
    }
    scan.block(channels[1])
    scan.block(channels[2])
  }
  // Some encoders emit a stuffed all-ones byte on an already aligned
  // scan. Accept only fill bits immediately before the verified EOI.
  let remaining = scan.end_bit - scan.bit
  if remaining > 0 {
    guard remaining <= 8 else { raise UsePixelCodec }
    let mask = (1 << remaining) - 1
    guard (scan.input[(scan.end_bit >> 3) - 1].to_int() & mask) == mask else {
      raise UsePixelCodec
    }
  }
  if scan.pending > 0 {
    let pad = 8 - scan.pending
    scan.put((1 << pad) - 1, pad)
  }
  guard scan.pos <= scan.output.length() - 2 else { raise UsePixelCodec }
  scan.output[scan.pos] = 255
  scan.output[scan.pos + 1] = 217
  Bytes::from_array(scan.output[:scan.pos + 2])
}
