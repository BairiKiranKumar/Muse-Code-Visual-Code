/**
 * `turn/start` and `turn/steer` submission and same-`commandId` replay (spec
 * 14990 FR-018 / T030 obligations (a) and (d), FR-79106-1; tdd SS3.1.1,
 * SS3.2, SS3.3, SS4.13).
 *
 * Split out of `session.ts` for the same reason `approval.ts` was: this is a
 * wire-shaping and idempotency concern, not a fold concern, and `Session` was
 * already the package's largest module.
 *
 * It holds the ONE piece of state `PendingCommandSet` deliberately cannot: the
 * submitted method and params per `commandId`. The set stores the COMPOSER
 * input and is wire-blind by design (INV-001), so a replay — which must re-send
 * the SAME logical command, byte for byte, to be the sanctioned retry rather
 * than a double execution — needs the params to live on this side of that
 * boundary.
 */
import { MspError } from "../connection/connection.js";
/**
 * Every member forwarded to the wire. Composition alone does not stop drift —
 * the guard chain in `#params` is hand-listed — so a regenerated member fails
 * the BUILD here until it is forwarded.
 */
const TURN_START_FORWARDED = [
    "input",
    "displayText",
    "ifBusy",
    "reasoningEffort",
    // No "tokenBudget" (#45454): experimental-gated, and this SDK serves the
    // stable surface only.
    "workspaceRoots",
    // v1 stable member, forwarded like any other.
    "userShell",
];
/** Every `turn/steer` member forwarded; a regenerated member fails the build. */
const TURN_STEER_FORWARDED = ["input", "reasoningEffort"];
/**
 * A steer's ack carries no disposition, but it IS the steered admission SS4.13
 * names: the input is pending on the running turn's steer queue, so the entry
 * holds like a `turn/start` acked `"steered"` (the acked-steer join arm).
 */
const STEERED = "steered";
/**
 * An `MspError` as the pending set reads it (SS4.13's settlement test).
 *
 * `undefined` for anything that is NOT a server-authored MSP error — a
 * `ProtocolError`, a dead transport — because those admit nothing AND prove
 * nothing about the intake, so the entry must HOLD rather than be judged.
 */
export function commandErrorResponse(error) {
    if (!(error instanceof MspError))
        return undefined;
    const reason = error.data["reason"];
    return {
        code: error.code,
        kind: error.kind,
        ...(typeof reason === "string" ? { reason } : {}),
    };
}
export class TurnSubmitter {
    #sessionId;
    #connection;
    #pending;
    /** See the module doc. Pruned on retirement, so it tracks the pending set. */
    #memory = new Map();
    constructor(sessionId, connection, pending) {
        this.#sessionId = sessionId;
        this.#connection = connection;
        this.#pending = pending;
    }
    get wired() {
        return this.#connection !== undefined;
    }
    requireConnection(verb) {
        const connection = this.#connection;
        if (connection === undefined) {
            // A plain `Error`: calling a submit verb on a fold-only Session is API
            // misuse, not the foreign-frame STATE `MuseForeignSessionError` names.
            throw new Error(`${verb} needs a connection; this Session was constructed fold-only`);
        }
        return connection;
    }
    /** Submit a `turn/start` through the SS4.13 path (`#submitRecorded`). */
    async submit(options, anchorAfterItemId) {
        const connection = this.requireConnection("sendUserTurn");
        // Delegated, not re-implemented: the connection owns the single mint, so
        // INV-013's single-minter property survives this verb needing the id early.
        const commandId = connection.mintCommandId();
        const params = this.#params(commandId, options);
        const sent = await this.#submitRecorded(connection, commandId, { method: "turn/start", params }, options.composerInput, anchorAfterItemId);
        return sent.ack;
    }
    /**
     * Steer `turnId` (`turn/steer`, tdd SS3.3) through the same SS4.13 path as
     * `submit`: SS4.13's entry exists "from the moment it submits `turn/start`
     * (or `turn/steer`)", and the steer's `userMessage` echoes its `commandId`,
     * so materialization, rejection and reconnect replay all ride the set.
     */
    async steer(turnId, options, anchorAfterItemId) {
        const connection = this.requireConnection("steer");
        const commandId = connection.mintCommandId();
        const params = {
            commandId,
            expectedTurnId: turnId,
            input: options.input,
            sessionId: this.#sessionId,
        };
        if (options.reasoningEffort != null)
            params.reasoningEffort = options.reasoningEffort;
        const sent = await this.#submitRecorded(connection, commandId, { method: "turn/steer", params }, options.composerInput, anchorAfterItemId);
        return sent.result;
    }
    /**
     * Record the optimistic SS4.13 entry, then send.
     *
     * The ORDER is the point. An entry created only on the ack is invisible for
     * exactly the window it exists to cover — between the user pressing enter and
     * the host answering — and `anchorAfterItemId` is fixed here, at submission
     * time, because SS4.13's insertion point may never be relocated by events
     * that fold in afterwards.
     */
    async #submitRecorded(connection, commandId, remembered, input, anchorAfterItemId) {
        const displayText = remembered.method === "turn/start" ? remembered.params.displayText : undefined;
        this.#pending.submitted({
            anchorAfterItemId,
            commandId,
            input,
            ...(displayText === undefined ? {} : { displayText }),
        });
        this.#memory.set(commandId, remembered);
        try {
            const sent = await this.#send(connection, remembered, commandId);
            this.#pending.acked(commandId, sent.ack);
            return sent;
        }
        catch (error) {
            const response = commandErrorResponse(error);
            // Only a durable -32030 settles; every other error admitted nothing and
            // the entry HOLDS for the caller's same-commandId retry (SS4.13).
            if (response !== undefined) {
                const settled = this.#pending.ackErrored(commandId, response);
                if (settled !== "held")
                    this.forgetRetired([settled]);
            }
            // Rethrown, deliberately: the caller who submitted still holds its own
            // input, so this path needs no second retirement channel.
            throw error;
        }
    }
    /**
     * Re-send one remembered submission under its ORIGINAL `commandId`
     * (SS3.1.1 — always safe, and the only re-send that is not a double
     * execution).
     *
     * `undefined` means "no answer this set can act on": either this session
     * never authored the command (a caller-seeded entry), or the failure was a
     * transport/protocol one, which proves nothing about the intake.
     */
    async replay(commandId) {
        const remembered = this.#memory.get(commandId);
        if (remembered === undefined)
            return undefined;
        const connection = this.requireConnection(`${remembered.method} replay`);
        try {
            return { ack: (await this.#send(connection, remembered, commandId)).ack, kind: "ack" };
        }
        catch (error) {
            const response = commandErrorResponse(error);
            if (response === undefined)
                return undefined;
            return { error: response, kind: "error" };
        }
    }
    /** Replay one entry and feed the answer back through the live SS4.13 rules. */
    async driveReplay(commandId, into) {
        const answer = await this.replay(commandId);
        if (answer === undefined)
            return;
        const settled = this.#pending.replayAnswered(commandId, answer);
        if (settled !== "held")
            into.push(settled);
    }
    /** Drop the replay memory for retired entries so it tracks the pending set. */
    forgetRetired(retirements) {
        for (const retirement of retirements)
            this.#memory.delete(retirement.commandId);
    }
    async #send(connection, remembered, commandId) {
        const result = await connection.command(remembered.method, remembered.params, { commandId });
        // `turnId` comes from the ACK and never from the `commandId`: SS3.2 makes
        // the ack authoritative, and a queued submit's turn may already exist.
        if (remembered.method === "turn/steer") {
            const steered = result;
            return { ack: { disposition: STEERED, turnId: steered.turnId }, result };
        }
        const started = result;
        return { ack: { disposition: started.disposition, turnId: started.turnId }, result };
    }
    /**
     * OPTIONAL MEANS OMITTED, NEVER `null` (tdd SS1.2), and the guards are LOOSE
     * (`!= null`) for the same reason `MuseClient`'s are: the types bind only
     * strict TypeScript consumers, and a plain-JS caller reaching the built
     * `dist` can pass an explicit `null` a `!== undefined` guard would forward.
     */
    #params(commandId, options) {
        const params = {
            commandId,
            input: options.input,
            sessionId: this.#sessionId,
        };
        if (options.displayText != null)
            params.displayText = options.displayText;
        if (options.ifBusy != null)
            params.ifBusy = options.ifBusy;
        if (options.reasoningEffort != null)
            params.reasoningEffort = options.reasoningEffort;
        // No tokenBudget forward (#45454): experimental-gated, stable SDK omits it.
        if (options.workspaceRoots != null)
            params.workspaceRoots = options.workspaceRoots;
        if (options.userShell != null)
            params.userShell = options.userShell;
        return params;
    }
}
