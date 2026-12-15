///|
let compressor : @flate.Compressor = @flate.Compressor()

///|
priv struct Deflated {
  input : Bytes
  payload : Bytes
  crc : UInt32
}

///|
// A package may contain many copies of the same assets under distinct
// names. The sample selects a slot only. Always compare the complete input
// before sharing either the compressed stream or the CRC.
fn deflate_entry(
  cache : FixedArray[Deflated?],
  input : Bytes,
) -> (Int32, UInt32) {
  let n = input.length()
  let index = if n >= 256 && n <= 16384 && cache.length() > 0 {
    let hash = input.unsafe_read_uint32_le(0) ^
      input.unsafe_read_uint32_le(n / 2) ^
      input.unsafe_read_uint32_le(n - 4) ^
      n.reinterpret_as_uint()
    ((hash * 0x9e3779b1U) >> 26).reinterpret_as_int()
  } else {
    -1
  }
  if index >= 0 &&
    cache[index] is Some(hit) &&
    hit.input.length() == n &&
    input.range_equal(start=0, hit.input, other_start=0, len=n) {
    send(hit.payload, hit.payload.length())
    return (hit.payload.length(), hit.crc)
  }
  let payload = compressor.compress(input)
  let crc = @checksum.crc32(input)
  if index >= 0 {
    cache[index] = Some({ input, payload, crc, })
  }
  send(payload, payload.length())
  (payload.length(), crc)
}

///|
fn put16(buffer : Int32, offset : Int32, n : UInt32) -> Unit {
  write_word(buffer, offset, n, 2)
}

///|
fn put32(buffer : Int32, offset : Int32, n : UInt32) -> Unit {
  write_word(buffer, offset, n, 4)
}

///|
fn put64(self : Int32, offset : Int32, n : UInt64) -> Unit {
  put32(self, offset, n.to_uint())
  put32(self, offset + 4, (n >> 32).to_uint())
}

///|
/// Version and DOS epoch match zip 0.6.
fn entry_headers(
  file_header : Int32,
  central : Int32,
  name_len : UInt32,
  utf8 : Int32,
  compression : UInt32,
  crc : UInt32,
  compressed : UInt32,
  size : UInt32,
  offset : UInt64,
) -> Int32 {
  let wide = offset > 0xffffffffUL
  put32(file_header, 0, 0x04034b50)
  put32(central, 0, 0x02014b50)
  put16(central, 4, 0x032e) // Unix, version 4.6
  for i in 0..<2 {
    let buf = if i == 0 { file_header } else { central }
    let pos = if i == 0 { 4 } else { 6 }
    put16(buf, pos, if wide { 45 } else { 20 })
    put16(buf, pos + 2, if utf8 != 0 { 0x0800 } else { 0 })
    put16(buf, pos + 4, compression)
    put16(buf, pos + 6, 0)
    put16(buf, pos + 8, 33) // 1980-01-01
    put32(buf, pos + 10, crc)
    put32(buf, pos + 14, compressed)
    put32(buf, pos + 18, size)
    put16(buf, pos + 22, name_len)
    put16(buf, pos + 24, if i == 1 && wide { 12 } else { 0 })
  }
  put16(central, 32, 0)
  put16(central, 34, 0)
  put16(central, 36, 0)
  put32(central, 38, 0x81a40000) // regular file, 0644
  if wide {
    put32(central, 42, 0xffffffff)
    // ZIP64 offset extra field, to be inserted after the name.
    put16(central, 46, 1)
    put16(central, 48, 8)
    put64(central, 50, offset)
    58
  } else {
    put32(central, 42, offset.to_uint())
    46
  }
}

///|
/// Encode the end of central directory, prepending ZIP64 records when
/// either the file count or the offset/size exceeds the classic fields.
fn archive_end(
  out : Int32,
  count : UInt64,
  size : UInt64,
  start : UInt64,
) -> Int32 {
  let wide = count > 65535UL || size > 0xffffffffUL || start > 0xffffffffUL
  if wide {
    put32(out, 0, 0x06064b50)
    put64(out, 4, 44)
    put16(out, 12, 46)
    put16(out, 14, 46)
    put64(out, 16, 0)
    put64(out, 24, count)
    put64(out, 32, count)
    put64(out, 40, size)
    put64(out, 48, start)
    put32(out, 56, 0x07064b50)
    put32(out, 60, 0)
    put64(out, 64, start + size)
    put32(out, 72, 1)
  }
  let base = if wide { 76 } else { 0 }
  let entries = if count > 65535UL { 65535U } else { count.to_uint() }
  put32(out, base, 0x06054b50)
  put32(out, base + 4, 0)
  put16(out, base + 8, entries)
  put16(out, base + 10, entries)
  put32(
    out,
    base + 12,
    if size > 0xffffffffUL {
      0xffffffff
    } else {
      size.to_uint()
    },
  )
  put32(
    out,
    base + 16,
    if start > 0xffffffffUL {
      0xffffffff
    } else {
      start.to_uint()
    },
  )
  put16(out, base + 20, 0)
  base + 22
}

///|
/// The Web SDK and Node CLI share this writer. The JS backend supplies
/// input and output buffers. Compression, checksums, record offsets and
/// ZIP64 layout are entirely determined here.
#export_name("aix_mbt_archive")
pub fn archive(count : Int32) -> Int32 {
  let record = 0
  let directory = 1
  let name = 2
  let payload = 3
  let central_bytes = 4
  // Local to one call. Retain at most 64 × 16 KiB of source data.
  let cache = FixedArray::make(if count >= 8 { 64 } else { 0 }, None)
  for _ in 0..<count {
    let name_len = next_file()
    if name_len < 0 || name_len > 65535 {
      return 1
    }
    let ext = kind(name_len)
    let compression = if ext == 4 || ext == 5 { 0 } else { 8 }
    // The host exposes lengths as unsigned 64-bit values, including on Wasm.
    let size = field(0)
    if size > 0x7fffffffUL {
      return 3
    }
    let data = read_input(size.to_int())
    let (compressed, crc) = if compression == 0 {
      (data.length(), @checksum.crc32(data))
    } else {
      deflate_entry(cache, data)
    }
    let n = entry_headers(
      record,
      directory,
      name_len.reinterpret_as_uint(),
      field(1).to_int(),
      compression.reinterpret_as_uint(),
      crc,
      compressed.reinterpret_as_uint(),
      size.to_uint(),
      field(2),
    )
    append(record, record, 0, 30)
    append(record, name, 0, name_len)
    append(record, payload, 0, 0)
    append(directory, directory, 0, 46)
    append(directory, name, 0, name_len)
    if n > 46 {
      append(directory, directory, 46, n - 46)
    }
  }
  let n = archive_end(record, count.to_uint64(), field(3), field(2))
  append(record, central_bytes, 0, 0)
  append(record, record, 0, n)
  0
}
