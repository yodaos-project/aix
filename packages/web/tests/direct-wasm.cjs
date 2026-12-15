const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async function testDirectWasm(browser, url, dist) {
  const tree = execFileSync(
    'cargo',
    [
      'tree',
      '-p',
      'aiui-aix',
      '--features',
      'wasm',
      '--target',
      'wasm32-unknown-unknown',
      '-e',
      'normal',
      '--prefix',
      'none',
    ],
    { cwd: path.resolve(__dirname, '../../..'), encoding: 'utf8' },
  );
  assert(!/^zip v/m.test(tree), 'Rust ZIP writer is in the linked tooling build');
  assert(/^rawzip v/m.test(tree), 'Reader dependency missing');
  const wasm = new WebAssembly.Module(fs.readFileSync(path.join(dist, 'pkg/aix_web_bg.wasm')));
  assert(WebAssembly.Module.imports(wasm).every((e) => e.module === 'aix'));
  assert(WebAssembly.Module.exports(wasm).some((e) => e.name === 'aix_mbt_archive'));
  assert(WebAssembly.Module.exports(wasm).some((e) => e.name === 'aix_mbt_image'));
  assert(WebAssembly.Module.exports(wasm).some((e) => e.kind === 'memory'));
  const page = await browser.newPage();
  try {
    const requests = [];
    page.on('request', (req) => {
      const name = new URL(req.url()).pathname;
      if (name.startsWith('/pkg/') && name.endsWith('.wasm')) requests.push(name);
    });
    await page.goto(url);
    await page.evaluate(async () => {
      const { AIX } = await import('./index.js');
      const files = [
        { path: 'app.json', data: new TextEncoder().encode('{"pages":[]}') },
        { path: 'assets/图片.png', data: new Uint8Array([0, 1, 2, 255]).subarray(1) },
        { path: 'empty.bin', data: new Uint8Array() },
      ];
      const options = { buildId: 'direct-wasm', optimize: false };
      async function rejects(call, pattern) {
        try {
          await call();
        } catch (e) {
          if (pattern.test(String(e))) return;
          throw e;
        }
        throw new Error('Expected failure matching ' + pattern);
      }
      const first = await AIX.packFromSource(files, options);
      const api = await import('./pkg/aix_web.js');
      function compare(result, raw) {
        try {
          const bytes = raw.data;
          if (bytes.length !== result.data.length || bytes.some((v, i) => v !== result.data[i])) {
            throw new Error('SDK and raw archives differ');
          }
        } finally {
          raw.free();
        }
      }
      compare(first, api.pack_aix_from_source(files, options.buildId));
      const session = new api.ProgressivePackWasm(files, true);
      try {
        compare(first, session.finalize({}, options.buildId));
      } finally {
        session.free();
      }
      const builder = new api.AixSourcePackBuilderWasm();
      try {
        for (const file of files) builder.add_file(file.path, file.data);
        compare(
          first,
          builder.pack_from_source_with_progress(options.buildId, undefined, undefined, () => {}),
        );
      } finally {
        builder.free();
      }
      await rejects(() => AIX.packFromSource([...files, files[0]], options), /duplicate/i);
      await rejects(
        () =>
          AIX.packFromSource(files, {
            ...options,
            onProgress() {
              throw new Error('cancel pack');
            },
          }),
        /cancel pack/,
      );
      await rejects(
        () => AIX.pack([...files, { path: 'a'.repeat(65536), data: files[2].data }], options),
        /ZIP name too long/,
      );
      // Repeated errors must leave the shared writer usable.
      for (let n = 0; n < 4096; n++) {
        await rejects(() => AIX.pack([], options), /app.json is required/);
      }
      const reader = await AIX.From((await AIX.pack(files, options)).data);
      if (
        String(reader.readFile('assets/图片.png')) !== '1,2,255' ||
        reader.readFile('empty.bin').length
      ) {
        throw new Error('Failed to read stored or compressed bytes after errors');
      }
      // Same sampled words and same length, but different interior bytes.
      // Include non-adjacent duplicates as well as a second independent pack.
      for (const seed of [1, 11]) {
        const payloads = Array.from({ length: 10 }, (_, i) => {
          const data = new Uint8Array(4096);
          data[135] = seed + (i % 3);
          return { path: 'files/' + i + '.bin', data };
        });
        const result = await AIX.pack([files[0], ...payloads], options);
        const read = await AIX.From(result.data);
        for (const { path, data } of payloads) {
          const actual = read.readFile(path);
          if (actual.length !== data.length || actual.some((v, i) => data[i] !== v))
            throw Error('DEFLATE cache collision at ' + path);
        }
      }
      // Trigger ZIP64 with a large entry count and no large payload.
      const many = [
        files[0],
        ...Array.from({ length: 65536 }, (_, i) => ({
          path: i + '.png',
          data: files[2].data,
        })),
      ];
      const zip64 = await AIX.pack(many, { buildId: 'zip64test', optimize: false });
      const footer = new DataView(zip64.data.buffer, zip64.data.byteOffset, zip64.data.length);
      const end = zip64.data.length - 98;
      if (
        footer.getUint32(end, true) !== 0x06064b50 ||
        footer.getBigUint64(end + 32, true) !== 65539n ||
        footer.getUint32(end + 56, true) !== 0x07064b50 ||
        footer.getUint32(end + 76, true) !== 0x06054b50 ||
        footer.getUint16(end + 86, true) !== 65535
      )
        throw new Error('Incorrect ZIP64 directory');
      const large = await AIX.From(zip64.data);
      if (large.list().length !== 65539 || large.readFile('65535.png').length !== 0)
        throw new Error('ZIP64 round trip');
    });
    assert.deepEqual(requests, ['/pkg/aix_web_bg.wasm']);
    console.log(
      'ok - MoonBit writer, raw and staged ZIP parity, ZIP64 and repeated error recovery',
    );
  } finally {
    await page.close();
  }
};
