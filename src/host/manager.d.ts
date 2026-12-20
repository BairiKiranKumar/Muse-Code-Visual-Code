export class HostManager {
  constructor(context: import('vscode').ExtensionContext, output: { appendLine(text: string): void });
  routeReview(payload: unknown, signal: AbortSignal): Promise<unknown>;
  enableReview(): Promise<boolean>;
  restart(): Promise<void>;
  close(): Promise<void>;
  setUpReview(): Promise<string>;
  controllers: Set<unknown>;
  owners: Map<string, unknown>;
  active?: unknown;
  client: unknown;
  usage: unknown;
  reviewState: string;
  reviewError: string;
  consent: string;
  sandboxMissing: boolean;
  output: { appendLine(text: string): void };
  context: import('vscode').ExtensionContext;
  checkpoints: unknown;
  hookDir: string;
  lastConnectFailure: number;
  openTab?: (prefill?: string) => Promise<unknown>;
  openTerminal?: (command?: string) => void;
  onUsage?: () => void;
  broadcast(message: unknown): void;
  broadcastStatus(): void;
  broadcastEnv(): void;
}