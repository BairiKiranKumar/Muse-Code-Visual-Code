'use strict';
/// <reference path="./manager.d.ts" />
const path = require('path');
const { ReviewServer } = require('../review/review-server');
const { CheckpointStore } = require('../security/checkpoints');
const reviewSetup = require('./review-setup');
const trust = require('./trust');
const processApi = require('./process');
const usageApi = require('./usage');
const connectionApi = require('./connection');
const authApi = require('./auth');

class HostManager {
  constructor(context, output) {
    this.context = context;
    this.output = output;
    this.client = null;
    this.spawning = null;
    this.trusted = false;
    this.trustPendingRoot = '';
    this.sandboxMissing = false;
    this.usage = null;
    this.usageFetch = null;
    this.usageRefreshDone = false;
    this.usageLoadReason = '';
    this.usageRememberedAt = 0;
    this.accountHash = '';
    this.controllers = new Set();
    this.owners = new Map();
    this.lastConnectFailure = 0;
    this.connectError = null;
    this.ide = null;
    this.connectionState = 'starting';
    this.connectionDetail = {};
    this.reconnectAttempt = 0;
    this.lastHealthyAt = 0;
    this.cliVersion = '';
    this.startupTask = null;
    this.authLoginPending = false;
    this.loginWaiter = null;
    this.loginWaiterResolve = null;
    this.loginWaiterCleanup = null;
    this.userShellCapable = false;
    this.mcpListCapable = false;
    this.sideChatCapable = false;

    const storage = context.globalStorageUri.fsPath;
    this.hookDir = path.join(storage, 'review');
    this.checkpoints = new CheckpointStore(path.join(storage, 'checkpoints'));
    this.reviewServer = new ReviewServer(this.hookDir, (payload, signal) => reviewSetup.routeReview.call(this, payload, signal));
    this.reviewState = 'off';
    this.reviewError = '';
    this.reviewSetup = null;
  }

  get consent() { return this.context.globalState.get('museCode.reviewConsent') || ''; }

  register(controller) { this.controllers.add(controller); }
  unregister(controller) { this.controllers.delete(controller); }
  broadcast(message) { for (const c of this.controllers) c.post(message); }
  broadcastStatus() { for (const c of this.controllers) this.postStatusIfVisible(c); }
  broadcastEnv() { for (const c of this.controllers) this.postEnvIfVisible(c); }
  postStatusIfVisible(controller) {
    if (!this.controllerVisible(controller)) return;
    controller.postStatus();
  }
  postEnvIfVisible(controller) {
    if (!this.controllerVisible(controller)) return;
    controller.postEnv();
  }
  controllerVisible(controller) {
    if (!controller || !controller.container) return Boolean(controller && controller.webview);
    if (controller.isTab) return controller.container.active;
    return controller.container.visible;
  }
}

Object.assign(
  HostManager.prototype,
  reviewSetup,
  trust,
  processApi,
  usageApi,
  connectionApi,
  authApi,
);

module.exports = { HostManager };