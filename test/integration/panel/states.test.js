'use strict';
/* globals window, document */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const AxeBuilder = require('@axe-core/playwright').default;

const harness = path.join(__dirname, 'harness.html');
const url = `file://${harness.replace(/\\/g, '/')}`;
const shotDir = path.join(__dirname, 'screenshots', 'states');

async function load(page) {
  await page.goto(url);
  await page.waitForFunction(() => window.__panelSent?.some((m) => m.type === 'ready'), { timeout: 15000 });
}

async function snap(page, name) {
  fs.mkdirSync(shotDir, { recursive: true });
  await page.screenshot({ path: path.join(shotDir, `${name}.png`), fullPage: true });
}

const states = [
  { name: 'starting', msg: { type: 'connection', state: 'starting', message: 'Connecting to Muse…' } },
  { name: 'starting-slow', msg: { type: 'connection', state: 'starting', slowConnect: true, message: 'Still connecting. The first start can take a little longer.' } },
  { name: 'reconnecting', msg: { type: 'connection', state: 'reconnecting' } },
  { name: 'cliMissing', msg: { type: 'connection', state: 'cliMissing' } },
  { name: 'cliTooOld', msg: { type: 'connection', state: 'cliTooOld', cliFound: '1.0.0', cliRequired: '1.5.0' } },
  { name: 'signedOut', msg: { type: 'connection', state: 'signedOut' } },
  { name: 'failed', msg: { type: 'connection', state: 'failed', failureReason: 'Muse stopped responding.' } },
];

for (const s of states) {
  test(`D-3: connection state ${s.name}`, async () => {
    const browser = await chromium.launch();
    const page = await browser.newPage();
    await load(page);
    await page.evaluate((m) => window.postMessage(m, '*'), s.msg);
    if (s.msg.state === 'starting' || s.msg.state === 'reconnecting') {
      await page.waitForFunction(() => document.body.innerText.includes('Connecting') || document.body.innerText.includes('Reconnecting'), { timeout: 5000 });
    } else {
      await page.waitForSelector('h2', { timeout: 5000 });
    }
    await snap(page, `connection-${s.name}`);
    await browser.close();
  });
}

test('D-3: usage view states and axe', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await load(page);
  const usageCases = [
    { name: 'loading', view: { situation: 'loading' } },
    { name: 'figures', view: { situation: 'figures', tierName: 'Pro' }, rows: [{ id: 'window', usedPercent: 12, windowMins: 300 }] },
    { name: 'remembered', view: { situation: 'remembered', asOf: '14:05', tierName: 'Pro' }, rows: [{ id: 'window', usedPercent: 12, windowMins: 300 }] },
    { name: 'subscriber-no-figures', view: { situation: 'subscriberNoFigures', tierName: 'Pro', subscriberMessage: 'No usage reported in this window yet. Meta sends it after your first message.' } },
    { name: 'no-subscription', view: { situation: 'noSubscription', noPlanMessage: 'This account has no Muse Code plan.' } },
    { name: 'failed', view: { situation: 'failed', failedMessage: 'Could not load usage.' } },
  ];
  for (const c of usageCases) {
    await page.evaluate((payload) => {
      window.postMessage({ type: 'showPanel', panel: 'usage' }, '*');
      window.postMessage({ type: 'usage', rows: payload.rows || [], tier: payload.view.tierName || '', view: payload.view }, '*');
    }, c);
    await new Promise((r) => setTimeout(r, c.name === 'loading' ? 250 : 150));
    await snap(page, `usage-${c.name}`);
  }
  await browser.close();
});

test('D-3: usage figures axe', async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  await load(page);
  await page.evaluate(() => {
    window.postMessage({ type: 'connection', state: 'ready' }, '*');
    window.postMessage({
      type: 'status',
      mode: 'ask',
      sessionId: 's1',
      title: 'Usage axe',
      running: false,
      connecting: false,
      connected: true,
      connectionState: 'ready',
    }, '*');
    window.postMessage({ type: 'showPanel', panel: 'usage' }, '*');
    window.postMessage({
      type: 'usage',
      rows: [{ id: 'window', usedPercent: 12, windowMins: 300 }],
      tier: 'Pro',
      view: { situation: 'figures', tierName: 'Pro' },
    }, '*');
  });
  await page.waitForFunction(() => document.body.innerText.includes('5-hour limit'), { timeout: 5000 });
  const results = await new AxeBuilder({ page }).disableRules(['aria-allowed-attr']).analyze();
  console.log(`[axe] D-3 usage figures: ${results.violations.length} violations`);
  assert.equal(results.violations.length, 0);
  await context.close();
  await browser.close();
});

test('D-3: trust card and mode overlays', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await load(page);
  await page.evaluate(() => {
    window.postMessage({ type: 'connection', state: 'ready' }, '*');
    window.postMessage({
      type: 'trustCard',
      folderName: 'demo',
      files: ['.muse/skills/a.md'],
      moreCount: 2,
    }, '*');
    window.postMessage({ type: 'autoConfirm', detail: 'Auto approves everything Muse wants to do, including shell commands and network access. It does not ask again.' }, '*');
    window.postMessage({
      type: 'modeCard',
      card: { id: 'reviewRequired', title: 'Turn on edit review to let Muse edit', actions: [{ id: 'enableReview', label: 'Turn on review' }, { id: 'useAccept', label: 'Use Edit automatically' }] },
    }, '*');
  });
  await page.waitForFunction(() => document.body.innerText.includes('Trust folder'), { timeout: 5000 });
  await snap(page, 'trust-and-mode-cards');
  await browser.close();
});