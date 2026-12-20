'use strict';
/* globals window, document */
const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const harness = path.join(__dirname, 'harness.html');
const url = `file://${harness.replace(/\\/g, '/')}`;
const shotDir = path.join(__dirname, 'screenshots', 'layout');

const widths = [240, 320, 400, 600, 1200];
const heights = [300, 900];

async function seed(page) {
  await page.evaluate(() => {
    window.postMessage({
      type: 'items',
      items: [{ itemId: 'u1', kind: 'userMessage', text: 'Layout check', status: 'completed' }],
    }, '*');
    window.postMessage({
      type: 'status',
      mode: 'ask',
      sessionId: 's1',
      title: 'Layout',
      running: false,
      connecting: false,
      connected: true,
    }, '*');
    window.postMessage({
      type: 'models',
      models: [{ modelId: 'm1', displayLabel: 'Test model', isActive: true, isDefault: true }],
    }, '*');
  });
}

test('D-8: layout sizes without overlap or horizontal scroll', async () => {
  fs.mkdirSync(shotDir, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext();
  try {
    for (const width of widths) {
      for (const height of heights) {
        const page = await context.newPage();
        await page.setViewportSize({ width, height });
        await page.goto(url);
        await page.waitForFunction(() => window.__panelSent?.some((m) => m.type === 'ready'), { timeout: 15000 });
        await seed(page);
        const metrics = await page.evaluate((vw) => {
          const doc = document.documentElement;
          const send = document.querySelector('[aria-label="Send"], [aria-label="Add to the running turn"]');
          const mode = document.querySelector('[title*="Permission mode"], [aria-label*="Permission mode"]');
          const overflowX = doc.scrollWidth - vw;
          const rects = [...document.querySelectorAll('#root button, #root textarea')].map((el) => {
            const r = el.getBoundingClientRect();
            return { l: r.left, t: r.top, r: r.right, b: r.bottom };
          });
          const overlap = rects.filter((r) => r.r > 0 && r.b > 0).some((a, i, list) => list.slice(i + 1).some((b) => a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1));
          return {
            overflowX,
            overlap,
            sendVisible: Boolean(send && send.getBoundingClientRect().width > 0),
            modeReachable: Boolean(mode && mode.getBoundingClientRect().width > 0),
          };
        }, width);
        assert.ok(metrics.overflowX <= 1, `${width}x${height}: horizontal overflow ${metrics.overflowX}px`);
        assert.ok(!metrics.overlap, `${width}x${height}: overlapping controls`);
        assert.ok(metrics.sendVisible, `${width}x${height}: send not reachable`);
        assert.ok(metrics.modeReachable, `${width}x${height}: mode not reachable`);
        await page.screenshot({ path: path.join(shotDir, `layout-${width}x${height}.png`), fullPage: false });
        await page.close();
      }
    }
  } finally {
    await context.close();
    await browser.close();
  }
});