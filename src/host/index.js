'use strict';
const { HostManager } = require('./manager');
const configApi = require('./config');

module.exports = { HostManager, ...configApi };