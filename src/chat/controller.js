'use strict';
/** One chat (sidebar or editor tab): composes session, modes, review and webview mixins. */
const modesApi = require('./modes');
const session = require('./session');
const events = require('./events');
const review = require('./review');
const messages = require('./messages');
const rewind = require('./rewind');
const turnSummary = require('./turn-summary');
const shellGate = require('./shell-gate');
const history = require('./history');
const attachments = require('./attachments');
const webview = require('./webview');
const userShell = require('./user-shell');
const mcpServers = require('./mcp-servers');
const exportChat = require('./export-chat');
const sideQuestion = require('./side-question');
const reviewAll = require('./review-all');
const {
  documentProvider, editorSelectionRef, REVIEW_SCHEME, PROFILES, sanitizeItem,
} = require('./shared');

class ChatController {
  constructor(context, host, opts = {}) {
    this.context = context;
    this.host = host;
    this.isTab = Boolean(opts.isTab);
    this.webview = null;
    this.container = null;
    this.session = null;
    this.sessionId = this.isTab ? '' : (context.workspaceState.get('museCode.mspSessionId') || '');
    this.mode = this.savedMode(this.sessionId);
    this.allowEdits = false;
    this.running = false;
    this.currentTurn = null;
    this.eventsAbort = null;
    this.connecting = null;
    this.contextUsage = null;
    this.title = '';
    this.lastNotice = { text: '', at: 0 };
    this.webviewReady = false;
    this.childSessions = new Set();
    this.todos = [];
    this.todoSummarySent = '';
    this.history = { items: [], state: {} };
    this.pendingPrefill = opts.prefill || '';
    this.pendingImages = [];
    this.models = [];
    this.skills = [];
    this.approvals = new Map();
    this.reviews = new Map();
    this.reviewChain = Promise.resolve();
    this.reviewSeq = 0;
    this.stopped = false;
    this.reviewed = new Map();
    this.checkedCalls = new Set();
    this.files = { at: 0, list: [] };
    this.confirmedMode = this.mode;
    this.hostMode = null;
    this.modeBusy = false;
    this.shellGates = new Map();
    this.messageQueue = [];
    this.turnHadShell = false;
    this.mcpSupported = false;
    this.showArchivedChats = false;
    this.chatRoot = opts.workspaceFolder || '';
    this.approvalHandler = modesApi.approvalHandler.bind(this);
    host.register(this);
  }
}

const { approvalHandler, ...modes } = modesApi;
Object.assign(
  ChatController.prototype,
  modes,
  session,
  events,
  review,
  messages,
  rewind,
  turnSummary,
  shellGate,
  history,
  attachments,
  webview,
  userShell,
  mcpServers,
  exportChat,
  sideQuestion,
  reviewAll,
);

module.exports = {
  ChatController, documentProvider, sanitizeItem, editorSelectionRef, REVIEW_SCHEME, PROFILES,
};