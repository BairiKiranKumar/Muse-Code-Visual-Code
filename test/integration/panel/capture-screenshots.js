'use strict';
/* global window, document */
/** Recorded-state screenshots of the panel harness for the README. */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const outDir = path.join(__dirname, '../../../media/screenshots');
const harness = path.join(__dirname, 'harness.html');
const url = `file://${harness.replace(/\\/g, '/')}`;
const resetMs = Date.now() + 3.2 * 3600 * 1000;
const weekMs = Date.now() + 4 * 24 * 3600 * 1000;

async function post(page, message) {
  await page.evaluate((msg) => window.postMessage(msg, '*'), message);
}

async function settle(page) {
  await page.waitForTimeout(250);
}

async function shot(page, name) {
  const file = path.join(outDir, name);
  await page.screenshot({ path: file, type: 'png' });
  console.log(`wrote ${file}`);
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 420, height: 760 },
    deviceScaleFactor: 2,
  });
  await page.goto(url);
  await page.waitForFunction(
    () => window.__panelSent && window.__panelSent.some((m) => m.type === 'ready'),
    { timeout: 15000 }
  );
  await page.evaluate(() => {
    document.body.classList.add('vscode-dark');
  });
  await page.evaluate(() => document.fonts && document.fonts.ready);

  await post(page, {
    type: 'status',
    mode: 'ask',
    sessionId: 's1',
    title: 'New chat',
    running: false,
    connecting: false,
    connected: true,
    includeContext: true,
    activeFile: 'src/login.ts',
    selectedLines: 0,
  });
  await post(page, {
    type: 'models',
    models: [{
      modelId: 'muse-spark-1.3',
      displayLabel: 'Muse Spark 1.3',
      isDefault: true,
      isActive: true,
      contextLimit: 200000,
      variants: ['low', 'medium', 'high'],
      defaultReasoningEffort: 'medium',
    }],
    effort: 'medium',
  });
  await settle(page);
  await shot(page, '01-composer.png');

  await post(page, {
    type: 'status',
    mode: 'ask',
    sessionId: 's1',
    title: 'Validate the login form',
    running: false,
    connecting: false,
    connected: true,
    includeContext: true,
    activeFile: 'src/login.ts',
    selectedLines: 8,
  });
  await post(page, {
    type: 'items',
    items: [
      {
        itemId: 'u1',
        kind: 'userMessage',
        status: 'completed',
        text: 'Add a simple email check to the login form.',
      },
      {
        itemId: 't1',
        kind: 'toolCall',
        status: 'completed',
        tool: 'edit_file',
        filePath: 'src/login.ts',
        args: JSON.stringify({
          path: 'src/login.ts',
          find: 'return true;',
          replace: 'return email.includes("@");',
        }),
      },
      {
        itemId: 'a1',
        kind: 'agentMessage',
        status: 'completed',
        text: 'Added a basic email check in `src/login.ts`. Review the diff, then say if you want tests too.',
      },
    ],
  });
  await settle(page);
  await shot(page, '02-chat.png');

  await post(page, {
    type: 'review',
    review: {
      reviewId: 'r1',
      file: 'src/login.ts',
      isNew: false,
      added: 1,
      removed: 1,
    },
  });
  await settle(page);
  await shot(page, '03-review.png');

  await post(page, {
    type: 'usage',
    tier: 'Muse Code',
    rows: [
      {
        id: 'window',
        usedPercent: 18,
        windowMins: 300,
        reset: 'resets in 3h 12m',
        resetsAtMs: resetMs,
      },
      {
        id: 'weekly',
        usedPercent: 41,
        reset: 'resets in 4d 2h',
        resetsAtMs: weekMs,
      },
    ],
  });
  await post(page, {
    type: 'contextUsage',
    row: { percent: 12, label: '24k / 200k (12%)', usedTokens: 24000, windowTokens: 200000 },
  });
  await post(page, { type: 'showPanel', panel: 'usage' });
  await settle(page);
  await shot(page, '04-usage.png');

  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
