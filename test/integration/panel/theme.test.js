'use strict';
/* globals window, document */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const AxeBuilder = require('@axe-core/playwright').default;
const themes = require('./theme-fixtures');

const harness = path.join(__dirname, 'harness.html');
const url = `file://${harness.replace(/\\/g, '/')}`;
const shotDir = path.join(__dirname, 'screenshots');

async function loadThemedState(page, themeKey) {
  const theme = themes[themeKey];
  await page.goto(url);
  await page.waitForFunction(() => window.__panelSent?.some((m) => m.type === 'ready'), { timeout: 15000 });
  await page.evaluate(({ bodyClass, vars }) => {
    document.body.className = bodyClass;
    for (const [k, v] of Object.entries(vars)) document.documentElement.style.setProperty(k, v);
  }, { bodyClass: theme.bodyClass, vars: theme.vars });
  await page.evaluate(() => {
    window.postMessage({
      type: 'items',
      items: [{ itemId: 'u1', kind: 'userMessage', text: 'Theme check message', status: 'completed' }],
    }, '*');
    window.postMessage({
      type: 'status',
      mode: 'ask',
      sessionId: 's1',
      title: 'Theme check',
      running: false,
      connecting: false,
      connected: true,
    }, '*');
    window.postMessage({
      type: 'approval',
      approval: {
        approvalId: 'a1',
        toolName: 'WebFetch',
        choices: [{ choiceId: 'c1', label: 'Allow once', decision: 'allow', scope: 'once' }],
      },
    }, '*');
  });
  await page.waitForSelector('[data-prompt]', { timeout: 5000 });
}

test('D-4: theme screenshots and axe color-contrast in four themes', async () => {
  fs.mkdirSync(shotDir, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext();
  try {
    for (const key of Object.keys(themes)) {
      const page = await context.newPage();
      try {
        await loadThemedState(page, key);
        const flags = await page.evaluate(() => ({
          dark: document.documentElement.classList.contains('dark'),
          hcLight: document.documentElement.classList.contains('hc-light'),
          hcDark: document.documentElement.classList.contains('hc-dark'),
        }));
        if (key === 'dark' || key === 'hcDark') assert.ok(flags.dark, `${key} should enable .dark`);
        if (key === 'light') assert.ok(!flags.dark, `${key} should stay light`);
        if (key === 'hcLight') assert.ok(flags.hcLight, `${key} should set hc-light`);
        if (key === 'hcDark') assert.ok(flags.hcDark, `${key} should set hc-dark`);

        await page.screenshot({ path: path.join(shotDir, `theme-${key}.png`), fullPage: true });

        const axe = await new AxeBuilder({ page })
          .withRules(['color-contrast'])
          .analyze();
        console.log(`[axe] ${key}: ${axe.violations.length} violations`);
        if (axe.violations.length) console.log(JSON.stringify(axe.violations.slice(0, 3), null, 2));
        assert.equal(axe.violations.length, 0, `axe color-contrast in ${key}`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await context.close();
    await browser.close();
  }
});