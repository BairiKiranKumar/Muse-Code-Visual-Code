'use strict';
/** Muse Code: Send Feedback — versions only, never chat, paths or account names. */
const identity = require('./identity.json');

const PATH_TOKEN = /(?:[A-Za-z]:\\|\\\\|~\/|~\\|\/(?:Users|home|root|var|tmp|opt|usr)\/)\S+/g;
const EMAIL_TOKEN = /\b[\w.+-]+@[\w.-]+\.\w+\b/g;
const ACCOUNT_TOKEN = /\baccounts?\s*[:#]?\s*[\w.@+-]+/gi;

/**
 * First line of `muse --version` output, with paths, emails and account labels removed.
 * @param {unknown} text
 * @returns {string}
 */
function sanitizeVersionLine(text) {
  let line = String(text == null ? '' : text).trim().split(/\r?\n/)[0];
  line = line.replace(PATH_TOKEN, ' ');
  line = line.replace(EMAIL_TOKEN, ' ');
  line = line.replace(ACCOUNT_TOKEN, ' ');
  line = line.replace(/\(\s*\)/g, ' ').replace(/\[\s*\]/g, ' ');
  line = line.replace(/\s+/g, ' ').trim();
  return line || 'unavailable';
}

/**
 * @param {{ extensionVersion: string, cliVersion: string, vscodeVersion: string, platform: string, arch: string }} info
 */
function buildFeedbackPrefill(info) {
  const extensionVersion = sanitizeVersionLine(info && info.extensionVersion);
  const cliVersion = sanitizeVersionLine(info && info.cliVersion);
  const vscodeVersion = sanitizeVersionLine(info && info.vscodeVersion);
  const platform = sanitizeVersionLine(info && info.platform);
  const arch = sanitizeVersionLine(info && info.arch);
  const body = [
    '## Environment',
    `Extension version: ${extensionVersion}`,
    `CLI version: ${cliVersion}`,
    `VS Code version: ${vscodeVersion}`,
    `OS: ${platform} ${arch}`,
    '',
    '## What happened',
    '',
    '',
    '## What I expected',
    '',
  ].join('\n');
  return {
    subject: `Feedback: Muse Code Panel ${extensionVersion}`,
    body,
  };
}

/** @param {{ subject: string, body: string }} prefill */
function githubIssueUrl(prefill) {
  const base = String(identity.issues).replace(/\/$/, '');
  const title = encodeURIComponent(prefill.subject);
  const body = encodeURIComponent(prefill.body);
  return `${base}/new?title=${title}&body=${body}`;
}

/** @param {{ subject: string, body: string }} prefill */
function mailtoUrl(prefill) {
  const email = encodeURIComponent(String(identity.email));
  const subject = encodeURIComponent(prefill.subject);
  const body = encodeURIComponent(prefill.body);
  return `mailto:${email}?subject=${subject}&body=${body}`;
}

const FEEDBACK_CHOICES = [
  { label: 'Open a GitHub issue', id: 'github' },
  { label: 'Send an email', id: 'email' },
];

/**
 * Quick pick: GitHub issue or email. Both prefilled with versions only.
 * vscode is required lazily so unit tests can load this module without the editor.
 * @param {import('vscode').ExtensionContext} context
 */
async function sendFeedback(context) {
  const vscode = require('vscode');
  const cli = require('../host/cli');
  const { executable, workspaceRoot } = require('../host/config');

  const pkg = context && context.extension && context.extension.packageJSON;
  const extensionVersion = pkg && pkg.version ? String(pkg.version) : 'unknown';
  let cliVersion = 'unavailable';
  try {
    const result = await cli.runCapture(executable(), ['--version'], workspaceRoot());
    if (result && result.code === 0) {
      cliVersion = sanitizeVersionLine(result.stdout || result.stderr);
    }
  } catch {
    cliVersion = 'unavailable';
  }

  const prefill = buildFeedbackPrefill({
    extensionVersion,
    cliVersion,
    vscodeVersion: vscode.version,
    platform: process.platform,
    arch: process.arch,
  });

  const pick = await vscode.window.showQuickPick(FEEDBACK_CHOICES, {
    title: 'Send Feedback',
    placeHolder: 'Choose how to send feedback',
  });
  if (!pick) return;
  const url = pick.id === 'github' ? githubIssueUrl(prefill) : mailtoUrl(prefill);
  await vscode.env.openExternal(vscode.Uri.parse(url));
}

module.exports = {
  sanitizeVersionLine,
  buildFeedbackPrefill,
  githubIssueUrl,
  mailtoUrl,
  FEEDBACK_CHOICES,
  sendFeedback,
};
