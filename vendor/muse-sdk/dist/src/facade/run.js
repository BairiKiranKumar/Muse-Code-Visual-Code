/**
 * `Session.run` — one call from a prompt to the turn's final answer (spec
 * 14990 FR-79108-1).
 *
 * Built only from facade verbs the session already has: `sendUserTurn`, the
 * turn-wait, `items()`, and `unqueue`/`cancel` for an abort; the abort's
 * unqueue goes through the session's internal `resendableUnqueue`, the same
 * control holding one `commandId` across resends. It holds no state
 * of its own and reaches the fold and the pending set only through those verbs
 * and the read-only pending view, so every SS4.13 rule keeps applying exactly
 * as it does for a hand-written `sendUserTurn` loop.
 */
import { defaultRetryDelay, MspError } from "../connection/connection.js";
import { COMMAND_REJECTED_KIND } from "../pending/pending-command-set.js";
import { resendableUnqueue } from "./session.js";
/** Bound to the generated vocabularies so a misspelling fails `tsc`. */
const TEXT = "text";
const AGENT_MESSAGE = "agentMessage";
const COMPLETED = "completed";
const COMMENTARY = "commentary";
const ACCEPTED = "accepted";
const QUEUED = "queued";
/** FR-77912-2's reason for a call the session runtime did not take: nothing was written. */
const RUNTIME_BUSY = "runtime_busy";
export async function runTurn(host, input, options = {}) {
    const { signal, ...submit } = options;
    // An already-aborted signal rejects with its reason before anything is sent
    // (the web-platform AbortSignal convention).
    signal?.throwIfAborted();
    const parts = typeof input === "string" ? [{ text: input, type: TEXT }] : [...input];
    // A refused submit rejects with its own error, aborted or not: no turn
    // exists for an abort to stop.
    const turn = await host.sendUserTurn({ ...submit, input: parts });
    const outcome = signal === undefined ? await turn.completed : await settleOrAbort(host, turn, signal);
    const items = [];
    // The turn has settled, so this replays the fold's items at their latest
    // revision and ends; it never waits.
    for await (const item of turn.items())
        items.push(item);
    return {
        finalText: finalAnswerText(items),
        items,
        outcome,
        turnId: turn.turnId,
        usage: outcome.kind === "completed" ? outcome.params.usage : undefined,
    };
}
const ABORTED = Symbol("aborted");
async function settleOrAbort(host, turn, signal) {
    let onAbort = () => { };
    const aborted = new Promise((resolve) => {
        onAbort = () => resolve(ABORTED);
        if (signal.aborted)
            onAbort();
        else
            signal.addEventListener("abort", onAbort, { once: true });
    });
    let first;
    try {
        first = await Promise.race([turn.completed, aborted]);
    }
    finally {
        signal.removeEventListener("abort", onAbort);
    }
    if (first !== ABORTED)
        return first;
    await stop(host, turn);
    // The turn's end is the server's to report (INV-006). Waiting for it leaves
    // the session idle when `run` rejects, and INV-014 settles this wait on
    // every exit, host death included.
    await turn.completed.catch(() => undefined);
    throw signal.reason;
}
/**
 * Unqueue the turn while this session holds its queued entry and no
 * `turn/started` has folded; otherwise, or when the unqueue loses the launch
 * race (tdd SS3.6 rejects it, never upgrading it to a cancel), cancel it. An
 * unqueue the session runtime did not take (`runtime_busy`, ADR 77912 D1)
 * wrote nothing, so it goes out again under its first `commandId` after the
 * connection's backoff, with no cap, until the host decides it or the turn
 * starts.
 *
 * A refused stop is not reported: whatever it answered, the turn-wait the
 * caller awaits next is what reports how the turn ended.
 */
async function stop(host, turn) {
    const queued = host.pending
        .list()
        .some((entry) => entry.ack?.turnId === turn.turnId && entry.ack.disposition === QUEUED);
    if (queued && !turn.observedStart) {
        let unqueue;
        for (let attempt = 1;; attempt += 1) {
            try {
                unqueue ??= host[resendableUnqueue](turn.turnId);
                if ((await unqueue()).ack.status === ACCEPTED)
                    return;
                break;
            }
            catch (error) {
                // Lost the launch race, or refused: the turn may run, so cancel it below.
                if (!untaken(error) || turn.observedStart)
                    break;
            }
            await defaultRetryDelay(attempt);
            if (turn.observedStart)
                break;
        }
    }
    try {
        await turn.cancel();
    }
    catch {
        // The turn already ended, or the host is gone; the turn-wait reports which.
    }
}
function untaken(error) {
    return (error instanceof MspError &&
        error.kind === COMMAND_REJECTED_KIND &&
        error.data["reason"] === RUNTIME_BUSY);
}
function finalAnswerText(items) {
    for (let index = items.length - 1; index >= 0; index -= 1) {
        const item = items[index];
        if (item !== undefined &&
            item.kind === AGENT_MESSAGE &&
            item.status === COMPLETED &&
            item.messagePhase !== COMMENTARY) {
            return item.text;
        }
    }
    return undefined;
}
