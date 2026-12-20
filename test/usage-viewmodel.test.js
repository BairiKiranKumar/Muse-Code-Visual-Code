'use strict';
// @ts-nocheck
const test = require('node:test');
const assert = require('node:assert/strict');
const fmt = require('../src/shared/format');

const now = 1_700_000_000_000;

test('B11: usageViewModel uses observedAtMs for As of time', () => {
  const view = fmt.usageViewModel({
    tierName: 'Plan',
    observedAtMs: now,
    window: { usedPercent: 10, resetsAtMs: now + 3_600_000, windowDurationMins: 300 },
  }, {}, now);
  assert.equal(view.situation, 'figures');
  assert.match(view.asOf, /^\d{2}:\d{2}$/);
});

test('B10: subscriber with no figures keeps load reason distinct from failed', () => {
  const view = fmt.usageViewModel({ tierName: 'Pro' }, { loadReason: 'server_sent_no_usage' }, now);
  assert.equal(view.situation, 'subscriberNoFigures');
  assert.match(view.subscriberMessage, /first message/);
  const failed = fmt.usageViewModel(null, { failed: true }, now);
  assert.equal(failed.situation, 'failed');
  assert.notEqual(failed.situation, view.situation);
});

test('usage table: loading skeleton state', () => {
  const view = fmt.usageViewModel(null, { loading: true }, now);
  assert.equal(view.situation, 'loading');
  assert.equal(view.statusBarText, '$(sparkle) Muse');
});

test('usage table: remembered figures show As of', () => {
  const view = fmt.usageViewModel({
    remembered: true,
    tierName: 'Plan',
    observedAtMs: now - 60_000,
    window: { usedPercent: 22, resetsAtMs: now + 3_600_000, windowDurationMins: 300 },
  }, { rememberedAtMs: now - 60_000 }, now);
  assert.equal(view.situation, 'remembered');
  assert.ok(view.asOf);
});

test('usage table: expired window dropped from remembered data', () => {
  const view = fmt.usageViewModel({
    window: { usedPercent: 50, resetsAtMs: now - 1000, windowDurationMins: 300 },
    tierName: 'Plan',
  }, {}, now);
  assert.equal(view.rows.length, 0);
  assert.equal(view.situation, 'subscriberNoFigures');
});

test('usage table: no subscription', () => {
  const view = fmt.usageViewModel(null, { loadReason: 'no_subscription' }, now);
  assert.equal(view.situation, 'noSubscription');
});

test('usage table: status bar sign-in and setup states', () => {
  assert.match(fmt.usageViewModel(null, { connectionState: 'cliMissing' }, now).statusBarText, /set up/);
  assert.match(fmt.usageViewModel(null, { connectionState: 'signedOut' }, now).statusBarText, /sign in/);
});

test('B4: remembered usage shows before host is up', () => {
  const view = fmt.usageViewModel({
    tierName: 'Cached',
    observedAtMs: now,
    window: { usedPercent: 3, resetsAtMs: now + 3_600_000, windowDurationMins: 300 },
    remembered: true,
  }, { rememberedAtMs: now }, now);
  assert.equal(view.situation, 'remembered');
  assert.ok(view.rows.length);
});