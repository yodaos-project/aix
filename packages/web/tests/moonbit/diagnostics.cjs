const assert = require('node:assert/strict');

module.exports = (api) => {
  const { web, check_aix_from_source: check } = api;
  web.validateLimits({ maxEntries: 0, maxEntryBytes: 1, maxTotalBytes: Number.MAX_SAFE_INTEGER });
  for (const value of [
    null,
    [],
    { unknown: 0 },
    { maxEntries: -1 },
    { maxEntryBytes: 0.5 },
    { maxTotalBytes: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    assert.throws(() => web.validateLimits(value), /Invalid read limits/);
  }
  const checks = [];
  const empty = web.checkSource([], api, {
    onProgress: (e) => {
      if (e.check) checks.push(e.check);
    },
  });
  assert.deepEqual(
    empty.diagnostics.map((d) => d.code),
    ['AIX003'],
  );
  assert.equal(checks[0].detail, 'no text source files');

  function diagnostics(app, files, expected) {
    const inputs = { 'app.json': JSON.stringify(app), ...files };
    const { diagnostics } = check(
      Object.entries(inputs).map(([path, text]) => ({
        path,
        data: Buffer.from(text),
      })),
    );
    assert.deepEqual(
      diagnostics.map((d) => d.code).sort(),
      expected.map((code) => 'AIX' + String(code).padStart(3, '0')),
    );
    return diagnostics;
  }
  diagnostics(
    { pages: {}, widgets: true, window: [], engine: '!!', permissions: false },
    { 'broken.js': [239, 187, 191, 255] },
    [2, 5, 8, 10, 34, 38],
  );
  diagnostics(
    {
      pages: ['home', 'home', '../bad', 4],
      widgets: [
        null,
        {},
        { path: 'home' },
        { path: 'clock', family: '2x2', placement: '', displayName: 1 },
      ],
      permissions: [false, 'CAMERA', 'CAMERA', 'UNKNOWN'],
    },
    { 'home.ink': '<widget><view/></widget><script def>{}</script><script def>{}</script>' },
    [6, 7, 9, 9, 11, 12, 13, 15, 17, 35, 37, 39, 40, 41, 43, 44],
  );

  diagnostics(
    { pages: ['home', 'other'], widgets: [{ path: 'clock', family: '1x1' }] },
    {
      'clock.ink': '<page><view/></page><script def>{"widget":{"family":"1x2"}}</script>',
      'home.ink': '<page><view/></page><script def>{"schema":false,"usingComponents":[]}</script>',
      'other.ink': '<page><view/></page><script def>[]</script>',
    },
    [18, 19, 20, 30, 31, 46, 50],
  );

  diagnostics(
    {
      pages: [],
      usingComponents: {
        'bad-value': null,
        host: '@builtin',
        'bad-path': '../x',
        'missing-file': 'missing',
        'legacy-ok': '/card',
        'legacy-incomplete': 'other',
        'no-template': 'part',
      },
    },
    {
      'card.json': '{"component":true}',
      'card.wxml': '<view/>',
      'other.json': '{}',
      'part.ink': '<script def>{"component":true}</script>',
    },
    [21, 22, 23, 24, 25, 26, 42, 45],
  );

  const script = [
    'new WebSocket(url);',
    'navigator.mediaDevices.getUserMedia({"video":{},audio:stream});',
    'navigator.mediaDevices.getUserMedia(options);',
    'navigator.mediaLibrary.save(blob);',
    'navigator.mediaLibrary.get(1,{mediaType:"audio"});',
    'navigator.mediaLibrary.list();',
    'navigator.mediaLibrary.list(options);',
  ].join('\n');
  const warnings = diagnostics(
    { pages: [], permissions: ['INTERNET'] },
    { 'app.js': script },
    [27, 27, 27, 28, 28, 28, 28],
  );
  assert.deepEqual(
    warnings
      .filter((d) => d.code === 'AIX027')
      .map((d) => d.message.split(' ').at(-1))
      .sort(),
    ['CAMERA', 'READ_MEDIA_AUDIO', 'READ_MEDIA_IMAGES'],
  );
};
