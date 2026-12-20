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

test('B9: one transcript entry error leaves the rest working', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.addInitScript(() => { window.__panelForceError = 'bad-entry'; });
  await page.goto(url);
  await page.waitForFunction(() => window.__panelSent?.some((m) => m.type === 'ready'), { timeout: 15000 });
  await page.evaluate(() => {
    window.postMessage({
      type: 'items',
      items: [
        { itemId: 'ok-1', kind: 'userMessage', text: 'First message', status: 'completed' },
        { itemId: 'bad-entry', kind: 'agentMessage', text: 'Will throw', status: 'completed' },
        { itemId: 'ok-2', kind: 'userMessage', text: 'Third message', status: 'completed' },
      ],
    }, '*');
  });
  await page.waitForFunction(() => document.body.innerText.includes('First message'), { timeout: 5000 });
  await page.waitForFunction(() => document.body.innerText.includes('Third message'), { timeout: 5000 });
  assert.ok((await page.innerText('body')).includes('Reload panel'));
  assert.ok(!(await page.innerText('body')).includes('Will throw'));
  await browser.close();
});