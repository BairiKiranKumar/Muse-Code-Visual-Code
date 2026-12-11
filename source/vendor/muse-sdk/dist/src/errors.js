/**
 * Typed errors shared by the stores and the facade.
 *
 * They live here rather than in `facade/` because the stores throw them too,
 * and a store importing from the facade would invert the layering. Typed
 * rather than bare `Error` because each names a STATE an embedder must branch
 * on; the only alternative is matching message text, which silently turns
 * those strings into the package's contract.
 */
/**
 * The session was discarded after an ephemeral host's abnormal death, and the
 * operation attempted would either resurrect it or replay against a new host
 * (tdd SS2.13.3b, SS3.1.3).
 */
export class MuseSessionDiscardedError extends Error {
    constructor(message) {
        super(message);
        this.name = "MuseSessionDiscardedError";
    }
}
/** An event whose `sessionId` names a different session than the one folding it. */
export class MuseForeignSessionError extends Error {
    constructor(message) {
        super(message);
        this.name = "MuseForeignSessionError";
    }
}
/**
 * A gap the client could not fill (spec 14990 FR-020, tdd SS4.8).
 *
 * REPORTED to `Session.onGapError`, never thrown: the fill is driven from a
 * notification, so a throw would escape into the consumer's pump with nothing
 * to catch it. Typed rather than a bare `Error` because the hole it names is a
 * STATE a consumer must branch on — the fold stays not-current until a later
 * recovery, and `(after, next)` names exactly what is missing. Reporting it is
 * what makes the hole loud instead of silent, which is the half of FR-020 the
 * fill itself cannot deliver.
 */
export class MuseGapFillError extends Error {
    reason;
    /** The gap's own bounds, verbatim and opaque (tdd SS4.1). */
    after;
    next;
    constructor(reason, after, next, cause) {
        super(`view/gap (${after}, ${next}) could not be filled: ${reason}`, { cause });
        this.name = "MuseGapFillError";
        this.reason = reason;
        this.after = after;
        this.next = next;
    }
}
/**
 * A required session-start permission-profile selection the client could not
 * prove applied (TEST-42624-10, amendment 42624 § Compatibility): the start
 * result carried no `permissionState`, and the `session/read` read-back
 * served a different profile — or none at all. Never a silent default: the
 * session stays open and the caller decides (set/retry or close) via
 * `sessionId`, with no auto-close and no auto-set.
 */
export class PermissionProfileNotApplied extends Error {
    /** The profile id the caller required. */
    requested;
    /** The committed profile id the read-back served, or null when unknown. */
    served;
    /** The open session, so the caller can set, retry, or close it. */
    sessionId;
    constructor(requested, served, sessionId) {
        super(`required permissionProfile ${JSON.stringify(requested)} was not applied:` +
            ` the committed selection is ${served === null ? "unknown" : JSON.stringify(served)}` +
            ` (session ${sessionId})`);
        this.name = "PermissionProfileNotApplied";
        this.requested = requested;
        this.served = served;
        this.sessionId = sessionId;
    }
}
/** The developer-docs compatibility page the host-discovery error cites. */
export const COMPATIBILITY_PAGE_URL = "https://meta-models.github.io/muse-code-sdk/latest/compatibility/";
/**
 * No host binary was given and no executable `muse` is on `PATH` (FR-79107-1).
 * Raised by `MuseClient.spawn` before any process is started. The package does
 * not bundle a host; install Muse Code or pass `museBin`.
 */
export class MuseHostDiscoveryError extends Error {
    /** The spawn option that names an explicit host path. */
    parameter = "museBin";
    /** The page listing the host versions this SDK supports. */
    compatibilityUrl = COMPATIBILITY_PAGE_URL;
    constructor() {
        super("no muse host found: pass museBin=<path to a muse binary> or put `muse` on PATH. " +
            "The package does not bundle a host; supported host versions are listed on the " +
            `compatibility page's TypeScript row: ${COMPATIBILITY_PAGE_URL}`);
        this.name = "MuseHostDiscoveryError";
    }
}
/**
 * `MuseClient.command` or `MuseClient.request` was asked to send a method
 * whose state the facade owns (FR-79107-2). Sending it raw would bypass that
 * state, so it is refused before anything is written; use the facade verb
 * instead.
 */
export class MuseFacadeOwnedMethodError extends Error {
    /** The refused wire method. */
    method;
    constructor(method) {
        super(`${method} is sent by the facade itself and cannot go through ` +
            "MuseClient.command or MuseClient.request; use the facade verb that owns it");
        this.name = "MuseFacadeOwnedMethodError";
        this.method = method;
    }
}
/**
 * A session open asked for something the host did not grant on this
 * connection (FR-79107-3): today, per-session MCP servers (`config.mcpServers`)
 * without the `sessionMcp` capability. Refused before anything is sent; the
 * client stays usable, and an open without that request still goes through.
 */
export class MuseCapabilityNotGrantedError extends Error {
    /** The capability the request needs. */
    capability;
    /** The wire method that was refused. */
    method;
    constructor(capability, method, reason) {
        super(`${method} was not sent: ${reason}`);
        this.name = "MuseCapabilityNotGrantedError";
        this.capability = capability;
        this.method = method;
    }
}
