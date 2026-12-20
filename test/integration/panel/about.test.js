'use strict';
/* globals window, document */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { chromium } = require('playwright');

const harness = path.join(__dirname, 'harness.html');
const url = `file://${harness.replace(/\\/g, '/')}`;

test('D-9: About view shows identity text and posts openExternal', async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(url);
    await page.waitForFunction(() => window.__panelSent?.some((m) => m.type === 'ready'), { timeout: 15000 });
    await page.evaluate(() => { window.postMessage({ type: 'showPanel', panel: 'about' }, '*'); });
    await page.waitForFunction(() => document.body.innerText.includes('not made or endorsed by Meta'), { timeout: 5000 });
    const body = await page.innerText('body');
    assert.ok(body.includes('3.0.0-test'));
    assert.ok(body.includes('MIT'));
    await page.getByRole('button', { name: 'GitHub' }).click();
    const sent = await page.evaluate(() => window.__panelSent);
    assert.ok(sent.some((m) => m.type === 'openExternal' && m.url === 'https://github.com/BairiKiranKumar'));
  } finally {
    await context.close();
    await browser.close();
  }
});