'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fmt = require('../lib/format');

test('usage rows: window + weekly with reset text', () => {
  const now = 1_000_000;
  const rows = fmt.usageRows({
    tier: 'power',
    window: { usedPercent: 42, resetsAtMs: now + 90 * 60000, windowDurationMins: 300 },
    weekly: { usedPercent: 130, resetsAtMs: now + 3 * 24 * 3600000 },
  }, now);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].label, '5h limit');
  assert.equal(rows[0].usedPercent, 42);
  assert.match(rows[0].reset, /1h 30m/);
  assert.equal(rows[1].barPercent, 100); // over-quota clamps the bar, not the number
  assert.equal(rows[1].usedPercent, 130);
});

test('context row computes percent and pressure label', () => {
  const row = fmt.contextRow({ usedTokens: 50000, windowTokens: 200000, pressure: 'warning' });
  assert.equal(row.percent, 25);
  assert.match(row.label, /50k \/ 200k \(25%\)/);
  assert.equal(fmt.contextRow(null), null);
});

test('slash parsing: known commands only, skills pass through', () => {
  assert.deepEqual(fmt.parseSlash('/compact'), { name: 'compact', args: '' });
  assert.deepEqual(fmt.parseSlash('/model muse-wonder-1.0'), { name: 'model', args: 'muse-wonder-1.0' });
  assert.equal(fmt.parseSlash('/fix-bug the parser'), null);
  assert.equal(fmt.parseSlash('hello /compact'), null);
});

test('tool summary and file path from args', () => {
  const item = { tool: 'edit', args: JSON.stringify({ path: 'src/a.js', command: 'x' }) };
  assert.equal(fmt.toolFilePath(item), 'src/a.js');
  assert.equal(fmt.toolSummary({ bashTitle: 'Run tests', args: '{}' }), 'Run tests');
  assert.equal(fmt.toolSummary({ args: 'not json', fallbackText: 'did a thing' }), 'did a thing');
});

test('approval subject renders shell stages', () => {
  const text = fmt.approvalSubjectText({
    subject: { kind: 'shell', stages: [{ argv: ['git', 'push'] }, { argv: ['echo', 'hi'] }] },
  });
  assert.equal(text, 'git push  |  echo hi');
});

test('parseCliUsage parses muse usage --json allowance', () => {
  const raw = JSON.stringify({
    allowance: {
      asOfMs: 1797023209335,
      source: 'mint',
      tier: 'Muse Code High Usage',
      weekly: { resetsAtMs: 1797206400000, usedPercent: 33 },
      window: { resetsAtMs: 1797025035000, usedPercent: 101 },
    },
    hint: null,
    reason: null,
    schemaVersion: 1,
  });
  const parsed = fmt.parseCliUsage(raw);
  assert.equal(parsed.tier, 'Muse Code High Usage');
  const rows = fmt.usageRows(parsed, 1797023209335);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].usedPercent, 101);
  assert.equal(rows[0].barPercent, 100);
  assert.equal(rows[1].usedPercent, 33);
  assert.equal(fmt.parseCliUsage(''), null);
  assert.equal(fmt.parseCliUsage('{"allowance":null}'), null);
});
