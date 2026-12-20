'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fmt = require('../src/shared/format');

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

test('duration switches to days after 24 hours', () => {
  assert.equal(fmt.formatDuration(45 * 60000), '45m');
  assert.equal(fmt.formatDuration((23 * 60 + 59) * 60000), '23h 59m');
  assert.equal(fmt.formatDuration(46 * 3600000), '1d 22h');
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

test('B4: approvalAllowChoice picks once scope, never localPersistent first', () => {
  const persistentFirst = [
    { choiceId: 'save', decision: 'allow', scope: 'localPersistent' },
    { choiceId: 'once', decision: 'allow', scope: 'once' },
  ];
  assert.deepEqual(fmt.approvalAllowChoice(persistentFirst), { choiceId: 'once' });
  const choices = [
    { choiceId: 'deny', decision: 'deny', scope: 'once' },
    { choiceId: 'allow', decision: 'allow', scope: 'once' },
    { choiceId: 'abort', decision: 'abort', scope: 'once' },
  ];
  assert.deepEqual(fmt.approvalAllowChoice(choices), { choiceId: 'allow' });
  assert.deepEqual(fmt.approvalAllowChoice([{ choiceId: 'yes', decision: 'approve', scope: 'once' }]), { choiceId: 'yes' });
  assert.equal(fmt.approvalAllowChoice([{ choiceId: 'deny', decision: 'reject', scope: 'once' }]), null);
  assert.equal(fmt.approvalAllowChoice([]), null);
  assert.equal(fmt.approvalAllowChoice(null), null);
  assert.equal(fmt.approvalAllowChoice([{ decision: 'allow' }]), null);
});

test('todoSummary only summarises a fully completed list', () => {
  const done = [
    { text: 'Fix scroll', status: 'completed' },
    { text: 'Add tests', status: 'completed' },
  ];
  assert.equal(fmt.todoSummary(done), 'All 2 tasks done: Fix scroll · Add tests');
  assert.equal(fmt.todoSummary([{ text: 'Fix scroll', status: 'inProgress' }]), '');
  assert.equal(fmt.todoSummary([{ text: 'Fix scroll', status: 'pending' }]), '');
  assert.equal(fmt.todoSummary([]), '');
  assert.equal(fmt.todoSummary(null), '');
  assert.equal(fmt.todoSummary([{ status: 'completed' }]), 'All 1 tasks done.');
});

test('chat title: first line only, without markdown marks', () => {
  assert.equal(fmt.chatTitle('## Fix **the** `session_id` bug in [auth](src/auth.js)\nmore'), 'Fix the session_id bug in auth');
  assert.equal(fmt.chatTitle('<ide_context>x</ide_context>\n- list the files'), 'list the files');
});

test('statusBarInfo formats status text and rich markdown tooltip', () => {
  const now = new Date(2026, 11, 19, 22, 43).getTime();
  const empty = fmt.statusBarInfo(null, null, now);
  assert.equal(empty.text, '$(sparkle) Muse');
  assert.equal(empty.tooltip, 'Connecting to Muse Code');

  const usage = {
    tier: 'Muse Code High Usage',
    observedAtMs: now,
    tierName: 'Muse Code High Usage',
    window: { usedPercent: 20, resetsAtMs: now + (4 * 60 + 6) * 60000, windowDurationMins: 300 },
    weekly: { usedPercent: 16, resetsAtMs: now + (49 * 60) * 60000 },
  };
  const info = fmt.statusBarInfo(usage, null, now);
  assert.equal(info.text, '$(sparkle) Muse · 5h 20% used (4h 6m)');
  assert.match(info.tooltip, /\$\(sparkle\) \*\*Muse Code Usage\*\* · Muse Code High Usage/);
  assert.match(info.tooltip, /5-hour used: ■■□□□□□□□□ \*\*20%\*\* — resets in 4h 6m \(12\/20, 02:49\)/);
  assert.match(info.tooltip, /Weekly used: ■■□□□□□□□□ \*\*16%\*\* — resets in 2d 1h \(12\/21, 23:43\)/);
  assert.match(info.tooltip, /As of 22:43/);
});
