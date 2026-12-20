'use strict';

function itemToMarkdown(item) {
  if (!item) return '';
  switch (item.kind) {
    case 'userMessage':
      return `### You\n\n${item.displayText || item.text || ''}\n`;
    case 'agentMessage':
      return `### Muse\n\n${item.text || ''}\n`;
    case 'toolCall': {
      const summary = item.toolSummary || item.tool || 'tool';
      const out = item.visibleOutput || '';
      return `### Tool: ${summary}\n\n${out ? `\`\`\`\n${out}\n\`\`\`\n` : ''}`;
    }
    case 'userShell': {
      const out = item.visibleOutput || '';
      return `### Shell\n\n\`! ${item.commandText || ''}\`\n\n${out ? `\`\`\`\n${out}\n\`\`\`\n` : ''}`;
    }
    default:
      return item.text ? `${item.text}\n` : '';
  }
}

function transcriptMarkdown(controller) {
  const lines = [`# ${controller.title || 'Muse chat'}`, '', `Session: ${controller.sessionId || 'unknown'}`, ''];
  for (const item of controller.allItems()) {
    const text = itemToMarkdown(item);
    if (text) lines.push(text);
  }
  return `${lines.join('\n').trim()}\n`;
}

module.exports = { itemToMarkdown, transcriptMarkdown };