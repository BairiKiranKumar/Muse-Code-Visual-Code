'use strict';
/**
 * Read-only MCP server (streamable HTTP) that lets Muse ask the editor for
 * diagnostics, the selection and open files. Loopback only, per-run token,
 * no browser origins. Muse connects to it only in a trusted folder.
 */
const crypto = require('crypto');
const http = require('http');
const { tokensEqual } = require('../security/tokens');

const NO_ARGS = { type: 'object', properties: {} };
const TOOLS = [
  { name: 'getDiagnostics', description: 'Errors and warnings VS Code currently reports. Optional `path` limits it to one workspace file.', inputSchema: { type: 'object', properties: { path: { type: 'string' } } } },
  { name: 'getSelection', description: 'The file and text currently selected in the editor.', inputSchema: NO_ARGS },
  { name: 'getOpenEditors', description: 'Files currently open in editor tabs.', inputSchema: NO_ARGS },
];

function startIdeTools(handlers) {
  const token = crypto.randomBytes(32).toString('hex');
  let port = 0;

  const rpc = async (message) => {
    const { id, method, params } = message;
    if (id === undefined) return null;
    const ok = (result) => ({ jsonrpc: '2.0', id, result });
    if (method === 'initialize') {
      return ok({ protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'vscode-ide', version: '1' } });
    }
    if (method === 'ping') return ok({});
    if (method === 'tools/list') return ok({ tools: TOOLS });
    if (method === 'tools/call') {
      const handler = handlers[params && params.name];
      if (!handler || !TOOLS.some((t) => t.name === params.name)) {
        return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Unknown tool' } };
      }
      try {
        return ok({ content: [{ type: 'text', text: String(await handler(params.arguments || {})) }] });
      } catch (err) {
        return ok({ isError: true, content: [{ type: 'text', text: err.message }] });
      }
    }
    return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } };
  };

  const server = http.createServer((req, res) => {
    const end = (status, body) => {
      res.writeHead(status, body ? { 'content-type': 'application/json' } : {});
      res.end(body ? JSON.stringify(body) : undefined);
    };
    if (req.headers.origin || req.headers.host !== `127.0.0.1:${port}`
      || !tokensEqual(String(req.headers.authorization || ''), `Bearer ${token}`)) { end(403); return; }
    if (req.method !== 'POST' || req.url !== '/mcp') { end(405); return; }
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 1024 * 1024) req.destroy(); });
    req.on('end', async () => {
      let message;
      try { message = JSON.parse(body); } catch { end(400); return; }
      const reply = await rpc(message);
      if (reply) end(200, reply);
      else end(202);
    });
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}/mcp`,
        token,
        close: () => { server.closeAllConnections(); server.close(); },
      });
    });
  });
}

module.exports = { startIdeTools, TOOLS };
