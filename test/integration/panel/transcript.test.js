'use strict';
/* globals window, document */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const harness = path.join(__dirname, 'harness.html');
const url = `file://${harness.replace(/\\/g, '/')}`;
const shotDir = path.join(__dirname, 'screenshots', 'transcript');

async function open(page) {
  await page.goto(url);
  await page.waitForFunction(() => window.__panelSent?.some((m) => m.type === 'ready'), { timeout: 15000 });
}

test('D-6: long chat, streaming, turn summary and transcript actions', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await open(page);
  const items = [];
  for (let i = 0; i < 40; i++) {
    items.push({ itemId: `u-${i}`, kind: 'userMessage', text: `Message ${i}`, status: 'completed', turnId: `t-${i}` });
    items.push({
      itemId: `r-${i}`,
      kind: 'reasoning',
      durationMs: 2400,
      text: 'Thinking about it',
      status: 'completed',
      turnId: `t-${i}`,
    });
    items.push({
      itemId: `c-${i}`,
      kind: 'toolCall',
      tool: 'Edit',
      filePath: `src/file${i}.ts`,
      status: 'completed',
      turnId: `t-${i}`,
      args: JSON.stringify({ replace: 'new\nline' }),
    });
    items.push({ itemId: `a-${i}`, kind: 'agentMessage', text: `Reply ${i}`, status: 'completed', turnId: `t-${i}` });
  }
  await page.evaluate((batch) => window.postMessage({ type: 'items', items: batch }, '*'), items);
  await page.waitForFunction(() => document.querySelectorAll('.transcript-entry').length >= 40, { timeout: 10000 });
  await page.evaluate(() => {
    window.postMessage({
      type: 'turnSummary',
      turnId: 't-39',
      text: '3 files changed +42 −7',
      reviewAction: true,
      rewindAction: true,
      shellWarning: true,
    }, '*');
    window.postMessage({
      type: 'item',
      item: { itemId: 'stream-live', kind: 'agentMessage', text: 'Partial', status: 'running' },
    }, '*');
    window.postMessage({ type: 'delta', itemId: 'stream-live', field: 'text', delta: ' reply…' }, '*');
  });
  await page.waitForFunction(() => document.body.innerText.includes('Review changes'), { timeout: 5000 });
  fs.mkdirSync(shotDir, { recursive: true });
  await page.screenshot({ path: path.join(shotDir, 'long-chat.png'), fullPage: true });
  await page.getByRole('button', { name: 'Review changes' }).click();
  const action = await page.evaluate(() => window.__panelSent.filter((m) => m.type === 'transcriptAction').pop());
  assert.equal(action.actionId, 'reviewTurn');
  await browser.close();
});

test('D-6: failed tool row expanded', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await open(page);
  await page.evaluate(() => {
    window.postMessage({
      type: 'item',
      item: {
        itemId: 'bad-tool',
        kind: 'toolCall',
        tool: 'Run',
        status: 'failed',
        failureReason: 'Command was denied',
        args: JSON.stringify({ command: 'npm test' }),
        visibleOutput: 'error line',
      },
    }, '*');
  });
  await page.waitForFunction(() => document.body.innerText.includes('Command was denied'), { timeout: 5000 });
  await browser.close();
});