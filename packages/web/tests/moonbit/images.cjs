const assert = require('node:assert/strict');
const { crc32, deflateSync } = require('node:zlib');
const png = require('fast-png');
const jpeg = require('jpeg-js');

function chunk(tag, data = Buffer.alloc(0)) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length);
  out.write(tag, 4);
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4);
  return out;
}

function header(width = 1, height = 1, depth = 8, color = 0) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([depth, color], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr)]);
}

module.exports = (api) => {
  function optimize(...parts) {
    const result = api.pack_aix(
      [
        { path: 'app.json', data: Buffer.from('{"pages":[]}') },
        { path: 'pixel.png', data: Buffer.concat(parts) },
      ],
      'pixel',
      '*',
      { level: 3 },
    );
    const reader = new api.AixReaderWasm(result.data);
    try {
      return Buffer.from(reader.read_file('pixel.png'));
    } finally {
      reader.free();
      result.free();
    }
  }
  const idat = chunk('IDAT', deflateSync(Buffer.from([0, 42])));
  const end = chunk('IEND');
  for (const parts of [
    [header(0)],
    [header(1, 1, 8, 1)],
    [header(), end],
    [header(), idat],
    [header(), idat, chunk('tEXt', Buffer.from('k\0v')), idat, end],
    [header(), chunk('IDAT', deflateSync(Buffer.from([5, 42]))), end],
  ])
    assert.throws(() => optimize(...parts), /Invalid PNG/);
  for (const parts of [
    [header(1, 1, 16)],
    [header(8388609)],
    [header(1, 0x10000000)],
    [header(), chunk('acTL', Buffer.from('0000000100000000', 'hex')), idat, end],
    [header(), idat, end],
  ])
    assert.deepEqual(optimize(...parts), Buffer.concat(parts));

  // First row uses Average. Second uses Paeth, with corner as closest predictor.
  const rows = Buffer.from([3, 10, 15, 4, 250, 2]);
  const encoded = deflateSync(rows);
  const image = optimize(
    header(2, 2),
    chunk('IDAT', encoded.subarray(0, 4)),
    chunk('IDAT', encoded.subarray(4)),
    end,
  );
  assert.deepEqual([...png.decode(image).data], [10, 20, 4, 12]);

  // A zero restart interval is legal but requires the general JPEG codec.
  const data = Uint8Array.from({ length: 32 * 32 * 4 }, (_, i) => (i % 4 === 3 ? 255 : i * 37));
  const source = jpeg.encode({ width: 32, height: 32, data }, 100).data;
  const photo = Buffer.concat([
    source.subarray(0, 2),
    Buffer.from('ffdd00040000', 'hex'),
    source.subarray(2),
    Buffer.of(0), // JPEGs can have trailing data after EOI.
  ]);
  // A comment containing FF D9 cannot replace the last two bytes of the scan.
  const truncated = Buffer.concat([
    source.subarray(0, 2),
    Buffer.from('fffe0004ffd9', 'hex'),
    source.subarray(2, -2),
  ]);
  assert.throws(() => optimize(truncated), /pixel\.png: Invalid JPEG image/);
  const result = api.pack_aix(
    [
      { path: 'app.json', data: Buffer.from('{"pages":[]}') },
      { path: 'photo.jpg', data: photo },
    ],
    'photo',
    '*',
    { level: 3 },
  );
  const reader = new api.AixReaderWasm(result.data);
  try {
    const output = reader.read_file('photo.jpg');
    assert(output.length < photo.length);
    const decoded = jpeg.decode(output);
    assert.deepEqual([decoded.width, decoded.height], [32, 32]);
  } finally {
    reader.free();
    result.free();
  }
};
