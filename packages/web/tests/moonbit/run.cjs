const assert = require('node:assert/strict');
const cases = require('../check-cases.cjs');

module.exports = async (api) => {
  for (const { name, files, verify, verifyChecks } of cases) {
    const inputs = Object.entries(files).map(([path, value]) => ({
      path,
      data: Buffer.from(value),
    }));
    const checks = [];
    const report = api.web.checkSource(inputs, api, {
      onProgress: (event) => {
        if (event.check) checks.push(event.check);
      },
    });
    assert.equal(checks.length, 5, name);
    verifyChecks?.(checks);
    verify(report);
  }
  await require('../engine.cjs').testNode(api);
  await require('../optimized.cjs').testNode(api);
  require('./diagnostics.cjs')(api);
  require('./packing.cjs')(api);
  require('./images.cjs')(api);
  require('./progressive.cjs')(api);
  require('./timeline.cjs')(api);
};
