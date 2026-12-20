'use strict';
const cli = require('../host/cli');
const { executable, workspaceRoot } = require('../host/config');
const { isMethodUnavailable } = require('../host/auth');
const { REQUEST_MS } = require('../host/connection');

function mapMspRow(row) {
  const oauth = row.oauth || {};
  return {
    name: row.name,
    transport: row.transport || '',
    source: row.source || '',
    oauthState: oauth.state || oauth.status || String(oauth),
    needsLogin: /need|required|pending|unauth/i.test(String(oauth.state || oauth.status || oauth)),
  };
}

function mapCliRow(row) {
  return {
    name: row.name || row.server || '',
    transport: row.transport || row.type || '',
    source: row.scope || '',
    oauthState: row.oauth || row.auth || '',
    needsLogin: Boolean(row.needsAuth || row.needsLogin),
  };
}

async function refreshMcp() {
  const client = this.host.client;
  if (client) {
    try {
      const result = await client.request('mcpServer/list', this.sessionId ? { sessionId: this.sessionId } : {});
      const rows = result.servers || result.rows || [];
      this.mcpSupported = true;
      this.post({ type: 'mcpServers', servers: rows.map(mapMspRow) });
      return;
    } catch (err) {
      if (!isMethodUnavailable(err)) this.host.output.appendLine(`mcpServer/list: ${err.message}`);
    }
  }
  const exe = executable();
  const captured = await cli.runCapture(exe, ['mcp', 'list', '--json'], workspaceRoot(), REQUEST_MS);
  if (captured.code !== 0) {
    this.mcpSupported = false;
    this.post({ type: 'mcpServers', servers: [], supported: false });
    return;
  }
  let parsed;
  try { parsed = JSON.parse((captured.stdout || '').trim() || '{}'); } catch {
    this.mcpSupported = false;
    this.post({ type: 'mcpServers', servers: [], supported: false });
    return;
  }
  const rows = parsed.servers || parsed;
  if (!Array.isArray(rows)) {
    this.mcpSupported = false;
    this.post({ type: 'mcpServers', servers: [], supported: false });
    return;
  }
  this.mcpSupported = true;
  this.post({ type: 'mcpServers', servers: rows.map(mapCliRow) });
}

async function mcpLogin(serverName) {
  const name = String(serverName || '').trim();
  if (!name) return;
  const client = this.host.client;
  if (client) {
    try {
      const result = await client.request('mcpServer/oauthLogin', { server: name });
      const url = result && (result.verificationUrl || result.authorizationUrl);
      if (url) {
        const { isHttpsUrl } = require('../host/auth');
        if (isHttpsUrl(url)) {
          const vsc = require('vscode');
          await vsc.env.openExternal(vsc.Uri.parse(url));
        }
      }
      this.notice(`Sign-in started for MCP server ${name}.`);
      await this.refreshMcp();
      return;
    } catch (err) {
      if (!isMethodUnavailable(err)) {
        this.notice(`MCP sign-in failed: ${err.message}`, true);
        return;
      }
    }
  }
  this.host.openTerminal(`mcp login ${name}`);
}

module.exports = { refreshMcp, mcpLogin };