const assert = require('node:assert/strict');

// Isolate timeline validation from the MP4 parser. The media round trips in
// engine.cjs cover real files. Here the parser can return inconsistent tables.
module.exports = (api) => {
  const provider = api.use('media');
  const sample = { offset: 16, size: 1, dts: 0, cts: 0, duration: 1, is_sync: true };
  const audio = { id: 1, timescale: 1, codec: 'mp4a.40.2', type: 'audio', samples: [sample] };
  const boxes = [
    { type: 'ftyp', start: 0, size: 8 },
    { type: 'mdat', start: 8, header: 8, size: 8200 },
  ];
  function reject(overrides, reason, type = 'audio') {
    const parsed = { init: [], boxes, tracks: [audio], ...overrides };
    api.install({ media: () => ({ readMedia: () => parsed }) });
    const session = new api.ProgressivePackWasm(
      [
        {
          path: 'app.js',
          data: Buffer.from("import a from './a' with {type:'" + type + "',progressive:'prefer'};"),
        },
        { path: 'a', data: Buffer.alloc(8208) },
      ],
      true,
      '*',
    );
    const [candidate] = session.candidates();
    assert.equal(candidate.progressiveSupport.supported, false);
    assert.match(candidate.progressiveSupport.reason, reason);
    session.free();
  }
  function samples(count, duration, size = 1) {
    return Array.from({ length: count }, (_, i) => ({
      ...sample,
      size,
      offset: 16 + (i % (8193 - size)),
      duration,
      dts: i * duration,
      cts: i * duration,
    }));
  }
  try {
    reject({ init: new Uint8Array(1048577) }, /initialization/);
    reject({ boxes: [] }, /begin with ftyp/);
    reject({ boxes: [...boxes, { size: 7 }] }, /Invalid MP4 box/);
    reject({ tracks: [audio, audio] }, /Invalid MP4 track/);
    reject({ tracks: [{ ...audio, codec: 'unknown' }] }, /AAC-LC/);
    reject({ tracks: [{ ...audio, samples: [] }] }, /sample table/);
    reject({ tracks: [{ ...audio, samples: [{ ...sample, offset: 0 }] }] }, /sample bounds/);
    reject({ tracks: [] }, /declared asset kind/);
    reject({ tracks: [{ ...audio, samples: samples(1, 11) }] }, /10 seconds/);
    const video = { ...audio, type: 'video', id: 2, codec: 'avc1.42', samples: samples(2, 2) };
    reject({ tracks: [audio, video] }, /do not overlap/, 'video');
    reject(
      { tracks: [{ ...audio, timescale: 10000, samples: samples(4097, 1, 8192) }] },
      /object budget/,
    );
    reject({ tracks: [{ ...audio, timescale: 10000, samples: samples(8193, 1) }] }, /remux budget/);
    reject({ tracks: [{ ...audio, samples: samples(4096, 2) }] }, /fragment count/);
  } finally {
    api.install({ media: () => provider });
  }
};
