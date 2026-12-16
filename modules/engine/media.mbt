///|
/// The parser supplies ISO sample tables. Fragment boundaries and bytes are
/// chosen here so that audio and video share one random-access timeline.
priv struct Sample {
  offset : Int32
  size : Int32
  dts : Int32
  cts : Int32
  duration : Int32
  is_sync : Bool
}

///|
priv struct Track {
  id : Int32
  scale : Int32
  samples : FixedArray[Sample]
  mut cursor : Int32
}

///|
priv struct Run {
  track : Track
  first : Int32
  end : Int32
}

///|
fn header(out : @buffer.Buffer, size : Int32, name : Bytes) -> Unit {
  out.write_int_be(size)
  out.write_bytesview(name)
}

///|
fn fragment(data : Bytes, seq : Int32, runs : Array[Run]) -> Bytes {
  let mut count = 0
  let mut payload = 0
  for run in runs {
    count += run.end - run.first
    for i in run.first..<run.end {
      let s = run.track.samples[i]
      if s.size > 33554432 - payload {
        fail("MP4 fragment exceeds its object budget")
      }
      payload += s.size
    }
  }
  let size = 24 + runs.length() * 64 + count * 16
  if count > 8192 || payload + size + 8 > 33554432 {
    fail("MP4 fragment exceeds the remux budget")
  }
  let out = @buffer.Buffer(capacity=size + 8 + payload)
  header(out, size, b"moof")
  header(out, 16, b"mfhd")
  out.write_int_be(0)
  out.write_int_be(seq)
  let mut offset = size + 8
  for run in runs {
    let track = run.track
    let n = run.end - run.first
    header(out, 64 + 16 * n, b"traf")
    header(out, 16, b"tfhd")
    out.write_int_be(0x00020000)
    out.write_int_be(track.id)
    header(out, 20, b"tfdt")
    out.write_int_be(0x01000000)
    out.write_int64_be(track.samples[run.first].dts.to_int64())
    header(out, 20 + 16 * n, b"trun")
    out.write_int_be(0x01000f01)
    out.write_int_be(n)
    out.write_int_be(offset)
    for i in run.first..<run.end {
      let s = track.samples[i]
      out.write_int_be(s.duration)
      out.write_int_be(s.size)
      out.write_int_be(if s.is_sync { 0x02000000 } else { 0x01010000 })
      out.write_int_be(s.cts - s.dts)
      offset += s.size
    }
  }
  header(out, 8 + payload, b"mdat")
  for run in runs {
    for i in run.first..<run.end {
      let s = run.track.samples[i]
      out.write_bytesview(data[s.offset:s.offset + s.size])
    }
  }
  out.to_bytes()
}

///|
fn timeline(host : Js, parsed : Js, data : Bytes, kind : String) -> Js {
  if parsed.get("error").yes() {
    fail(parsed.get("error").str())
  }
  let init = bytes(parsed.get("init"))
  if init.length() > 1048576 {
    fail("MP4 initialization exceeds its size budget")
  }
  let media : Array[(Int32, Int32)] = []
  let boxes = parsed.get("boxes")
  if boxes.get("0").get("type").str() != "ftyp" {
    fail("MP4 must begin with ftyp")
  }
  for box in boxes.items() {
    let start = box.get("start").int()
    let size = box.get("size").int()
    if start < 0 || size < 8 || size > data.length() - start {
      fail("Invalid MP4 box")
    }
    if box.get("type").str() == "mdat" {
      media.push((start + box.get("header").int(), start + size))
    }
  }
  let tracks : Array[Track] = []
  let layout = empty()
  let mut anchor = 0
  let mut video = false
  let mut audio = false
  for track in parsed.get("tracks").items() {
    let id = track.get("id").int()
    let scale = track.get("timescale").int()
    let codec = track.get("codec").str()
    let t = track.get("type").str()
    if id <= 0 ||
      scale <= 0 ||
      scale > 100000000 ||
      layout.get(id.to_string()).defined() {
      fail("Invalid MP4 track")
    }
    if t == "video" && codec.has_prefix("avc1.") && !video {
      anchor = tracks.length()
      video = true
    } else if t == "audio" && codec == "mp4a.40.2" && !audio {
      audio = true
    } else {
      fail("Expected H.264 and/or AAC-LC in fMP4")
    }
    let samples = track
      .get("samples")
      .items()
      .map(fn(s) {
        Sample::{
          offset: s.get("offset").int(),
          size: s.get("size").int(),
          dts: s.get("dts").int(),
          cts: s.get("cts").int(),
          duration: s.get("duration").int(),
          is_sync: s.get("is_sync").is_true(),
        }
      })
    if samples.length() == 0 ||
      samples.length() > 1000000 ||
      !samples[0].is_sync {
      fail("Invalid MP4 sample table")
    }
    let mut expected = 0
    for s in samples {
      if s.dts != expected ||
        s.duration <= 0 ||
        s.duration > 2147483647 - expected ||
        s.size <= 0 ||
        !media.any(fn(span) {
          s.offset >= span.0 && s.size <= span.1 - s.offset
        }) {
        fail("Invalid MP4 sample bounds or timeline")
      }
      expected += s.duration
    }
    layout.put(
      id.to_string(),
      object([("kind", js(t)), ("timescale", js(scale))]),
    )
    tracks.push({ id, scale, samples, cursor: 0, })
  }
  if tracks.is_empty() || (kind == "video") != video {
    fail("fMP4 tracks do not match the declared asset kind")
  }
  let lead = tracks[anchor]
  let objects = empty()
  let fragments = []
  let mut start = 0
  for i in 1..<(lead.samples.length() + 1) {
    let last = i == lead.samples.length()
    if !last &&
      (
        !lead.samples[i].is_sync ||
        lead.samples[i].dts - lead.samples[start].dts < 2 * lead.scale
      ) {
      continue
    }
    let runs = []
    let ranges = empty()
    for t in tracks {
      let first = t.cursor
      let mut low = 2147483647
      let mut high = -2147483647
      while t.cursor < t.samples.length() {
        let s = t.samples[t.cursor]
        if !last &&
          s.dts.to_int64() * lead.scale.to_int64() >=
          lead.samples[i].dts.to_int64() * t.scale.to_int64() {
          break
        }
        low = low.min(s.cts)
        high = high.max(s.cts + s.duration)
        t.cursor += 1
      }
      if t.cursor == first {
        fail("MP4 tracks do not overlap each fragment")
      }
      let begin = t.samples[first].dts
      let tail = t.samples[t.cursor - 1]
      let end = tail.dts + tail.duration
      if end - begin > 10 * t.scale ||
        high - low > 12 * t.scale ||
        (low - begin).abs() > 10 * t.scale {
        fail("Expected contiguous fMP4 fragments at most 10 seconds long")
      }
      ranges.put(
        t.id.to_string(),
        object([
          ("start", js(begin)),
          ("end", js(end)),
          ("presentation_start", js(low)),
          ("presentation_end", js(high)),
        ]),
      )
      runs.push({ track: t, first, end: t.cursor, })
    }
    if fragments.length() >= 4095 {
      fail("MP4 exceeds the fragment count budget")
    }
    let chunk = fragment(data, fragments.length() + 1, runs)
    let id = hash(host, chunk)
    objects.put(id, chunk_object(id, chunk))
    fragments.push(object([("object", js(id)), ("ranges", ranges)]))
    start = i
  }
  let result = object([
    ("init", js("init.mp4")),
    ("tracks", layout),
    ("fragments", array_js(fragments)),
  ])
  object([("init", js(init)), ("layout", result), ("objects", objects)])
}

///|
fn chunk_object(id : String, chunk : Bytes) -> Js {
  object([
    ("id", js(id)),
    ("sha256", js(id)),
    ("size", js(chunk.length())),
    ("bytes", js(chunk)),
  ])
}
