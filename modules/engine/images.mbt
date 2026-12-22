///|
priv struct Image {
  expected : String
  detected : String?
}

///|
/// Only image paths are candidates. In particular, a binary payload with a
/// PNG prefix in a .bin file must not change during optimization.
fn image_info(f : File) -> Image? {
  let expected = match f.kind {
    4 => "PNG"
    5 => "JPEG"
    0 => {
      guard f.path.rev_find(".") is Some(dot) else { return None }
      match slice(f.path, dot + 1, f.path.length()).to_lower() {
        "gif" => "GIF"
        "webp" => "WebP"
        "bmp" => "BMP"
        "avif" => "AVIF"
        "tif" | "tiff" => "TIFF"
        "ico" => "ICO"
        "svg" => "SVG"
        _ => return None
      }
    }
    _ => return None
  }
  let detected = match binary_image_signature(f.data) {
    Some(format) => Some(format)
    // A .svg file with no binary signature needs neither a mismatch
    // warning nor an optimizer. Avoid decoding every SVG in an icon set.
    None if expected == "SVG" => return None
    None if f.data.length() > 0 && svg_header(f.data) => Some("SVG")
    None => None
  }
  Some({ expected, detected, })
}

///|
/// Check just the header. Decoding belongs to the enabled optimizer.
fn binary_image_signature(data : Bytes) -> String? {
  if data.has_prefix(b"\x89PNG\r\n\x1a\n") {
    Some("PNG")
  } else if data.has_prefix(b"\xff\xd8\xff") {
    Some("JPEG")
  } else if data.has_prefix(b"GIF87a") || data.has_prefix(b"GIF89a") {
    Some("GIF")
  } else if data.length() >= 12 && data[:4] == b"RIFF" && data[8:12] == b"WEBP" {
    Some("WebP")
  } else if data.length() >= 12 &&
    (data[4:12] == b"ftypavif" || data[4:12] == b"ftypavis") {
    Some("AVIF")
  } else if data.has_prefix(b"BM") {
    Some("BMP")
  } else if data.has_prefix(b"II\x2a\x00") || data.has_prefix(b"MM\x00\x2a") {
    Some("TIFF")
  } else if data.has_prefix(b"\x00\x00\x01\x00") {
    Some("ICO")
  } else {
    None
  }
}

///|
extern "js" fn svg_header(data : Bytes) -> Bool =
  #| data => {
  #|   const header = new TextDecoder().decode(data.subarray(0, 1024)).replace(/<!--[\s\S]*?-->/g, '');
  #|   return /^\s*(?:<\?xml[^>]*>\s*)?(?:<!DOCTYPE\s+svg[^>]*>\s*)?<svg(?=[\s/>])/.test(header);
  #| }

///|
fn Image::warning(self : Image, path : String) -> String? {
  guard self.detected is Some(actual) && actual != self.expected else {
    return None
  }
  Some(
    "Image format mismatch in \{path} (expected \{self.expected}, detected \{actual})",
  )
}

///|
fn Image::optimize(self : Image, host : Js, f : File, opts : Js) -> Bytes? {
  // An unknown signature is only an error when the extension would have
  // selected an enabled decoder. Never retry a failed decoder as another format.
  let format = self.detected.unwrap_or(self.expected)
  guard (format == "PNG" && opts.get("png").yes()) ||
    (format == "JPEG" && opts.get("jpeg").yes()) else {
    return None
  }
  if self.detected is None {
    fail(
      "Failed to optimize \{f.path}: Invalid \{format} image (unknown signature)",
    )
  }
  let level = opts.get("level").int()
  let result = if format == "PNG" {
    host.call("png", [js(f.data), js(level), js(f.path)])
  } else {
    let quality = match level {
      1 => 90
      3 => 75
      _ => 82
    }
    host.call("jpeg", [js(f.data), js(quality), js(f.path)])
  }
  Some(bytes(result))
}
