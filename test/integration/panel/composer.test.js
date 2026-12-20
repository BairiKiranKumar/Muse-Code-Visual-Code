'use strict';
/* globals window, document, KeyboardEvent */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { chromium } = require('playwright');

const harness = path.join(__dirname, 'harness.html');
const url = `file://${harness.replace(/\\/g, '/')}`;

async function open(page) {
  await page.goto(url);
  await page.waitForFunction(() => window.__panelSent?.some((m) => m.type === 'ready'), { timeout: 15000 });
}

test('D-5: composer queue edit and remove', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await open(page);
  await page.evaluate(() => {
    window.postMessage({
      type: 'composerQueue',
      items: [{ id: 'q1', text: 'Hello queued', imageCount: 0, status: 'waiting', statusLabel: 'Waiting for Muse…' }],
    }, '*');
  });
  await page.waitForFunction(() => document.body.innerText.includes('Waiting for Muse'), { timeout: 5000 });
  await page.getByRole('button', { name: 'Remove' }).click();
  const sent = await page.evaluate(() => window.__panelSent.filter((m) => m.type === 'removeQueued'));
  assert.equal(sent[sent.length - 1].id, 'q1');
  await browser.close();
});

test('D-5: IME composing blocks Enter send', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await open(page);
  const sentBefore = await page.evaluate(() => window.__panelSent.filter((m) => m.type === 'send').length);
  await page.locator('#composer').click();
  await page.evaluate(() => {
    const ta = document.getElementById('composer');
    ta.value = 'test';
    const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'isComposing', { value: true });
    ta.dispatchEvent(ev);
  });
  const sentAfter = await page.evaluate(() => window.__panelSent.filter((m) => m.type === 'send').length);
  assert.equal(sentAfter, sentBefore);
  await browser.close();
});

test('D-5: keyboard recall previous prompt', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await open(page);
  await page.evaluate(() => {
    window.postMessage({
      type: 'items',
      items: [{ itemId: 'u1', kind: 'userMessage', text: 'Earlier prompt', status: 'completed' }],
    }, '*');
  });
  await page.locator('#composer').click();
  await page.keyboard.press('ArrowUp');
  const val = await page.inputValue('#composer');
  assert.equal(val, 'Earlier prompt');
  await browser.close();
});