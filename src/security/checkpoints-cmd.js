'use strict';
const vscode = require('vscode');

async function deleteCheckpoints(host) {
  const choice = await vscode.window.showWarningMessage(
    'Delete all file checkpoints Muse Code saved for rewind?',
    'Delete Checkpoints',
  );
  if (choice !== 'Delete Checkpoints') return;
  host.checkpoints.deleteAll();
  vscode.window.showInformationMessage('Muse Code checkpoints were deleted.');
}

module.exports = { deleteCheckpoints };