/** Typed protocol between the Muse Code panel and the extension host. */

export type PanelMessageType =
  | 'ready' | 'send' | 'stop' | 'newSession' | 'openInTab' | 'setMode' | 'reviewDecision' | 'showDiff'
  | 'editDiff' | 'planDecision' | 'rewind' | 'bannerAction' | 'spawnSubagent' | 'compact' | 'fork' | 'resume'
  | 'rename' | 'loadSessions' | 'setModel' | 'setEffort' | 'refreshUsage' | 'refreshTasks' | 'refreshSkills'
  | 'queryFiles' | 'openTerminal' | 'checkSetup' | 'installCli' | 'login' | 'logout' | 'recheck' | 'toggleContext'
  | 'approvalChoice' | 'answerQuestion' | 'subagentControl' | 'taskStop' | 'attachFile' | 'attachImage'
  | 'pasteImage' | 'removeImage'   | 'openFile' | 'viewPatch' | 'viewOutput' | 'openSettings' | 'openExternal'
  | 'confirmAuto' | 'modeCardAction' | 'editQueued' | 'removeQueued' | 'retrySend' | 'shellGateDecision'
  | 'transcriptAction' | 'trustDecision' | 'connectionAction' | 'sendFeedback'
  | 'logout' | 'exportChat' | 'copyReply' | 'refreshMcp' | 'mcpLogin' | 'archiveSession' | 'setShowArchived'
  | 'askSideQuestion' | 'reviewAllChanges' | 'dismissSideAnswer';

export type ExtensionMessageType =
  | 'reset' | 'status' | 'env' | 'items' | 'item' | 'delta' | 'subagentStep' | 'subagentDelta' | 'approval'
  | 'approvalResolved' | 'review' | 'reviewResolved' | 'unreviewed' | 'question' | 'questionSettled'
  | 'turnEnded' | 'usage' | 'contextUsage' | 'tokenUsage' | 'todos' | 'models' | 'sessionSetting' | 'skills'
  | 'tasks' | 'history' | 'showPanel' | 'focusModel' | 'focusMode' | 'focusRewind' | 'focusComposer'
  | 'fileSuggestions' | 'images' | 'insertText' | 'prefill' | 'notice' | 'setupCard' | 'autoConfirm'
  | 'modeCard' | 'composerQueue' | 'turnSummary' | 'transcriptLine' | 'shellGate'
  | 'connection' | 'trustCard' | 'identity' | 'mcpServers' | 'sideAnswer';

export type PanelMessage = { type: PanelMessageType; [key: string]: unknown };
export type ExtensionMessage = { type: ExtensionMessageType; [key: string]: unknown };