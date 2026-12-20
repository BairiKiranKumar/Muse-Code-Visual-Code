'use strict';
/** Run by VS Code after the extension is removed: take the review hook out of Muse's settings. */
const hooks = require('./src/security/hooks');

try {
  hooks.uninstallHook({ file: hooks.settingsPath(), dir: 'muse-local.muse-code' });
} catch (err) {
  console.error(`Muse Code: could not remove the review hook: ${err.message}`);
}
