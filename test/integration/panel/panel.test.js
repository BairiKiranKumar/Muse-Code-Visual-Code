'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { chromium } = require('playwright');

const harness = path.join(__dirname, 'harness.html');
const url = `file://${harness.replace(/\\/g, '/')}`;

test('panel harness loads bundle and accepts extension messages', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(url);
  await page.waitForFunction(() => window.__panelSent && window.__panelSent.some((m) => m.type === 'ready'), { timeout: 15000 });
  await page.evaluate(() => {
    window.postMessage({ type: 'status', mode: 'ask', sessionId: 's1', title: 'Test', running: false, connecting: false, connected: true }, '*');
  });
  await page.waitForFunction(() => document.body.innerText.includes('Test'), { timeout: 5000 });
  const sent = await page.evaluate(() => window.__panelSent);
  assert.ok(sent.some((m) => m.type === 'ready'));
  await browser.close();
});