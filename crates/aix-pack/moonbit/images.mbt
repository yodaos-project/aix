///|
fn encode_jpeg(data : Bytes, quality : Int32) -> Bytes raise {
  try {
    return @jpeg.requantize(data, quality)
  } catch {
    @jpeg.UsePixelCodec => ()
  }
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
