///|
/// The fallback decoder can finish a scan without an end-of-image marker.
/// For JPEGs with trailing data, skip length-delimited markers so a thumbnail
/// or a comment containing FF D9 cannot mask a truncated main image.
fn jpeg_has_end(data : Bytes) -> Bool {
  if data.has_suffix(b"\xff\xd9") {
    return true
  }
  let mut pos = 2
  while pos < data.length() - 1 {
    if data[pos] != 0xff || data[pos + 1] == 0xff {
      pos += 1
      continue
    }
    let marker = data[pos + 1].to_int()
    pos += 2
    if marker == 0xd9 {
      return true
    }
    if marker == 0 || marker == 1 || (marker >= 0xd0 && marker <= 0xd7) {
      continue
    }
    guard data.length() - pos >= 2 else { return false }
    let len = data.unsafe_read_uint16_be(pos).to_int()
    guard len >= 2 && len <= data.length() - pos else { return false }
    pos += len
  }
  false
}

///|
fn encode_jpeg(data : Bytes, quality : Int32) -> Bytes raise {
  try {
    return @jpeg.requantize(data, quality)
  } catch {
    @jpeg.UsePixelCodec => ()
  }
  guard jpeg_has_end(data) else { fail("Missing JPEG end marker") }
  let decoded = @image.decode_jpeg(data)
  @image.encode_jpeg(decoded, quality~)
}

///|
/// Reject malformed images without trapping the shared Wasm instance.
/// The host retains the input unless we send a smaller result.
#export_name("aix_mbt_image")
pub fn image(size : Int32, jpeg : Int32, level : Int32) -> Int32 {
  let data = read_input(size)
  let candidate = try {
    if jpeg == 1 {
      encode_jpeg(data, level)
    } else {
      optimize_png(data, level)
    }
  } catch {
    _ => return -1
  }
  if candidate.length() < size {
    send(candidate, candidate.length())
  }
  0
}
