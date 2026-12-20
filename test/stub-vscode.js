'use strict';
const Module = require('module');
const orig = Module.prototype.require;
Module.prototype.require = function stubVscode(id) {
  if (id === 'vscode') {
    return {
      workspace: {
        isTrusted: true,
        workspaceFolders: [{ uri: { fsPath: process.cwd() } }],
        getConfiguration: () => ({ get: () => undefined, update: async () => {} }),
        asRelativePath: (u) => String(u),
      },
      window: {
        activeTextEditor: undefined,
        showWarningMessage: async () => undefined,
        showInformationMessage: async () => undefined,
        tabGroups: { all: [] },
      },
      Uri: {
        file: (p) => ({ fsPath: p, scheme: 'file', toString: () => p }),
        from: (p) => ({ fsPath: p.path, scheme: p.scheme, path: p.path }),
      },
      ConfigurationTarget: { Global: 1 },
      EventEmitter: class { onDidChange = { event: () => () => {} }; fire() {} },
    };
  }
  return orig.apply(this, arguments);
};