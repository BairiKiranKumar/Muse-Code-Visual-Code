'use strict';
/* globals window, document */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { chromium } = require('playwright');
const AxeBuilder = require('@axe-core/playwright').default;

const harness = path.join(__dirname, 'harness.html');
const url = `file://${harness.replace(/\\/g, '/')}`;

async function readyPage() {
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url);
  await page.waitForFunction(() => window.__panelSent?.some((m) => m.type === 'ready'), { timeout: 15000 });
  await page.evaluate(() => {
    window.postMessage({
      type: 'items',
      items: [{ itemId: 'u1', kind: 'userMessage', text: 'Accessibility harness', status: 'completed' }],
    }, '*');
    window.postMessage({
      type: 'status',
      mode: 'ask',
      sessionId: 's1',
      title: 'A11y',
      running: false,
      connecting: false,
      connected: true,
    }, '*');
    window.postMessage({
      type: 'approval',
      approval: {
        approvalId: 'a1',
        toolName: 'Bash',
        choices: [{ choiceId: 'c1', label: 'Allow once', decision: 'allow', scope: 'once' }],
      },
    }, '*');
  });
  await page.waitForSelector('[data-prompt]', { timeout: 5000 });
  return { browser, context, page };
}

test('axe reports no violations in approval harness state', async () => {
  const { browser, context, page } = await readyPage();
  try {
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2aa', 'wcag22aa'])
      .disableRules(['scrollable-region-focusable'])
      .analyze();
    console.log(`[axe] a11y state: ${axe.violations.length} violations`);
    assert.equal(axe.violations.length, 0);
  } finally {
    await context.close();
    await browser.close();
  }
});

test('waiting card does not take focus from composer', async () => {
  const { browser, context, page } = await readyPage();
  try {
    await page.focus('#composer');
    const active = await page.evaluate(() => document.activeElement?.id);
    assert.equal(active, 'composer');
    await page.keyboard.press('1');
    const clicked = await page.evaluate(() => window.__panelSent?.some((m) => m.type === 'approvalChoice'));
    assert.equal(clicked, false);
  } finally {
    await context.close();
    await browser.close();
  }
});

test('Ctrl+Enter focuses approval card', async () => {
  const { browser, context, page } = await readyPage();
  try {
    await page.focus('#composer');
    await page.waitForTimeout(600);
    await page.keyboard.press('Control+Enter');
    const inCard = await page.evaluate(() => Boolean(document.activeElement?.closest('[data-prompt]')));
    assert.ok(inCard);
  } finally {
    await context.close();
    await browser.close();
  }
});

test('choosing a prompt option immediately removes the card', async () => {
  const { browser, context, page } = await readyPage();
  try {
    await page.evaluate(() => {
      window.postMessage({
        type: 'shellGate',
        gate: { gateId: 'g1', toolName: 'Shell', command: 'echo hello' },
      }, '*');
    });
    await page.waitForSelector('[data-prompt="shell-g1"]', { timeout: 5000 });
    await page.waitForTimeout(600);
    await page.click('[data-prompt="approval-a1"] [data-choice]');
    await page.waitForFunction(() => !document.querySelector('[data-prompt="approval-a1"]'), { timeout: 5000 });
    await page.click('[data-prompt="shell-g1"] [data-choice]');
    await page.waitForFunction(() => !document.querySelector('[data-prompt="shell-g1"]'), { timeout: 5000 });
    const remaining = await page.evaluate(() => document.querySelectorAll('[data-prompt]').length);
    assert.equal(remaining, 0);
  } finally {
    await context.close();
    await browser.close();
  }
});