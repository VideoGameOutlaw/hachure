// Regenerates the pictures in docs/ from the built app. Run `npm run build` first.
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';

const PORT = 5238;
const BASE = `http://127.0.0.1:${PORT}/`;

const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
const browser = await chromium.launch();

async function waitForServer() {
  for (let k = 0; k < 150; k++) {
    try {
      if ((await fetch(BASE)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error('preview server did not start');
}

async function open(options, hash) {
  const context = await browser.newContext({ reducedMotion: 'reduce', ...options });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE + hash);
  await page.waitForSelector('#map-holder svg', { timeout: 120000 });
  await page.waitForSelector('#loading.is-done', { state: 'attached', timeout: 120000 });
  await page.waitForTimeout(800);
  if (errors.length > 0) throw new Error(errors.join('\n'));
  return { context, page };
}

try {
  await waitForServer();
  const desktop = await open({ viewport: { width: 1440, height: 900 } }, '');
  await desktop.page.screenshot({ path: 'docs/hero.png', timeout: 120000 });
  await desktop.context.close();
  const phone = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, '');
  await phone.page.screenshot({ path: 'docs/mobile.png', timeout: 120000 });
  await phone.context.close();
  for (const [style, code] of [['copperplate', 'c'], ['survey', 's'], ['night', 'n']]) {
    const { context, page } = await open({ viewport: { width: 1500, height: 1105 } }, `#st=${code}`);
    const svg = await page.evaluate(() => document.querySelector('#map-holder svg').outerHTML);
    await page.setContent(`<style>body{margin:0}svg{display:block;width:1500px;height:1105px}</style>${svg}`);
    await page.evaluate(() => document.querySelector('svg').removeAttribute('style'));
    await page.screenshot({ path: `docs/${style}.png`, timeout: 120000 });
    await context.close();
  }
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
