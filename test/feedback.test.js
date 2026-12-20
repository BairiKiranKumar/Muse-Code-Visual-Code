'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const identity = require('../src/shared/identity.json');
const {
  sanitizeVersionLine,
  buildFeedbackPrefill,
  githubIssueUrl,
  mailtoUrl,
} = require('../src/shared/feedback');

test('feedback prefill lists versions only and never paths or account names', () => {
  const prefill = buildFeedbackPrefill({
    extensionVersion: '3.0.0',
    cliVersion: '1.5.1 from C:\\Users\\acct\\AppData\\Local\\Programs\\muse\\muse.exe (account: meta-user-123)',
    vscodeVersion: '1.96.2',
    platform: 'win32',
    arch: 'x64',
  });

  assert.match(prefill.subject, /Muse Code Panel 3\.0\.0/);
  assert.match(prefill.body, /Extension version: 3\.0\.0/);
  assert.match(prefill.body, /CLI version: 1\.5\.1 from/);
  assert.match(prefill.body, /VS Code version: 1\.96\.2/);
  assert.match(prefill.body, /OS: win32 x64/);

  for (const text of [prefill.subject, prefill.body]) {
    assert.doesNotMatch(text, /[A-Za-z]:\\/);
    assert.doesNotMatch(text, /\\\\/);
    assert.doesNotMatch(text, /\/Users\//);
    assert.doesNotMatch(text, /\/home\//);
    assert.doesNotMatch(text, /AppData/i);
    assert.doesNotMatch(text, /account/i);
    assert.doesNotMatch(text, /meta-user-123/);
    assert.doesNotMatch(text, /acct/);
  }

  const issue = githubIssueUrl(prefill);
  const mail = mailtoUrl(prefill);
  const issueDecoded = decodeURIComponent(issue);
  const mailDecoded = decodeURIComponent(mail);

  assert.ok(issue.startsWith(`${identity.issues}/new?`));
  assert.ok(mail.startsWith(`mailto:${encodeURIComponent(identity.email)}?`));
  assert.doesNotMatch(issueDecoded, /[A-Za-z]:\\/);
  assert.doesNotMatch(mailDecoded, /[A-Za-z]:\\/);
  assert.doesNotMatch(issueDecoded, /account/i);
  assert.doesNotMatch(mailDecoded, /account/i);
  assert.doesNotMatch(issueDecoded, /C:\\Projects/i);
  assert.doesNotMatch(mailDecoded, /C:\\Projects/i);
});

test('sanitizeVersionLine drops paths, emails and account labels', () => {
  assert.equal(sanitizeVersionLine('1.5.1'), '1.5.1');
  assert.equal(
    sanitizeVersionLine('muse 1.5.1\nsecond line'),
    'muse 1.5.1'
  );
  assert.equal(
    sanitizeVersionLine('1.5.1 /Users/someone/.local/bin/muse'),
    '1.5.1'
  );
  assert.equal(
    sanitizeVersionLine('cli  /home/someone/muse  user@host.example'),
    'cli'
  );
  assert.equal(sanitizeVersionLine(''), 'unavailable');
  assert.equal(sanitizeVersionLine(null), 'unavailable');
});
