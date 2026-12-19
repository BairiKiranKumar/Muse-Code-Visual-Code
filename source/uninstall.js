'use strict';
/** Run by VS Code after the extension is removed: take the review hook out of Muse's settings. */
const hooks = require('./lib/hooks');

try {
  hooks.uninstallHook({ file: hooks.settingsPath(), dir: 'muse-local.muse-code-mono' });
} catch (err) {
  console.error(`Muse Code MONO: could not remove the review hook: ${err.message}`);
}
