const assert = require('node:assert/strict');
const file = (path, contents) => ({ path, data: Buffer.from(contents) });

module.exports = (api) => {
  const collect = api.collect_aix_source;
  const app = file('app.json', '{"pages":[], "engine":"^1.0.0"}');
  const pack = (...files) => api.pack_aix([app, ...files], 'build');
  const read = (result, fn) => {
    const reader = new api.AixReaderWasm(result.data);
    try {
      return fn(reader);
    } finally {
      reader.free();
      result.free();
    }
  };
  assert.throws(() => collect([{ path: 'x', data: [256] }]), /Uint8Array/);
  assert.throws(() => collect([file('bad.js', [239, 187, 191, 255])]), /Failed to decode/);
  assert.throws(() => pack(file('a\\b', '')), /invalid package path/);
  assert.throws(() => api.pack_aix([app], ' '), /build_id/);
  assert.throws(() => api.pack_aix([], 'build'), /app.json is required/);
  assert.throws(() => api.pack_aix([app], 'build', '??'), /invalid engine/);
  assert.throws(() => api.pack_aix([app], 'build', '*', null, ' '), /agent_id/);
  assert.equal(
    read(pack(), (reader) => reader.get_engine()),
    '^1.0.0',
  );

  const files = collect([
    file('.aixignore', '*.bin'),
    file('dir/.aixignore', '!keep.bin'),
    file('dir/drop.bin', [2]),
    file('/dir/keep.bin', [255]),
    file('text.js', [0xd6, 0xd0]), // GB18030
  ]);
  assert.deepEqual(files, [
    { path: 'dir/keep.bin', data: [255] },
    { path: 'text.js', data: [...Buffer.from('中')] },
  ]);
  assert.deepEqual(collect([file('text.js', [0xff, 0x61])])[0].data, [...Buffer.from('ÿa')]);

  for (const [json, messages] of [
    ['null', []],
    ['{}', [/missing/]],
    ['{"pages":42}', [/found number/]],
    ['{"pages":[true," "]}', [/found boolean/, /empty path/]],
  ]) {
    const result = api.pack_aix([file('app.json', json)], 'build');
    assert.equal(result.warnings.length, messages.length);
    messages.forEach((pattern, i) => assert.match(result.warnings[i], pattern));
    result.free();
  }

  const script = (name, text) =>
    read(pack(file(name, text)), (reader) => Buffer.from(reader.read_file(name)).toString());
  assert.equal(
    script('bin.js', '#!/usr/bin/env node\n// test\nconsole.log(1);'),
    '#!/usr/bin/env node\nconsole.log(1);',
  );
  for (const key of ['first', 'other']) {
    assert.equal(
      script('rename.js', 'export const ' + key + ' = 1;'),
      'export const ' + key + '=1;',
    );
  }
  // A legacy archive can contain JS that never went through source discovery.
  // Rename both ZIP headers without changing the payload or its CRC.
  const legacy = pack(file('bad.xx', 'let x = ;'));
  const bytesAsText = Buffer.from(legacy.data).toString('latin1');
  legacy.free();
  const invalid = Buffer.from(bytesAsText.replaceAll('bad.xx', 'bad.js'), 'latin1');
  assert.throws(() => api.optimize_aix(invalid), /Failed to parse bad\.js/);

  // Same samples, different payloads. A cache collision must compare the entire file.
  const copies = Array.from({ length: 8 }, (_, i) => {
    const bytes = Buffer.alloc(512, 7);
    if (i === 3) bytes[20] = 42;
    return file(i + '.bin', bytes);
  });
  read(pack(...copies), (reader) => {
    for (const { path, data } of copies)
      assert.deepEqual(Buffer.from(reader.read_file(path)), data);
  });

  assert.throws(() => pack(file('n'.repeat(65536), '')), /ZIP name too long/);
  assert.throws(
    () => api.withZipFields({ 0: 0x80000000n }, () => pack()),
    /exceeds supported size/,
  );
  const start = 0x100000123n;
  const size = 0x100000055n;
  const wide = api.withZipFields({ 2: start, 3: size }, () => pack());
  const bytes = Buffer.from(wide.data);
  const end = bytes.length - 98;
  assert.equal(bytes.readUInt32LE(end), 0x06064b50);
  assert.equal(bytes.readBigUInt64LE(end + 40), size);
  assert.equal(bytes.readBigUInt64LE(end + 48), start);
  assert.equal(bytes.readUInt32LE(end + 56), 0x07064b50);
  assert.equal(bytes.readBigUInt64LE(end + 64), start + size);
  assert.equal(bytes.readBigUInt64LE(end + 88), 0xffffffffffffffffn);
  const central = bytes.indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
  assert.equal(bytes.readUInt32LE(central + 42), 0xffffffff);
  const extra = central + 46 + bytes.readUInt16LE(central + 28);
  assert.equal(bytes.readUInt32LE(extra), 0x00080001);
  assert.equal(bytes.readBigUInt64LE(extra + 4), start);
  wide.free();
};
