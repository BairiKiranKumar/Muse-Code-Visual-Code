import type * as vscode from 'vscode';

export class ChatController {
  constructor(context: vscode.ExtensionContext, host: unknown, opts?: { isTab?: boolean; prefill?: string; workspaceFolder?: string });
  chatRoot: string;
  webview: vscode.Webview | null;
  container: vscode.WebviewView | vscode.WebviewPanel | null;
  sessionId: string;
  attachWebview(webview: vscode.Webview, container: vscode.WebviewView | vscode.WebviewPanel): void;
  dispose(): void;
  post(message: unknown): void;
  postStatus(extra?: object): void;
  postEnv(): void;
  reveal(prefill?: string): Promise<void>;
  ensureSession(force?: boolean): Promise<unknown>;
  connectFailed(err: unknown): void;
  hostClosed(): void;
  newSession(): Promise<void>;
  newChat(): Promise<void>;
  stop(): Promise<void>;
  compact(): Promise<void>;
  showHistory(): Promise<void>;
  reviewEdit(payload: unknown, signal: AbortSignal): Promise<unknown>;
  decide(reviewId: string, decision: string, feedback?: string): Promise<void>;
}

export const documentProvider: vscode.TextDocumentContentProvider;
export function editorSelectionRef(editor: vscode.TextEditor | undefined, chatRoot?: string): string;
export const REVIEW_SCHEME: string;