'use strict';
/* globals window, document, KeyboardEvent, Element */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { chromium } = require('playwright');

const harness = path.join(__dirname, 'harness.html');
const url = `file://${harness.replace(/\\/g, '/')}`;

async function openPanel() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(url);
  await page.waitForFunction(() => window.__panelSent?.some((m) => m.type === 'ready'), { timeout: 15000 });
  return { browser, page };
}

function percentile(samples, p) {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

test('static skeleton visible before React mounts', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.addInitScript(() => {
      window.__skelBeforeMount = 0;
      const orig = Element.prototype.setAttribute;
      Element.prototype.setAttribute = function (name, value) {
        if (this.id === 'panel-skeleton' && name === 'hidden' && !this.hasAttribute('hidden')) {
          window.__skelBeforeMount = this.querySelectorAll('.panel-skel-bar').length;
        }
        return orig.call(this, name, value);
      };
    });
    await page.goto(url);
    await page.waitForFunction(() => document.getElementById('panel-skeleton')?.hasAttribute('hidden'), { timeout: 15000 });
    const skel = await page.evaluate(() => window.__skelBeforeMount);
    assert.ok(skel >= 2, 'skeleton bars should show before bundle runs');
  } finally {
    await browser.close();
  }
});

test('open 1,000-item chat under 700 ms', async () => {
  const { browser, page } = await openPanel();
  try {
    const items = Array.from({ length: 1000 }, (_, i) => ({
      itemId: `m-${i}`,
      kind: i % 2 ? 'userMessage' : 'agentMessage',
      text: `Message number ${i} with a little padding.`,
      status: 'completed',
    }));
    await page.evaluate((batch) => {
      window.__panelMetrics = { itemsStart: performance.now() };
      window.postMessage({ type: 'items', items: batch }, '*');
    }, items);
    await page.waitForFunction(() => document.querySelectorAll('.transcript-entry').length >= 1000, { timeout: 10000 });
    const ms = await page.evaluate(() => window.__panelMetrics?.lastItemsMs ?? 9999);
    console.log(`[perf] load 1000 items: ${ms.toFixed(1)} ms`);
    assert.ok(ms < 700, `expected < 700 ms, got ${ms.toFixed(1)} ms`);
  } finally {
    await browser.close();
  }
});

test('panel ready timing and typing while streaming', async () => {
  const browser = await chromium.launch();
  try {
    const started = Date.now();
    const page = await browser.newPage();
    await page.goto(url);
    await page.waitForFunction(() => window.__panelSent?.some((m) => m.type === 'ready'), { timeout: 15000 });
    const readyMs = Date.now() - started;
    console.log(`[perf] panel ready (harness): ${readyMs} ms`);
    assert.ok(readyMs < 2000, 'harness ready should stay well under CI budget');

    await page.evaluate(() => {
      window.postMessage({ type: 'item', item: { itemId: 'stream-1', kind: 'agentMessage', text: 'Hello', status: 'running' } }, '*');
    });
    const samples = await page.evaluate(() => {
      const ta = document.getElementById('composer');
      if (!ta) return [];
      ta.focus();
      const out = [];
      for (let i = 0; i < 60; i++) {
        const t0 = performance.now();
        ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true }));
        ta.value += 'b';
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        window.postMessage({ type: 'delta', itemId: 'stream-1', field: 'text', delta: 'z' }, '*');
        out.push(performance.now() - t0);
      }
      return out;
    });
    const p95 = percentile(samples, 95);
    console.log(`[perf] composer handler p95 while streaming: ${p95.toFixed(2)} ms (${samples.length} samples)`);
    assert.ok(p95 < 16, `expected p95 < 16 ms, got ${p95.toFixed(2)} ms`);
  } finally {
    await browser.close();
  }
});