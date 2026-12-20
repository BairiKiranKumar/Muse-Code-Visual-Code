import type { ExtensionMessage, PanelMessage } from './protocol';

export function parseExtensionMessage(
  msg: unknown,
  log?: (text: string) => void,
): ExtensionMessage | null;

export function parsePanelMessage(
  msg: unknown,
  log?: (text: string) => void,
): PanelMessage | null;

export const PANEL_TYPES: Set<string>;
export const EXTENSION_TYPES: Set<string>;