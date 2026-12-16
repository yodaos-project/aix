const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function sources(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const name = prefix + entry.name;
    if (entry.isDirectory()) {
      if (['_build', '.mooncakes'].includes(entry.name)) return [];
      return sources(path.join(dir, entry.name), name + '/');
    }
    return name.endsWith('.mbt') && !/_(wb)?test\.mbt$/.test(name) ? [name] : [];
  });
}

// MoonBit's Coveralls array has one entry per line. null means no coverage
// point, while zero is an executable line that the tests never reached.
module.exports = function report(modules, output) {
  const { source_files: files } = JSON.parse(fs.readFileSync(path.join(output, 'coverage.json')));
  assert.deepEqual(
    files.map((f) => f.name).sort(),
    sources(modules).sort(),
    'MoonBit coverage must contain every production .mbt file exactly once',
  );

  const lcov = [];
  const groups = new Map();
  let total = 0;
  let covered = 0;
  for (const { name, coverage } of files) {
    const source = fs.readFileSync(path.join(modules, name), 'utf8');
    const length = source.replace(/\n$/, '').split('\n').length;
    assert.equal(coverage.length, length, 'Coverage line count mismatch for ' + name);
    const [group] = name.split('/');
    const stats = groups.get(group) ?? { total: 0, covered: 0 };
    let lines = 0;
    let hits = 0;
    lcov.push('SF:modules/' + name);
    for (const [index, count] of coverage.entries()) {
      if (count === null) continue;
      assert(Number.isSafeInteger(count) && count >= 0, 'Invalid coverage in ' + name);
      lcov.push('DA:' + (index + 1) + ',' + count);
      lines++;
      if (count > 0) hits++;
    }
    assert(lines > 0, 'No instrumented lines in ' + name);
    lcov.push('LF:' + lines, 'LH:' + hits, 'end_of_record');
    total += lines;
    covered += hits;
    stats.total += lines;
    stats.covered += hits;
    groups.set(group, stats);
  }
  fs.writeFileSync(path.join(output, 'lcov.info'), lcov.join('\n') + '\n');

  groups.set('Total', { total, covered });
  const summary = [
    '## MoonBit test coverage',
    '',
    '| Module | Covered lines | Coverage |',
    '| --- | ---: | ---: |',
    ...Array.from(groups, ([name, { total, covered }]) => {
      const percent = ((100 * covered) / total).toFixed(2);
      return `| ${name} | ${covered} / ${total} | ${percent}% |`;
    }),
    '',
    'The combined line coverage floor is 99%. Download the moonbit-coverage artifact for LCOV, JSON and the HTML coverage point report.',
    '',
  ].join('\n');
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
  assert(total > 0 && covered * 100 >= total * 99, 'MoonBit line coverage is below 99%');
};
