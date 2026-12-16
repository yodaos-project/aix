import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from 'vitepress';

// Use the same Playwright installation as the SDK browser tests.
const { chromium } = createRequire(new URL('../../packages/web/package.json', import.meta.url))(
  'playwright',
);
const base = '/aix/';
const site = await serve({ base, port: 0 });
const root = mkdtempSync(join(tmpdir(), 'aix-play-'));
let browser;
try {
  const plain = join(root, 'plain');
  const audio = join(root, 'audio');
  for (const dir of [plain, audio]) {
    mkdirSync(dir);
    writeFileSync(join(dir, 'app.json'), '{"pages":["home"]}');
    writeFileSync(
      join(dir, 'home.ink'),
      '<script def>{"description":"Test page"}</script><page><view>Hello</view></page>',
    );
  }
  copyFileSync(
    new URL('../../packages/web/tests/data/tone-flat.m4a', import.meta.url),
    join(audio, 'tone.m4a'),
  );
  writeFileSync(
    join(audio, 'app.js'),
    "import sound from './tone.m4a' with { type: 'audio', progressive: 'prefer' };",
  );
  browser = await chromium.launch({ channel: process.env.AIX_TEST_BROWSER_CHANNEL || undefined });
  for (const useWorker of [true, false]) {
    const page = await browser.newPage();
    const workers = [];
    const wasm = new Map();
    page.on('worker', (worker) => workers.push(worker.url()));
    page.on('response', (response) => {
      const path = new URL(response.url()).pathname;
      if (path.endsWith('.wasm')) wasm.set(path, response.status());
    });
    if (!useWorker)
      await page.addInitScript(() => {
        window.Worker = undefined;
      });
    await page.goto(`http://127.0.0.1:${site.server.address().port}${base}play?mode=build`);
    await page.locator('#directory-input').setInputFiles(plain);
    await page.locator('.lab-build-assets p:not([role="status"])').waitFor();
    assert.equal(
      await page.locator('.lab-build-assets p').innerText(),
      'This project declares no progressive assets.',
      JSON.stringify([...wasm]),
    );
    assert.equal(workers.length > 0, useWorker);
    assert.equal(wasm.size, 2, 'Reader and packer must load distinct Wasm assets');
    for (const [path, status] of wasm) {
      assert(path.startsWith(base), path);
      assert.equal(status, 200, path);
    }
    await page.locator('#directory-input').setInputFiles(audio);
    await page.getByText('tone.m4a', { exact: true }).waitFor();
    await page.getByText('Pending mock upload').waitFor();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Build and download' }).click(),
    ]);
    assert.equal(download.suggestedFilename(), 'audio.aix');
    await page.getByText('Mock upload complete').waitFor();
    await page.getByRole('button', { name: 'Inspect', exact: true }).click();
    await page.locator('#file-input').setInputFiles(await download.path());
    await page.locator('.lab-file-list').getByText('home.ink', { exact: true }).waitFor();
    await page
      .locator('.lab-file-list')
      .getByText('META-INF/assets/progressive_assets/index.json', { exact: true })
      .waitFor();
    console.log(
      'ok - Play scan, download and inspect',
      useWorker ? 'in a worker' : 'on the main thread',
    );
    await page.close();
  }
} finally {
  await browser?.close();
  site.server.close();
  rmSync(root, { recursive: true, force: true });
}
