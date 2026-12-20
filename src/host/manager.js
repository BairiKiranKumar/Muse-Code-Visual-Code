'use strict';
const path = require('path');
const vscode = require('vscode');
const hooks = require('../security/hooks');
const { ReviewServer } = require('../review/review-server');
const { CheckpointStore } = require('../security/checkpoints');
const reviewSetup = require('./review-setup');
const trust = require('./trust');
const processApi = require('./process');
const usageApi = require('./usage');

class HostManager {
  constructor(context, output) {
    this.context = context;
    this.output = output;
    this.client = null;
    this.spawning = null;
    this.trusted = false;
    this.sandboxMissing = false;
    this.usage = null;
    this.usageFetch = null;
    this.controllers = new Set();
    this.owners = new Map();
    this.lastConnectFailure = 0;
    this.connectError = null;
    this.ide = null;

    const storage = context.globalStorageUri.fsPath;
    this.hookDir = path.join(storage, 'review');
    this.checkpoints = new CheckpointStore(path.join(storage, 'checkpoints'));
    this.reviewServer = new ReviewServer(this.hookDir, (payload, signal) => this.routeReview(payload, signal));
    this.reviewState = 'off';
    this.reviewError = '';
    this.reviewSetup = null;
  }

  get consent() { return this.context.globalState.get('museCode.reviewConsent') || ''; }

  register(controller) { this.controllers.add(controller); }
  unregister(controller) { this.controllers.delete(controller); }
  broadcast(message) { for (const c of this.controllers) c.post(message); }
  broadcastStatus() { for (const c of this.controllers) c.postStatus(); }
  broadcastEnv() { for (const c of this.controllers) c.postEnv(); }
}

Object.assign(
  HostManager.prototype,
  reviewSetup,
  trust,
  processApi,
  usageApi,
);

module.exports = { HostManager };