'use strict';
const fmt = require('../shared/format');
const { executable, workspaceRoot, cleanTier } = require('./config');
const cli = require('./cli');

function setUsage(usage) {
    this.usage = usage;
    this.broadcast({ type: 'usage', rows: fmt.usageRows(usage), tier: cleanTier(usage && usage.tier) });
    if (this.onUsage) this.onUsage();
  
}

async function fetchCliUsage() {
    this.usageFetch = this.usageFetch || cli.runCapture(executable(), ['usage', '--json'], workspaceRoot(), 8000)
      .then((r) => (r.code === 0 ? fmt.parseCliUsage(r.stdout) : null))
      .finally(() => { this.usageFetch = null; });
    return this.usageFetch;
  
}

module.exports = {
  setUsage,
  fetchCliUsage,
};
