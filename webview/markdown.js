'use strict';
/**
 * A small Markdown renderer for chat messages. All input is HTML-escaped before
 * any markup is added, and links become buttons the host validates.
 */
(function () {
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function link(label, target) {
    if (/^https:\/\//i.test(target)) {
      return `<button type="button" class="linklike" data-action="openUrl" data-url="${target}">${label}</button>`;
    }
    if (/^[a-z][a-z0-9+.-]+:/i.test(target)) return `${label} (${target})`;
    const at = /^(.*?)(?:#L(\d+).*|:(\d+))?$/.exec(target);
    return `<button type="button" class="linklike" data-action="openFile" data-path="${at[1]}" data-line="${at[2] || at[3] || ''}">${label}</button>`;
  }

  function inline(raw) {
    const code = [];
    let text = esc(String(raw).replace(/\u0000/g, ''))
      .replace(/`([^`]+)`/g, (_, body) => `\u0000${code.push(body) - 1}\u0000`);
    text = text
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, target) => link(label, target))
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
    return text.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${code[Number(i)]}</code>`);
  }

  const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const isDivider = (line) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line || '');

  function prose(text) {
    const lines = text.split('\n');
    let html = '';
    let i = 0;
    const list = (pattern, tag) => {
      let items = '';
      while (i < lines.length && pattern.test(lines[i])) {
        let body = lines[i].replace(pattern, '');
        i += 1;
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*]|\d+\.)\s+/.test(lines[i])) body += ` ${lines[i++].trim()}`;
        items += `<li>${inline(body)}</li>`;
      }
      return `<${tag}>${items}</${tag}>`;
    };
    const special = /^\s*([-*]\s+|\d+\.\s+|#{1,6}\s+|>\s?|(-{3,}|\*{3,})\s*$)/;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { i += 1; continue; }
      const heading = /^\s*(#{1,6})\s+(.*)$/.exec(line);
      if (heading) {
        const level = Math.min(6, heading[1].length + 2);
        html += `<h${level}>${inline(heading[2])}</h${level}>`;
        i += 1;
      } else if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { html += '<hr>'; i += 1; }
      else if (/^\s*[-*]\s+/.test(line)) html += list(/^\s*[-*]\s+/, 'ul');
      else if (/^\s*\d+\.\s+/.test(line)) html += list(/^\s*\d+\.\s+/, 'ol');
      else if (/^\s*>\s?/.test(line)) {
        const quote = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ''));
        html += `<blockquote>${quote.map(inline).join('<br>')}</blockquote>`;
      } else if (line.includes('|') && isDivider(lines[i + 1])) {
        const head = cells(line);
        i += 2;
        let rows = '';
        while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
          rows += `<tr>${cells(lines[i++]).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`;
        }
        html += `<div class="table-wrap"><table><thead><tr>${head.map((c) => `<th scope="col">${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
      } else {
        const para = [line];
        i += 1;
        while (i < lines.length && lines[i].trim() && !special.test(lines[i])
          && !(lines[i].includes('|') && isDivider(lines[i + 1]))) para.push(lines[i++]);
        html += `<p>${para.map(inline).join('<br>')}</p>`;
      }
    }
    return html;
  }

  /** Splits a message into escaped prose HTML and fenced code, which the panel draws as components. */
  function blocks(source) {
    const parts = String(source || '').split(/^[ \t]*```([\w+#.-]*)[^\n]*\n?/m);
    // Fences alternate: prose, lang, code, (closing fence's lang), prose …
    const out = [];
    let inCode = false;
    let lang = '';
    for (let i = 0; i < parts.length; i += 2) {
      const body = parts[i] || '';
      if (inCode) out.push({ type: 'code', lang, code: body.replace(/\n$/, '') });
      else if (body.trim()) out.push({ type: 'html', html: prose(body) });
      lang = parts[i + 1] || '';
      inCode = !inCode;
    }
    return out;
  }

  const render = (source) => blocks(source).map((b) => (b.type === 'html' ? b.html
    : `<figure><figcaption>${esc(b.lang || 'code')}</figcaption><pre tabindex="0"><code>${esc(b.code)}</code></pre></figure>`)).join('');

  module.exports = { esc, render, blocks, inline };
})();
